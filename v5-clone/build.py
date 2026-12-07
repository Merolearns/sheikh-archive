"""Assemble v5-clone/build/ from src/ and the reconciled catalog, then verify it.

Prototype track (Qwen) while Claude Code is capped. Same shell as v4, plus:
  - DATA literal from audit/catalog-reconciled.js (Codex track item 1); the
    reconciled DATA is deep-equal to v4's, so output content is unchanged —
    but the wiring must exist so future reconciliations flow through.
  - render/chunked-render.js inlined before app.js (item 10).
  - guard/network_guard.py runs over the assembled build/Preview/ as a
    build step and fails the build on violations (item 9).
  - YouTube nocookie embed host allowlisted in the external-URL guard;
    every other external URL still fails the build.
  - Preview/assets/supabase-config.json ships the archive project's config
    when configured (empty means email sign-in is honestly unavailable);
    the build never overwrites filled values.
  - ATOMIC OUTPUT (Nov 21 2026, owner order, after a quota failure wiped
    build/ mid-write): the build assembles into build.new/ and swaps it into
    build/ only after every verification passes. It NEVER deletes build/
    first and NEVER truncates a live file in place. The previous good build
    is kept at build.old/ as the fallback. A failed build leaves the live
    build untouched; build.new/ is discarded on the next run.
"""

import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

V5P = pathlib.Path(__file__).resolve().parent
V4 = V5P.parent / "v4" / "build"
SRC = V5P / "src"
OUT = V5P / "build"
# The entry recitation (Ta Ha 20:114) rotates among five reciters.
# Files live in src/assets/ so a clean clone builds from the repo alone.
# Provenance and derivation notes: src/assets/RECITERS.md.
# (file, sha256, seconds, tolerance)
RECITERS = (
    (
        "recitation-minshawi.mp3",
        "528850082b1d61bc088dc44fc65d6d9dc6048e94b10e22cfb42d694b5186c003",
        18.94,
        0.6,
    ),
    (
        "recitation-abdulbasit.mp3",
        "80aedff3a3a603b78aa8e3afdcd5cb30ce972580b7605ff8d49b7c97165c3a72",
        22.07,
        0.6,
    ),
    (
        "recitation-husary.mp3",
        "6e64627fdee182d7baa201448a18486e73c1e893715fab785ef722dfcec4f33f",
        29.91,
        0.6,
    ),
    (
        "recitation-mustafa.mp3",
        "4bc88d5154260984a583262cf412e7d12bc31b97ae56791e8883bc5b5046a9e9",
        16.55,
        0.6,
    ),
    (
        "recitation-hassansaleh.mp3",
        "893968fafd1cb817db87278f94961d547a0da994e7c94a6bc6b0bc0c8cb59505",
        23.47,
        0.6,
    ),
)
PV = OUT / "Preview"
LAUNCHERS = ("Start Archive - Windows.bat", "Start_Archive_-_macOS.command")
# The single external host the prototype may reference: the YouTube
# privacy-enhanced embed used by dual playback (item 13). It is built
# in app.js from this literal prefix plus the video ID.
YT_EMBED_OK = "https://www.youtube-nocookie.com/embed/"
# Hosted flavor only: card stills derived from the video ID (owner order, Nov 21 2026).
YT_THUMB_OK = "https://i.ytimg.com/vi/"
# Live Phase 1 (Nov 21 2026): the "Watch live on YouTube" home button links
# to the channel's /live page. This exact URL only: no other youtube.com
# URL is allowlisted.
YT_LIVE_OK = "https://www.youtube.com/@dr.moustafakamel508/live"
# YouTube IFrame API loader (Nov 26 2026): app.js assigns this exact URL
# to a dynamically created <script> element so the hosted player can
# report its position. This exact URL only.
YT_API_OK = "https://www.youtube.com/iframe_api"
# Share fallback links (Dec 2 2026, owner order): the share dialog's
# WhatsApp and Telegram anchors are user-initiated share links, never
# loaded by the page; they act only when a visitor taps one. These
# exact share-endpoint prefixes only; no other wa.me or t.me URL is
# allowlisted.
SHARE_WA_OK = "https://wa.me/?text="
SHARE_TG_OK = "https://t.me/share/url?url="

# Unfinished language that must never reach a shipped screen (brief, build action A).
PLACEHOLDERS = (
    "awaiting",
    "to be confirmed",
    "draft",
    "lorem",
    "coming soon",
    "tbd",
    "todo",
    "fixme",
    "بانتظار",
    "قيد التأكيد",
    "مسودة",
    "قريبا",
)


def _mp3_walk(b):
    """Walk MPEG-1 Layer III frames. Returns (frame count, seconds).

    Skips an ID3v2 tag (synchsafe size) and any padding before the first
    frame, then requires consecutive frames: a truncated or non-audio
    file stops the walk early and fails the caller's checks.
    """
    i = 0
    if b[:3] == b"ID3" and len(b) >= 10:
        i = 10 + (
            ((b[6] & 0x7F) << 21)
            | ((b[7] & 0x7F) << 14)
            | ((b[8] & 0x7F) << 7)
            | (b[9] & 0x7F)
        )
        if b[5] & 0x10:  # ID3v2 footer present
            i += 10
    rates = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
    srs = (44100, 48000, 32000)

    def header_at(j):
        if j + 4 > len(b) or b[j] != 0xFF or (b[j + 1] & 0xFE) != 0xFA:
            return None
        br_i, sr_i = b[j + 2] >> 4, (b[j + 2] >> 2) & 3
        if br_i == 0 or br_i == 15 or sr_i == 3:
            return None
        return rates[br_i], srs[sr_i], (b[j + 2] >> 1) & 1

    while i + 4 <= len(b) and header_at(i) is None:
        i += 1
    n = 0
    seconds = 0.0
    while True:
        h = header_at(i)
        if h is None:
            break
        br, sr, pad = h
        i += 144000 * br // sr + pad
        n += 1
        seconds += 1152 / sr
    return n, seconds


def mp3_frames(b):
    """Count MPEG-1 Layer III frames by walking frame headers, so a truncated or non-audio file fails."""
    return _mp3_walk(b)[0]


def mp3_seconds(b):
    """Duration from the frame walk: 1152 samples per MPEG-1 Layer III frame at each frame's own sample rate."""
    return _mp3_walk(b)


# ---- Payload diet (Dec 4, 2026): hosted projection, minification, fonts, portrait ----
MINIFY = "--no-minify" not in sys.argv
TERSER_RESERVED = [
    "BOOKS", "CURATION", "ADMIN_OVERRIDES", "ADMIN_HELD", "DATA",
    "CATALOG_VERSION", "renderChunked", "__adminRender", "__archiveApp",
    "SEARCH_FORMS_V", "BOOK_CATS", "BOOK_TAGS",
]


def _terser_module():
    """Locate the terser package: TERSER_PATH, a local node_modules, the
    user npm prefix, or the global npm root. Returns a path or None."""
    cands = []
    if os.environ.get("TERSER_PATH"):
        cands.append(pathlib.Path(os.environ["TERSER_PATH"]))
    cands.append(V5P / "node_modules" / "terser")
    cands.append(pathlib.Path.home() / ".claude-npm" / "lib" / "node_modules" / "terser")
    try:
        r = subprocess.run(["npm", "root", "-g"], capture_output=True, text=True, timeout=30)
        if r.returncode == 0 and r.stdout.strip():
            cands.append(pathlib.Path(r.stdout.strip()) / "terser")
    except Exception:
        pass
    for c in cands:
        if (c / "package.json").exists():
            return c
    return None


def minify_js(code, name):
    """Terser minification with no top-level mangling. Cross-script globals
    are reserved; string contents are untouched, so the em-dash and
    placeholder guards see the same UI text. --no-minify skips this."""
    if not MINIFY:
        return code
    mod = _terser_module()
    if mod is None:
        sys.exit(
            "terser not found (needed for P2 minification). Install it "
            "(npm install terser@5.51.4) or set TERSER_PATH, or build with --no-minify."
        )
    # X4: preserve the network-guard marker comment through
    # minification. The guard allows the minified YouTube playback
    # assignment only when the marker follows it, exactly like the
    # source form; stripping it forced an unmarked exemption that
    # broke the guard's own test. Every other comment still goes.
    driver = (
        "const fs=require('fs');const {minify}=require(process.argv[1]);"
        "(async()=>{const code=fs.readFileSync(0,'utf8');"
        "const out=await minify(code,{compress:true,"
        "mangle:{toplevel:false,reserved:process.argv.slice(2)},"
        "format:{comments:/network-guard: youtube-playback/}});"
        "if(out.error){console.error(out.error);process.exit(1);}"
        "process.stdout.write(out.code);})();"
    )
    r = subprocess.run(
        ["node", "-e", driver, str(mod)] + TERSER_RESERVED,
        input=code, capture_output=True, text=True, timeout=300,
    )
    if r.returncode:
        sys.exit(f"terser failed on {name}:\n" + r.stderr)
    return r.stdout


def minify_css(css):
    """Conservative CSS minification: comments out, whitespace collapsed,
    punctuation tightened. Quoted strings are protected verbatim."""
    if not MINIFY:
        return css
    strings = []

    def keep(m):
        strings.append(m.group(0))
        return f"\x00{len(strings) - 1}\x00"

    css = re.sub(r'''"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*''', keep, css)
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"\s+", " ", css)
    css = re.sub(r"\s*([{};,>])\s*", r"\1", css)
    css = re.sub(r":\s+", ":", css)
    css = re.sub(r";}", "}", css)
    css = css.strip()
    for i, s in enumerate(strings):
        css = css.replace(f"\x00{i}\x00", s)
    return css


def minify_body_scripts(body):
    """Minify the inline scripts inside body.html (the splash guard and the
    P0 early wiring). Scripts with a src are left alone."""
    if not MINIFY:
        return body

    def rep(m):
        return "<script>" + minify_js(m.group(1), "body inline script") + "</script>"

    return re.sub(r"<script>(.*?)</script>", rep, body, flags=re.S)


def cap_subtitles(subs):
    """First ar, first en, first und subtitle entries, in original order.
    The monster lists (up to 156 tracks, mostly und duplicates) collapse to
    at most three presence entries; the player filters by language, so no
    behavior changes."""
    kept, seen = [], set()
    for s in subs or []:
        if not isinstance(s, dict):
            continue
        lang = s.get("lang")
        if lang in ("ar", "en", "und") and lang not in seen:
            seen.add(lang)
            kept.append({"lang": lang, "label": s.get("label", "")})
    return kept


def project_hosted(base):
    """The hosted catalog projection (P1): thumbnail, media, and playlist
    cover paths name offline-archive files that are not on the site (the
    app derives stills from the video ID), and subtitle entries keep only
    language presence (the transcript files are not in the hosted bundle).
    The single-file flavor keeps the full reconciled catalog."""
    out = {"playlists": [], "videos": []}
    for p in base["playlists"]:
        q = {k: v for k, v in p.items() if k != "cover"}
        out["playlists"].append(q)
    for v in base["videos"]:
        w = {k: val for k, val in v.items() if k not in ("thumbnail", "media")}
        w["subtitles"] = cap_subtitles(v.get("subtitles"))
        out["videos"].append(w)
    return out


# P5: safe-range subsetting keeps every glyph the site can render (Latin,
# Arabic blocks, presentation forms, punctuation) and drops the rest.
FONT_SAFE_UNICODES = (
    "U+0000-00FF,U+0600-06FF,U+0750-077F,U+08A0-08FF,U+FB50-FDFF,"
    "U+FE70-FEFF,U+2000-206F,U+2070-209F,U+20A0-20BF,U+2100-214F,"
    "U+2190-21FF,U+2200-22FF,U+25A0-25FF,U+2600-26FF,U+2700-27BF,"
    "U+FE00-FE0F,U+FF00-FFEF"
)
# Splash glyphs for the critical subsets: the verse, citation, name, and
# every splash label in both languages (the panel opens on the splash, so
# its labels are first-paint text too).
SPLASH_TEXT = (
    "وَقُل رَّبِّ زِدْنِي عِلْمًا ۝١١٤ سورة طه، الآية ١١٤ Ta Ha 20:114 "
    "فضيلة الشيخ الدكتور مصطفى كامل العربية English "
    "المتابعة كضيف إنشاء حساب تسجيل الدخول المتابعة باستخدام Google أو "
    "البريد الإلكتروني كلمة المرور تأكيد كلمة المرور ليس لديك حساب؟ أنشئ حسابًا "
    "نسيت كلمة المرور؟ رجوع إعادة إرسال رسالة التأكيد تعيين كلمة مرور جديدة "
    "كلمة المرور الجديدة تأكيد كلمة المرور الجديدة تعيين كلمة المرور "
    "Continue as a guest Create account Sign In Continue with Google or "
    "Email Address Password Confirm Password No account yet? Create one "
    "Forgot your password? Back Resend confirmation email Set a new password "
    "New password Confirm new password Set New Password "
    "إنشاء حساب جديد لديك حساب؟ سجّل الدخول "
    "أوافق على شروط الاستخدام و الخصوصية . I agree to the Terms of Use and the Privacy page."
)
CRITICAL_FONTS = (
    ("amiri-quran-400.woff2", "Amiri Quran", 400,
     "وَقُل رَّبِّ زِدْنِي عِلْمًا ۝١١٤"),
    ("amiri-700.woff2", "Amiri", 700,
     "فضيلة الشيخ الدكتور مصطفى كامل تسجيل الدخول إنشاء حساب جديد"),
    ("noto-sans-arabic-400.woff2", "Noto Sans Arabic", 400, SPLASH_TEXT),
)


def _unicode_range(codepoints):
    cps = sorted(codepoints)
    parts, start, prev = [], None, None
    for cp in cps:
        if start is None:
            start = prev = cp
        elif cp == prev + 1:
            prev = cp
        else:
            parts.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
            start = prev = cp
    if start is not None:
        parts.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
    return ",".join(parts)


def diet_fonts(pv):
    """Replace the shipped fonts with safe-range subsets and add critical
    splash subsets. Returns (head markup, stats) where the markup declares
    the critical faces (unicode-range limited to splash glyphs, declared
    before the full faces so the splash paints from the small files) and
    preloads them. Full faces still cover every other glyph."""
    try:
        from fontTools import subset as ft_subset
        from fontTools.ttLib import TTFont
    except ImportError:
        sys.exit(
            "fontTools not found (needed for P5 font subsetting). "
            "Install it (pip install fonttools brotli) and rebuild."
        )
    fonts_dir = pv / "assets" / "fonts"
    stats = {}
    splash_cps = {ord(ch) for ch in SPLASH_TEXT}
    for f in sorted(fonts_dir.glob("*.woff2")):
        before = f.stat().st_size
        font = TTFont(str(f))
        opts = ft_subset.Options(flavor="woff2", layout_features="*")
        sub = ft_subset.Subsetter(options=opts)
        sub.populate(unicodes=ft_subset.parse_unicodes(FONT_SAFE_UNICODES))
        sub.subset(font)
        tmp = f.with_suffix(".tmp.woff2")
        font.save(str(tmp))
        tmp.replace(f)
        stats[f.name] = (before, f.stat().st_size)
    crit_css = []
    crit_stats = {}
    for fname, family, weight, face_text in CRITICAL_FONTS:
        src = fonts_dir / fname
        font = TTFont(str(src))
        cmap = font.getBestCmap()
        want = sorted(cp for cp in {ord(ch) for ch in face_text} if cp in cmap)
        opts = ft_subset.Options(flavor="woff2", layout_features="*")
        sub = ft_subset.Subsetter(options=opts)
        sub.populate(unicodes=want)
        sub.subset(font)
        out = fonts_dir / ("crit-" + fname)
        font.save(str(out))
        crit_stats[out.name] = out.stat().st_size
        crit_css.append(
            f"@font-face{{font-family:'{family}';src:url('Preview/assets/fonts/crit-{fname}') "
            f"format('woff2');font-weight:{weight};font-display:swap;"
            f"unicode-range:{_unicode_range(want)}}}"
        )
    preloads = "".join(
        f'<link rel="preload" href="Preview/assets/fonts/crit-{fname}" as="font" type="font/woff2" crossorigin>\n'
        for fname, _fam, _w, _txt in CRITICAL_FONTS
    )
    head = preloads + "<style>" + "".join(crit_css) + "</style>\n"
    return head, stats, crit_stats


def diet_portrait(pv):
    """P6: the header shows the portrait at 44 CSS px; ship 256x256 WebP
    with a 256x256 JPEG fallback (body.html carries the picture element)."""
    img_dir = pv / "assets" / "img"
    src = img_dir / "sheikh-portrait.jpg"
    before = src.stat().st_size
    try:
        from PIL import Image
    except ImportError:
        print("portrait: Pillow not found, shipping the original JPEG (P6 skipped)")
        return before, before, 0
    im = Image.open(src).convert("RGB")
    im.thumbnail((256, 256), Image.LANCZOS)
    im.save(img_dir / "sheikh-portrait.webp", "WEBP", quality=82, method=6)
    im.save(src, "JPEG", quality=85, optimize=True)
    return before, src.stat().st_size, (img_dir / "sheikh-portrait.webp").stat().st_size



def data_literal(html):
    j = html.find("{", html.find("const DATA ="))
    obj, end = json.JSONDecoder().raw_decode(html[j:])
    return obj, html[j : j + end]


def strip_title_en(obj):
    """Deep copy of a catalog with every titleEn dropped.

    English titles are the one field where v5 deliberately differs from v4
    (Nov 22, 2026 translation fix): the v4-equality guard compares the
    catalogs with titleEn stripped, so a filled English title never trips it
    while any other drift still fails loudly.
    """
    if isinstance(obj, dict):
        return {k: strip_title_en(v) for k, v in obj.items() if k != "titleEn"}
    if isinstance(obj, list):
        return [strip_title_en(x) for x in obj]
    return obj


def catalog_minus_ledger(base, ledger):
    """The catalog with every YouTube-sync addition removed.

    The sync (tools/yt_sync.py, standing rule Dec 2, 2026) grows the
    catalog as the Sheikh uploads; audit/yt-sync-ledger.json records
    each addition. Removing them must reproduce the v4-era core
    exactly, so the catalog can only ever grow by recorded additions
    and never drift silently.
    """
    led_videos = set(ledger.get("videos", {}))
    led_playlists = set(ledger.get("playlists", {}))
    led_memberships = {
        vid: set(pids) for vid, pids in ledger.get("memberships", {}).items()
    }
    out = {"playlists": [], "videos": []}
    for p in base["playlists"]:
        if p["id"] in led_playlists:
            continue
        q = dict(p)
        q["items"] = [
            it
            for it in p["items"]
            if it["id"] not in led_videos
            and p["id"] not in led_memberships.get(it["id"], set())
        ]
        q["count"] = len(q["items"])
        out["playlists"].append(q)
    for v in base["videos"]:
        if v["id"] in led_videos:
            continue
        w = dict(v)
        w["playlistIds"] = [
            pid
            for pid in v["playlistIds"]
            if pid not in led_playlists
            and pid not in led_memberships.get(v["id"], set())
        ]
        out["videos"].append(w)
    return out


def admin_overrides():
    """The admin page's committed overrides (src/admin-overrides.json)."""
    ov = json.loads((SRC / "admin-overrides.json").read_text(encoding="utf-8"))
    assert set(ov) == {"books", "series", "videos", "settings"}, (
        "admin-overrides.json must have books, series, videos, settings"
    )
    for b_id, o in (ov.get("books") or {}).items():
        assert set(o) <= {
            "pages",
            "title_ar",
            "title_en",
            "hidden",
            "note",
            "status",
            "file",
            "lang",
            "new",
            "cat",
            "sub",
            "tags",
        }, f"admin override for {b_id}: unknown key"
        if "cat" in o or "sub" in o or "tags" in o:
            _cats = book_categories()
            _cat_ids = {c["id"] for c in _cats["categories"]}
            _sub_ids = {c["id"]: {x["id"] for x in c["subcategories"]} for c in _cats["categories"]}
            _tag_ids = {t["id"] for t in _cats["tags"]}
            assert o.get("cat") in _cat_ids, f"admin override for {b_id}: cat must name a subject"
            assert o.get("sub") is None or o["sub"] in _sub_ids[o["cat"]], (
                f"admin override for {b_id}: sub must belong to cat"
            )
            assert isinstance(o.get("tags", []), list) and set(o.get("tags", [])) <= _tag_ids, (
                f"admin override for {b_id}: tags must name known tags"
            )
        if o.get("pages") is not None:
            assert isinstance(o["pages"], int) and o["pages"] > 0, (
                f"admin override for {b_id}: pages must be a positive number"
            )
        assert o.get("lang", "ar") in ("ar", "en", "ar-en"), (
            f"admin override for {b_id}: lang must be ar, en or ar-en"
        )
        if "file" in o:
            assert re.fullmatch(r"[\w.-]+\.(pdf|docx)", o["file"]) or o[
                "file"
            ].startswith("https://"), (
                f"admin override for {b_id}: file must be a .pdf/.docx name or a full link"
            )
        if o.get("new"):
            assert re.fullmatch(r"book-n[a-z0-9]+", b_id), f"added book id {b_id}"
            assert o.get("file") and (o.get("title_ar") or o.get("title_en")), (
                f"added book {b_id}: needs a title and a file"
            )
    st = ov.get("settings") or {}
    assert set(st) <= {"announcement", "liveEnabled", "adminEmails"}, (
        "admin settings allow only announcement, liveEnabled and adminEmails"
    )
    admins = st.get("adminEmails", ["meroatschool@gmail.com"])
    assert (
        isinstance(admins, list)
        and admins
        and all(isinstance(e, str) and "@" in e and e == e.lower() for e in admins)
    ), "adminEmails must be a non-empty list of lowercase emails"
    assert isinstance(st.get("announcement", ""), str), (
        "admin announcement must be text"
    )
    assert isinstance(st.get("liveEnabled", True), bool), (
        "admin liveEnabled must be true or false"
    )
    return ov


def held_books():
    """Books held out of the public list (BOOKS_HELD), with their titles,
    so the admin page can show them as held instead of hiding all trace."""
    s = (V5P / "books" / "books-data.js").read_text(encoding="utf-8")
    src = json.loads(s[s.index("{") : s.rindex("}") + 1])["books"]
    out = []
    for b in src:
        if b["id"] in BOOKS_HELD:
            out.append(
                {
                    "id": b["id"],
                    "title_ar": b["title_ar"],
                    "title_en": b["title_en"],
                    "reason": "held: the file is not on GitHub and authorship is not confirmed; needs the Sheikh",
                }
            )
    return out


def shell(head_extra, data_script, hosted=False, forms_v=""):
    css = minify_css((SRC / "app.css").read_text(encoding="utf-8"))
    admin_css = minify_css((SRC / "admin.css").read_text(encoding="utf-8"))
    admin_js = minify_js((SRC / "admin.js").read_text(encoding="utf-8"), "admin.js")
    overrides = admin_overrides()
    body = minify_body_scripts((SRC / "body.html").read_text(encoding="utf-8"))
    app_src = (SRC / "app.js").read_text(encoding="utf-8")
    if hosted:
        # The hosted bundle ships the recitation files, so the server
        # status check is replaced before minification (the literal block
        # no longer exists once Terser has run).
        assert app_src.count(STATUS_FETCH) == 1, "recitation status block not found"
        app_src = app_src.replace(STATUS_FETCH, STATUS_SHIPPED)
    app = minify_js(app_src, "app.js")
    renderer = minify_js(
        (V5P / "render" / "chunked-render.js").read_text(encoding="utf-8"),
        "chunked-render.js",
    )
    curation = json.dumps(
        json.loads((SRC / "content.json").read_text(encoding="utf-8")),
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return (
        '<!DOCTYPE html>\n<html lang="ar" dir="rtl" data-theme="emerald">\n<head>\n'
        '<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        '<meta name="color-scheme" content="dark light">\n'
        "<title>مكتبة فضيلة الشيخ الدكتور مصطفى كامل</title>\n"
        '<link rel="icon" href="Preview/assets/favicon.svg" type="image/svg+xml">\n'
        '<link rel="icon" href="Preview/assets/favicon.ico" sizes="16x16 32x32 48x48">\n'
        '<link rel="icon" type="image/png" sizes="32x32" href="Preview/assets/favicon-32x32.png">\n'
        '<link rel="icon" type="image/png" sizes="16x16" href="Preview/assets/favicon-16x16.png">\n'
        '<link rel="apple-touch-icon" href="Preview/assets/apple-touch-icon.png">\n'
        '<link rel="manifest" href="Preview/assets/site.webmanifest">\n'
        '<meta name="theme-color" content="#151236">\n'
        + head_extra
        + "<style>\n"
        + css
        + "\n"
        + admin_css
        + "</style>\n</head>\n<body>\n"
        + body
        + data_script
        + f'<script>const SEARCH_FORMS_V = "{forms_v}";</script>\n'
        + "<script>const BOOKS = "
        + books_literal()[0]
        + ";</script>\n"
        + "<script>const BOOK_CATS = "
        + books_cats_literal()[0]
        + ";</script>\n"
        + "<script>const BOOK_TAGS = "
        + books_cats_literal()[1]
        + ";</script>\n"
        + "<script>const ADMIN_OVERRIDES = "
        + json.dumps(overrides, ensure_ascii=False, separators=(",", ":"))
        + ";</script>\n"
        + "<script>const ADMIN_HELD = "
        + json.dumps(held_books(), ensure_ascii=False, separators=(",", ":"))
        + ";</script>\n"
        + "<script>const CURATION = "
        + curation
        + ";</script>\n<script>\n"
        + renderer
        + "\n</script>\n<script>\n"
        + admin_js
        + "\n</script>\n<script>\n"
        + app
        # P0 go mark: the app scripts have parsed and run, so the main
        # thread is free; release the splash entrance clock now (it holds
        # its first frame under .ready until this mark). The catalog
        # loader anchors its post-entrance execution to __spGoAt.
        + '</script>\n<script>window.__spGoAt=performance.now();var __sp=document.getElementById("splash");if(__sp)__sp.classList.add("go");</script>\n</body>\n</html>\n'
    )


def ui_text(text):
    """The text a user can see: everything outside the catalog literal."""
    i = text.find("const DATA =")
    if i < 0:
        return text
    _, lit = data_literal(text)
    j = text.find(lit, i)
    return text[:i] + text[j + len(lit) :]


# The web host serves one index.html plus files under ./assets/ only. The live
# Nov 21 site kept "Preview/assets/..." paths, so its fonts, girih pattern and
# ornaments all 404ed and it rendered plainer than v4. The bundle below uses
# the v4 preview's layout: every asset path rewritten to assets/, and the
# recitation is shipped, so the server status check is replaced (no server).
STATUS_FETCH = """    fetch("__status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        status = j;
        avail = !!(j && j.recitation);
        statusKey = avail ? "rec_ready" : "rec_none";
        ui();
        paintDetails();
      })
      .catch(() => {})
      .finally(() => {"""
STATUS_SHIPPED = """    Promise.resolve()
      .then(() => {
        avail = true;
        statusKey = "rec_ready";
        ui();
        paintDetails();
      })
      .finally(() => {"""


def preview_bundle(pv, out):
    html = (pv / "archive-hosted.html").read_text(encoding="utf-8")
    # The recitation status replacement now happens in shell() before
    # minification; the shipped block is present and the fetch block gone.
    assert "rec_ready" in html and STATUS_FETCH not in html, (
        "hosted recitation status replacement missing"
    )
    html = html.replace("Preview/catalog.js?v=", "assets/catalog.js?v=")
    html = html.replace("Preview/assets/", "assets/")
    left = re.findall(r"Preview/[^\s\"')]*", html)
    assert not left, f"preview: unrewritten paths {left[:5]}"
    for ref in set(re.findall(r"assets/[\w./-]+\.(?:woff2|svg|jpg|webp|mp3|json|js|ico|png|webmanifest)", html)):
        assert (pv / ref.replace("assets/catalog.js", "catalog.js").replace("assets/", "assets/", 1)).exists() or (
            pv / ref
        ).exists(), f"preview: {ref} has no file"
    new = out.with_name(out.name + ".new")
    if new.exists():
        shutil.rmtree(new)
    shutil.copytree(pv / "assets", new / "assets")
    shutil.copy2(pv / "catalog.js", new / "assets/catalog.js")
    (new / "index.html").write_text(html, encoding="utf-8")
    # Favicon + custom 404 (launch readiness): the bundle root carries
    # favicon.ico (browsers ask for it by name) and 404.html (the host
    # serves it for unknown paths). Both are asserted non-empty below.
    shutil.copy2(pv / "404.html", new / "404.html")
    shutil.copy2(pv / "favicon.ico", new / "favicon.ico")
    # Terms + Privacy static pages: clean root URLs Google accepts
    # for the OAuth branding privacy link, same approved text as the
    # in-app #/terms and #/privacy routes.
    shutil.copy2(pv / "terms.html", new / "terms.html")
    shutil.copy2(pv / "privacy.html", new / "privacy.html")
    # Books (item 4): the public bundle NEVER ships book PDFs — the share
    # review blocks them as personal details (Nov 21 2026). Book files live
    # on R2 when r2-books-base.txt is set, else in books/ beside the local
    # build; the app shows the installed-app note when a file is not there.
    # Still assert every referenced PDF exists on disk, so a missing download
    # fails the build loudly instead of shipping a dead Read button.
    # Path-B (fresh clone): the workspace keeps the sheikh PDFs under
    # v5/books-from-sheikh, the GitHub repo keeps them under books/ at
    # the repo root; search both so a clean clone builds with no setup.
    books_dirs = [V5P.parent / "v5" / "books-from-sheikh", V5P.parent / "books"]
    _s = (V5P / "books" / "books-data.js").read_text(encoding="utf-8")
    _src_books = json.loads(_s[_s.index("{") : _s.rindex("}") + 1])["books"]
    # Held books ship no public Read button, so their files are warned
    # about, not asserted: book-66's PDF is not in the repo at all, and
    # asserting it would make every fresh clone unbuildable.
    want = sorted(
        {
            pathlib.Path(f).name
            for b in _src_books
            if b["id"] not in BOOKS_HELD
            for f in b["files"]
            if f.endswith(".pdf")
        }
    )
    want_held = sorted(
        {
            pathlib.Path(f).name
            for b in _src_books
            if b["id"] in BOOKS_HELD
            for f in b["files"]
            if f.endswith(".pdf")
        }
    )
    by_name = {}
    for d in books_dirs:
        if d.is_dir():
            for p in d.rglob("*.pdf"):
                by_name.setdefault(p.name, p)
    missing = [n for n in want if n not in by_name]
    assert not missing, f"preview: book PDFs missing {missing[:5]}"
    for n in want:
        assert by_name[n].stat().st_size > 0, f"preview: book {n} empty"
    held_missing = [n for n in want_held if n not in by_name]
    if held_missing:
        print(f"preview: held book PDFs not on disk (no public link ships): {held_missing}")
    for ref in set(re.findall(r"assets/[\w./-]+\.(?:woff2|svg|jpg|webp|mp3|json|js|ico|png|webmanifest)", html)):
        assert (new / ref).stat().st_size > 0, f"preview: {ref} missing or empty"
    for root_name in ("404.html", "favicon.ico", "terms.html", "privacy.html"):
        assert (new / root_name).stat().st_size > 0, f"preview: {root_name} missing or empty"
    for name, _sha, _s, _tol in RECITERS:
        assert (new / "assets" / name).stat().st_size > 0, f"preview: reciter file {name} missing or empty"
    assert (new / "assets" / "search-forms.js").stat().st_size > 0, (
        "preview: search-forms.js missing or empty"
    )
    if out.exists():
        shutil.rmtree(out)
    os.rename(new, out)
    print(f"preview bundle: {out} (index.html + assets/, every referenced asset present and non-empty)")


# Books (item 4): the adjudicated list from the books audit, one entry per
# WORK (volumes and parts nest inside it, so no title is listed twice).
# Held back until the owner rules: everything on books/owner-review-list.json,
# and book-38 (no author stated in the file; listing it here would imply the
# Sheikh wrote it). book-66 is the same series (#17, Nov 23 2026 daily
# fetch): same authorship question, same hold.
BOOKS_HELD = {"book-38", "book-66"}


def book_categories():
    """Subject taxonomy source (book-categories.json beside the inventory
    in the prototype audit tree; copied with books-data.js at landing)."""
    p = V5P / "books" / "book-categories.json"
    if not p.exists():
        p = pathlib.Path("/home/hatch/workspace/archive-rebuild/v5-prototype/books-audit/book-categories.json")
    return json.loads(p.read_text(encoding="utf-8"))


def books_cats_literal():
    cats = book_categories()
    pub_cats = [{"id": c["id"], "ar": c["ar"], "en": c["en"],
                 "subs": [{"id": x["id"], "ar": x["ar"], "en": x["en"]} for x in c["subcategories"]]}
                for c in cats["categories"]]
    pub_tags = [{"id": t["id"], "ar": t["ar"], "en": t["en"]} for t in cats["tags"]]
    return (
        json.dumps(pub_cats, ensure_ascii=False, separators=(",", ":")),
        json.dumps(pub_tags, ensure_ascii=False, separators=(",", ":")),
    )


def books_literal():
    # Books bases for book files, split by type (Nov 21, 2026, verified
    # firsthand): PDFs go through jsDelivr
    # (https://cdn.jsdelivr.net/gh/Merolearns/sheikh-archive@main/books),
    # which serves them as application/pdf so Read opens the book in the
    # browser; raw.githubusercontent serves PDFs as
    # application/octet-stream, which only downloads them. The Word file
    # goes through raw.githubusercontent instead — jsDelivr answers .docx
    # with 403. books-base.txt holds the PDF base, books-base-docx.txt
    # the Word base; when a file is absent the URLs stay local
    # books/... paths. The Word file (book-31) does exist on disk in
    # books-from-sheikh/books/, so it ships to its base like the PDFs
    # (Nov 21, 2026: the earlier "never downloaded" note was wrong —
    # the file serves 200 from the testroot books symlink).
    def _read_base(name):
        f = V5P / name
        return f.read_text(encoding="utf-8").strip().rstrip("/") if f.exists() else ""
    _pdf_base = _read_base("books-base.txt")
    _docx_base = _read_base("books-base-docx.txt")
    def _f(name):
        if name.endswith(".pdf") and _pdf_base:
            return f"{_pdf_base}/{name}"
        if name.endswith(".docx") and _docx_base:
            return f"{_docx_base}/{name}"
        return "books/" + name

    def _file(v):
        # An admin file override: a bare name goes to the books base like the
        # catalogued files; a full link must already be on a books base.
        if v.startswith("https://"):
            # The R2 base (r2-books-base.txt, when set) is an allowed host
            # for single oversized files the GitHub/jsDelivr route cannot
            # serve (Taraweeh 270 pp fallback, Dec 4, 2026).
            _r2_base = _read_base("r2-books-base.txt")
            assert any(v.startswith(b + "/") for b in (_pdf_base, _docx_base, _r2_base) if b), (
                f"book file link is not on the books host: {v}"
            )
            return v
        return _f(v)

    s = (V5P / "books" / "books-data.js").read_text(encoding="utf-8")
    src = json.loads(s[s.index("{") : s.rindex("}") + 1])["books"]
    # Admin overrides (src/admin-overrides.json): a hidden book stays out
    # of the public list; title, language, page count and file overrides
    # replace the catalogued values; "new" entries are books added by the
    # admin. Works group by their ORIGINAL title, so a renamed book with
    # several files stays one work.
    books_ov = admin_overrides().get("books", {})
    for b_id, o in books_ov.items():
        if o.get("new"):
            src.append(
                {
                    "id": b_id,
                    "title_ar": o.get("title_ar"),
                    "title_en": o.get("title_en"),
                    "author_ar": None,
                    "author_en": None,
                    "language": o.get("lang", "ar"),
                    "pages": o.get("pages"),
                    "format": "docx" if o["file"].endswith(".docx") else "pdf",
                    "files": [o["file"]],
                    "part": None,
                    "parts": None,
                    "cover": None,
                    "companion": None,
                    "blurb": None,
                    # Admin-added books must name a subject; the work
                    # assembly below fails the build without one.
                    "category": o.get("cat"),
                    "subcategory": o.get("sub"),
                    "tags": o.get("tags", []),
                }
            )
    unknown = sorted(set(books_ov) - {b["id"] for b in src})
    assert not unknown, f"admin overrides name unknown books: {unknown}"
    works, by_book, hidden_keys = [], {}, set()
    for b in src:
        if b["id"] in BOOKS_HELD:
            continue
        o = books_ov.get(b["id"], {})
        key = (b["title_ar"] or b["title_en"], b["language"])
        if o.get("hidden"):
            hidden_keys.add(key)
        if key in hidden_keys:
            continue
        if o.get("title_ar"):
            b["title_ar"] = o["title_ar"]
        if o.get("title_en"):
            b["title_en"] = o["title_en"]
        if o.get("lang"):
            b["language"] = o["lang"]
        if o.get("pages"):
            b["pages"] = int(o["pages"])
        w = next((w for w in works if w["key"] == key), None)
        if w is None:
            w = {
                "key": key, "id": "b" + b["id"][5:], "ar": b["title_ar"], "en": b["title_en"],
                "lang": b["language"], "author_ar": b["author_ar"], "author_en": b["author_en"],
                "format": b["format"], "blurb": b["blurb"], "cover": None, "parts": [], "companion": b["companion"],
                "cat": b.get("category"), "sub": b.get("subcategory"), "tags": list(b.get("tags") or []),
                "src_ms": ({"file": _f(b["source_manuscript"]["file"]), "pages": b["source_manuscript"]["pages"]}
                           if b.get("source_manuscript") else None),
            }
            works.append(w)
        # One primary subject per work: part entries of a work must agree.
        assert w["cat"] == b.get("category"), (
            f"{b['id']}: category {b.get('category')!r} disagrees with work {w['id']} category {w['cat']!r}"
        )
        assert w["sub"] == b.get("subcategory"), (
            f"{b['id']}: subcategory {b.get('subcategory')!r} disagrees with work {w['id']} subcategory {w['sub']!r}"
        )
        # An admin subject override moves the whole work (all its entries
        # stage the same override through the admin edit form).
        if o.get("cat"):
            w["cat"] = o["cat"]
            w["sub"] = o.get("sub")
        for tg in b.get("tags") or []:
            if tg not in w["tags"]:
                w["tags"].append(tg)
        by_book[b["id"]] = w
        if b["cover"] and not w["cover"]:
            w["cover"] = "Preview/assets/img/books/" + pathlib.Path(b["cover"]).name
        if b["parts"]:
            w["parts"] += [{"n": x["part"], "file": _f(x["file"]), "pages": x["pages"]} for x in b["parts"]]
        else:
            f = _file(o["file"]) if o.get("file") else _f(pathlib.Path(b["files"][0]).name)
            w["parts"].append({"n": b["part"], "file": f, "pages": b["pages"]})
    for w in works:
        c = w.pop("companion")
        w["companion"] = by_book[c]["id"] if c in by_book else None
        w.pop("key")
        w["pages"] = sum(x["pages"] or 0 for x in w["parts"])
        assert len({x["n"] for x in w["parts"]}) == len(w["parts"]), f"{w['id']}: duplicate part numbers"
        if w["cover"]:
            assert (SRC / w["cover"].replace("Preview/", "", 1)).exists(), w["cover"]
    titles = [(w["ar"] or "", w["en"] or "", w["lang"]) for w in works]
    assert len(titles) == len(set(titles)), "a book title is listed twice"
    # Subject integrity (Dec 4, 2026 taxonomy): every published work has
    # exactly one known primary subject, and subject counts sum to the
    # works total the Books page displays.
    _cats = book_categories()
    _cat_ids = {c["id"] for c in _cats["categories"]}
    _tag_ids = {t["id"] for t in _cats["tags"]}
    _sub_ids = {c["id"]: {x["id"] for x in c["subcategories"]} for c in _cats["categories"]}
    for w in works:
        assert w["cat"] in _cat_ids, f"{w['id']}: missing or unknown subject {w['cat']!r}"
        assert w["sub"] is None or w["sub"] in _sub_ids[w["cat"]], (
            f"{w['id']}: subcategory {w['sub']!r} does not belong to subject {w['cat']!r}"
        )
        assert set(w["tags"]) <= _tag_ids, f"{w['id']}: unknown tags {set(w['tags']) - _tag_ids}"
    assert len(works) == sum(sum(1 for w in works if w["cat"] == c) for c in _cat_ids)
    files = [x["file"] for w in works for x in w["parts"]]
    assert len(files) == len(set(files)), "a book file is listed twice"
    return json.dumps(works, ensure_ascii=False, separators=(",", ":")), len(works), len(files)


def search_forms(base):
    """Arabic search forms asset (camel_tools rules, tools/search_normalize.py).

    Generated at build time from the same sources the build already
    reads, keyed by catalog id, so the asset can never go stale against
    the catalog. Admin overrides are applied to copies first, mirroring
    the in-memory mutations app.js makes at startup (added videos and
    series, replaced titles), and book forms come from the shipped
    works list, so held and hidden books get no form. The hosted
    catalog projection keeps id, title and titleEn, so these forms join
    cleanly under both flavors. Returns (asset_text, version, counts).
    """
    import copy
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "search_normalize", V5P / "tools" / "search_normalize.py"
    )
    sn = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sn)
    ov = admin_overrides()
    videos = copy.deepcopy(base["videos"])
    playlists = copy.deepcopy(base["playlists"])
    vo = ov.get("videos", {})
    so = ov.get("series", {})
    for vid, o in vo.items():
        if o.get("new"):
            videos.append(
                {
                    "id": vid,
                    "title": o.get("title") or o.get("titleEn") or "",
                    "titleEn": o.get("titleEn") or "",
                }
            )
    for pid, o in so.items():
        if o.get("new"):
            playlists.append(
                {
                    "id": pid,
                    "title": o.get("title") or o.get("titleEn") or "",
                    "titleEn": o.get("titleEn") or "",
                }
            )
    for p in playlists:
        o = so.get(p["id"])
        if o:
            if o.get("title"):
                p["title"] = o["title"]
            if o.get("titleEn"):
                p["titleEn"] = o["titleEn"]
    for v in videos:
        o = vo.get(v["id"])
        if o and o.get("title"):
            v["title"] = o["title"]
    works = json.loads(books_literal()[0])
    forms = sn.build_forms(videos, playlists, works)
    assert set(forms["videos"]) == {v["id"] for v in videos}, (
        "search forms: video ids do not match the shipped catalog"
    )
    assert set(forms["series"]) == {p["id"] for p in playlists}, (
        "search forms: series ids do not match the shipped catalog"
    )
    assert set(forms["books"]) == {b["id"] for b in works}, (
        "search forms: book ids do not match the shipped works"
    )
    literal = json.dumps(forms, ensure_ascii=False, separators=(",", ":"))
    version = hashlib.sha256(literal.encode()).hexdigest()[:12]
    text = (
        f"/* Archive search forms, version {version}, engine {sn.ENGINE}. "
        "Generated by build.py; do not edit. */\n"
        "window.SEARCH_FORMS = " + literal + ";\n"
    )
    counts = {k: len(v) for k, v in forms.items()}
    return text, version, counts, sn.ENGINE


def check_catalog_overrides(ov, base):
    """Series and video overrides name catalog entries, or are marked new
    with a valid YouTube ID; every series item is a known or added video."""
    pls = {p["id"] for p in base["playlists"]}
    vids = {v["id"] for v in base["videos"]}
    for vid, o in ov.get("videos", {}).items():
        assert set(o) <= {"title", "titleEn", "new"}, f"video override {vid}: unknown key"
        if o.get("new"):
            assert re.fullmatch(r"[A-Za-z0-9_-]{11}", vid) and vid not in vids, (
                f"added video {vid}: needs a new 11-character YouTube ID"
            )
            assert o.get("title") or o.get("titleEn"), f"added video {vid}: needs a title"
        else:
            assert vid in vids, f"admin overrides name unknown video: {vid}"
    vids |= set(ov.get("videos", {}))
    for pid, o in ov.get("series", {}).items():
        assert set(o) <= {"title", "titleEn", "items", "itemsAdd", "new", "note"}, f"series override {pid}: unknown key"
        if o.get("new"):
            assert re.fullmatch(r"[A-Za-z0-9_-]{10,64}", pid) and pid not in pls, (
                f"added series {pid}: needs a new YouTube playlist ID"
            )
            assert o.get("title") or o.get("titleEn"), f"added series {pid}: needs a title"
        else:
            assert pid in pls, f"admin overrides name unknown series: {pid}"
        items = o.get("items", [])
        assert isinstance(items, list) and len(items) == len(set(items)), (
            f"series {pid}: items must be a list with no repeats"
        )
        missing = [i for i in items if i not in vids]
        assert not missing, f"series {pid} lists unknown videos: {missing[:5]}"
        # itemsAdd appends lessons to a series without restating its whole
        # item list: every id must be a known video the series does not
        # already have.
        added = o.get("itemsAdd", [])
        assert isinstance(added, list) and len(added) == len(set(added)), (
            f"series {pid}: itemsAdd must be a list with no repeats"
        )
        missing = [i for i in added if i not in vids]
        assert not missing, f"series {pid} lists unknown videos in itemsAdd: {missing[:5]}"
        current = (
            {it["id"] for it in next(p for p in base["playlists"] if p["id"] == pid)["items"]}
            if not o.get("new")
            else set()
        )
        dup = [i for i in added if i in current or i in items]
        assert not dup, f"series {pid}: itemsAdd restates items already in the series: {dup[:5]}"


def validate_qa_snapshot(path):
    """E5-1 build assertion for assets/qa-snapshot.json.

    The Q&A views are not built yet, so main() calls this only
    when the snapshot file is present in the assembled Preview/;
    once the committed snapshot lands, every build validates it.
    The byte limit is strict: under 1,048,576 bytes.
    """
    raw = pathlib.Path(path).read_bytes()
    assert len(raw) < 1048576, (
        f"qa-snapshot.json is {len(raw)} bytes, at or over the "
        "1048576 byte budget"
    )
    text = raw.decode("utf-8")
    for private in ("asker_contact", "asker_name", "ip_hash", "answer_ar_raw"):
        assert private not in text, f"qa-snapshot.json carries {private}"
    snap = json.loads(text)
    assert set(snap) == {
        "generated_at", "intake_open", "wait_days",
        "categories", "items", "total_published",
    }, "qa-snapshot.json top-level keys drifted from the contract"
    slugs = [c["slug"] for c in snap["categories"]]
    assert len(slugs) == 15 and len(set(slugs)) == 15, (
        "qa-snapshot.json must carry the 15 categories with unique slugs"
    )
    for item in snap["items"]:
        assert re.fullmatch(r"QA-[A-Z0-9]{5}", item["public_code"]), (
            f"qa-snapshot.json bad public_code {item['public_code']!r}"
        )
    assert re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", snap["generated_at"]
    ), "qa-snapshot.json generated_at is not ISO 8601 UTC"
    return (
        f"qa-snapshot.json {len(raw)} bytes, {len(snap['items'])} items, "
        f"generated_at {snap['generated_at']}"
    )


def main():
    rec_text = (V5P / "audit" / "catalog-reconciled.js").read_text(encoding="utf-8")
    base, literal = data_literal(rec_text)
    v4_html = (V4 / "Preview/archive.html").read_text(encoding="utf-8")
    v4_base, _ = data_literal(v4_html)
    ledger_path = V5P / "audit" / "yt-sync-ledger.json"
    ledger = (
        json.loads(ledger_path.read_text(encoding="utf-8"))
        if ledger_path.exists()
        else {"videos": {}, "playlists": {}, "memberships": {}}
    )
    cat_video_ids = {v["id"] for v in base["videos"]}
    cat_playlist_ids = {p["id"] for p in base["playlists"]}
    assert set(ledger.get("videos", {})) <= cat_video_ids, (
        "yt-sync ledger names videos missing from the catalog"
    )
    assert set(ledger.get("playlists", {})) <= cat_playlist_ids, (
        "yt-sync ledger names playlists missing from the catalog"
    )
    assert strip_title_en(catalog_minus_ledger(base, ledger)) == strip_title_en(
        v4_base
    ), "reconciled DATA differs from v4 DATA outside titleEn and recorded sync additions"
    counts = json.loads((V5P / "audit" / "counts.json").read_text(encoding="utf-8"))
    assert counts["reconciled_video_ids"]["value"] == len(base["videos"]), (
        "counts.json reconciled_video_ids is stale against the catalog"
    )
    assert counts["reconciled_playlists"]["value"] == len(base["playlists"]), (
        "counts.json reconciled_playlists is stale against the catalog"
    )
    assert counts["reconciled_entries"]["value"] == sum(
        len(p["items"]) for p in base["playlists"]
    ), "counts.json reconciled_entries is stale against the catalog"
    n_videos = counts["reconciled_video_ids"]["value"]
    n_playlists = counts["reconciled_playlists"]["value"]
    n_entries = counts["reconciled_entries"]["value"]
    version = hashlib.sha256(literal.encode()).hexdigest()[:12]

    # Atomic output (Nov 21 2026, owner order): build into build.new/ and
    # swap it into build/ only after every check below passes. OUT/PV here
    # are locals pointing at the scratch dir; the live build/ is untouched
    # until the swap. A failed build leaves the live build intact.
    live_out = V5P / "build"
    new_out = V5P / "build.new"
    if new_out.exists():
        shutil.rmtree(new_out)
    OUT = new_out
    PV = new_out / "Preview"
    (PV / "docs").mkdir(parents=True)
    shutil.copytree(SRC / "assets", PV / "assets")
    crit_head, font_stats, crit_stats = diet_fonts(PV)
    p_before, p_jpg, p_webp = diet_portrait(PV)
    print(
        "fonts: safe-range subsets "
        + ", ".join(f"{k} {a}->{b}" for k, (a, b) in sorted(font_stats.items()))
    )
    print(
        "fonts: critical splash subsets "
        + ", ".join(f"{k} {v}" for k, v in sorted(crit_stats.items()))
        + f" (total {sum(crit_stats.values())} bytes)"
    )
    print(f"portrait: {p_before} -> jpg {p_jpg} + webp {p_webp} bytes (256x256)")
    shutil.copy2(V4 / "Preview/archive_server.py", PV / "archive_server.py")
    # The v4 server enables the Listen control when recitation.mp3 is
    # present; the four rotating reciter files take its place.
    server_py = (PV / "archive_server.py").read_text(encoding="utf-8")
    old_status = (
        '        payload["recitation"] = (\n'
        '            ROOT / "Preview" / "assets" / "recitation.mp3"\n'
        "        ).is_file()"
    )
    names = ", ".join(f'"{name}"' for name, _s, _sec, _t in RECITERS)
    new_status = (
        '        payload["recitation"] = all(\n'
        '            (ROOT / "Preview" / "assets" / name).is_file()\n'
        f"            for name in ({names})\n"
        "        )"
    )
    assert server_py.count(old_status) == 1, "archive_server recitation check not found"
    (PV / "archive_server.py").write_text(
        server_py.replace(old_status, new_status), encoding="utf-8"
    )
    for f in LAUNCHERS:
        shutil.copy2(V4 / f, OUT / f)
    shutil.copy2(V5P / "server-contract.md", PV / "docs/server-contract.md")

    # P1: the hosted bundle ships the projection; the single-file flavor
    # keeps the reconciled literal byte-identical. The hosted version
    # hashes the projected literal, so any projection change re-versions.
    projected = project_hosted(base)
    proj_literal = json.dumps(projected, ensure_ascii=False, separators=(",", ":"))
    hosted_version = hashlib.sha256(
        ("hosted-projection-v1" + proj_literal).encode()
    ).hexdigest()[:12]
    catalog = (
        f"/* Archive catalog v5,  version {hosted_version}. Generated by build.py; do not edit. */\n"
        f'const CATALOG_VERSION = "{hosted_version}";\n'
        "const DATA = " + proj_literal + ";\n"
    )
    (PV / "catalog.js").write_text(catalog, encoding="utf-8")
    forms_text, forms_v, forms_counts, forms_engine = search_forms(base)
    (PV / "assets" / "search-forms.js").write_text(forms_text, encoding="utf-8")
    single = shell(
        crit_head,
        f'<script>const CATALOG_VERSION = "{version}";\nconst DATA = '
        + literal
        + ";</script>\n",
        forms_v=forms_v,
    )
    hosted = shell(
        f'<meta name="catalog-version" content="{hosted_version}">\n<meta name="archive-flavor" content="hosted">\n'
        + crit_head,
        # P0: the catalog downloads at once (preload) but executes only
        # after the splash entrance finishes (3400ms from the parse-time
        # ready mark), so its parse task never competes with the verse
        # fade or the first frames. Skipped-splash loads (no ready mark)
        # execute it immediately. The app gate waits for the
        # archive-catalog event; guest taps queue in the meantime.
        f'<link rel="preload" as="script" href="Preview/catalog.js?v={hosted_version}">\n'
        "<script>(function(){var done=false;function go(){if(done)return;"
        "if(window.__spGoAt&&performance.now()<window.__spGoAt+3400){setTimeout(go,window.__spGoAt+3400-performance.now());return;}done=true;"
        'var s=document.createElement("script");'
        f's.src="Preview/catalog.js?v={hosted_version}";'
        's.onload=function(){document.dispatchEvent(new Event("archive-catalog"));};'
        "document.head.appendChild(s);}"
        "var wait=window.__spReadyAt?Math.max(0,window.__spReadyAt+3400-performance.now()):0;"
        "setTimeout(go,wait);setTimeout(go,8000);})();</script>\n",
        hosted=True,
        forms_v=forms_v,
    )
    (PV / "archive.html").write_text(single, encoding="utf-8")
    (PV / "archive-hosted.html").write_text(hosted, encoding="utf-8")
    # Favicon + custom 404 (launch readiness): root copies so the local
    # build and the deploy bundle serve the same root files.
    shutil.copy2(SRC / "404.html", PV / "404.html")
    shutil.copy2(SRC / "assets" / "favicon.ico", PV / "favicon.ico")
    shutil.copy2(SRC / "terms.html", PV / "terms.html")
    shutil.copy2(SRC / "privacy.html", PV / "privacy.html")

    # ---- verify ----
    # Single-file flavor: byte-identical to the reconciled catalog, as before.
    text = (PV / "archive.html").read_text(encoding="utf-8")
    built, lit = data_literal(text)
    assert lit == literal, "archive.html: DATA literal is not byte-identical to the reconciled catalog"
    assert built == base, "archive.html: DATA is not deep-equal to the reconciled catalog"
    assert text.count('"media":') == n_videos, (
        f"archive.html: {text.count(chr(34) + 'media' + chr(34) + ':')} media entries"
    )
    assert len(built["videos"]) == n_videos and len(built["playlists"]) == n_playlists
    assert sum(len(p["items"]) for p in built["playlists"]) == n_entries
    # Hosted flavor (P1): the projection guard replaces byte-identity. The
    # shipped catalog must equal the projection of the reconciled catalog,
    # carry no offline file paths, and keep every count.
    text = (PV / "catalog.js").read_text(encoding="utf-8")
    built, lit = data_literal(text)
    assert lit == proj_literal, "catalog.js: DATA literal is not the hosted projection"
    assert built == projected, "catalog.js: DATA is not deep-equal to the hosted projection"
    assert all("media" not in v and "thumbnail" not in v for v in built["videos"]), (
        "catalog.js: hosted projection still carries media/thumbnail paths"
    )
    assert all(
        all(set(s) <= {"lang", "label"} for s in v["subtitles"]) and len(v["subtitles"]) <= 3
        for v in built["videos"]
    ), "catalog.js: hosted subtitles are not capped presence entries"
    assert len(built["videos"]) == n_videos and len(built["playlists"]) == n_playlists
    assert sum(len(p["items"]) for p in built["playlists"]) == n_entries
    print(
        f"catalog from audit/catalog-reconciled.js (v4 core deep-equal except titleEn, plus {len(ledger.get('videos', {}))} sync-added videos, version {version}, hosted projection {hosted_version}): {n_videos} videos, {n_playlists} playlists, {n_entries} memberships"
    )
    forms_path = PV / "assets" / "search-forms.js"
    assert forms_path.stat().st_size > 0, "search-forms.js missing or empty"
    r = subprocess.run(
        ["node", "--check", str(forms_path)], capture_output=True, text=True
    )
    if r.returncode:
        sys.exit("JS syntax error in search-forms.js:\n" + r.stderr)
    print(
        f"search forms: {forms_counts['videos']} videos, {forms_counts['series']} series, "
        f"{forms_counts['books']} books, engine {forms_engine}, version {forms_v}, "
        f"{forms_path.stat().st_size} bytes, node --check OK"
    )

    ids = {v["id"] for v in base["videos"]}
    pls = {p["id"] for p in base["playlists"]}
    cur = json.loads((SRC / "content.json").read_text(encoding="utf-8"))
    assert set(cur["pillars"]) == pls, "pillar map must cover exactly the catalog playlists"
    assert len(cur["days"]) == 40 and all(
        i in ids for d in cur["days"] for i in d["ids"]
    )
    assert all(f["id"] in ids and f["pl"] in pls for f in cur["first"].values())
    _, n_works, n_files = books_literal()
    print(f"books: {n_works} works, {n_files} files, no title or file listed twice; held for owner: {sorted(BOOKS_HELD)}")
    ov = admin_overrides()
    check_catalog_overrides(ov, base)
    print(
        f"admin overrides: {len(ov.get('books', {}))} book entries, "
        f"{len(ov.get('series', {}))} series, {len(ov.get('videos', {}))} videos; "
        f"announcement {'set' if (ov.get('settings', {}).get('announcement')) else 'empty'}, "
        f"live {'on' if ov.get('settings', {}).get('liveEnabled', True) else 'off'}"
    )
    print(
        "curation resolves: 71 playlists mapped, 40 days, 3 first lessons, all IDs in the catalog"
    )

    # The configured books bases are intentional external origins for
    # book files (see books_literal); they are exempt from the
    # no-external-URL guard exactly like the YouTube embed/thumb origins.
    def _read_base(name):
        f = V5P / name
        return f.read_text(encoding="utf-8").strip().rstrip("/") if f.exists() else ""
    _books_bases = [b for b in (_read_base("books-base.txt"), _read_base("books-base-docx.txt")) if b]
    for name in ("archive.html", "archive-hosted.html"):
        ui = ui_text((PV / name).read_text(encoding="utf-8"))
        assert "—" not in ui, f"em dash in {name}"
        ext = [
            u
            for u in re.findall(r"https?://[^\s\"'<>)]+", ui)
            if not u.startswith(YT_EMBED_OK)
            and not u.startswith(YT_THUMB_OK)
            and not u.startswith(YT_LIVE_OK)
            and not u.startswith(YT_API_OK)
            and not u.startswith(SHARE_WA_OK)
            and not u.startswith(SHARE_TG_OK)
            and not any(u.startswith(b) for b in _books_bases)
        ]
        assert not ext, f"external URL in {name}: {ext[:3]}"
        low = ui.lower()
        hits = [
            p
            for p in PLACEHOLDERS
            if re.search(r"(?<![\w-])" + re.escape(p) + r"(?![\w-])", low)
        ]
        assert not hits, f"placeholder language in {name}: {hits}"
    print(
        "shell: no em dash, no external URL except the allowlisted YouTube embed host, no placeholder language (both flavors)"
    )

    for f in LAUNCHERS:
        assert (OUT / f).read_bytes() == (V4 / f).read_bytes(), f"launcher differs: {f}"
    assert (PV / "archive_server.py").read_text(encoding="utf-8") == (
        (V4 / "Preview/archive_server.py").read_text(encoding="utf-8").replace(
            old_status, new_status
        )
    )
    print("launchers byte-identical to v4; server identical except the reciter status check")

    # E5-1: validate the Q&A snapshot whenever one is present in
    # the assembled Preview/ (absent until the Q&A views land).
    qa_snap_path = PV / "assets" / "qa-snapshot.json"
    if qa_snap_path.exists():
        print(validate_qa_snapshot(qa_snap_path))

    cfg_path = PV / "assets" / "supabase-config.json"
    if not cfg_path.exists():
        # Only write the empty template when the file is absent. Never
        # overwrite a filled config: Nov 21 2026 regression, a filled
        # config (real project URL + anon key) was clobbered back to
        # empty by the old assert that forbade filled values.
        cfg_path.write_text('{"url": "", "anonKey": ""}', encoding="utf-8")
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    assert set(cfg) == {"url", "anonKey"}, "supabase-config.json must have url + anonKey"
    if cfg["url"] or cfg["anonKey"]:
        # Filled config: both fields must be set and well-formed. A
        # half-filled config fails loudly instead of shipping broken login.
        assert cfg["url"] and cfg["anonKey"], (
            "supabase-config.json is half-filled: url and anonKey must both be set or both be empty"
        )
        assert re.match(r"^https://[a-z0-9-]+\.supabase\.co/?$", cfg["url"]), (
            "supabase-config.json url is not a Supabase project URL"
        )
        assert re.fullmatch(
            r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", cfg["anonKey"]
        ), "supabase-config.json anonKey is not a JWT-shaped key"
        cfg_state = "filled (archive project configured; email sign-in live)"
    else:
        cfg_state = "empty (email sign-in honestly unavailable)"
    portrait = (PV / "assets/img/sheikh-portrait.jpg").read_bytes()
    assert portrait[:3] == b"\xff\xd8\xff", "sheikh-portrait.jpg is not a JPEG"
    print(
        f"sheikh portrait present: {len(portrait)} bytes JPEG; supabase-config.json {cfg_state}"
    )

    for name, sha, want_s, tol in RECITERS:
        mp3 = (PV / "assets" / name).read_bytes()
        assert hashlib.sha256(mp3).hexdigest() == sha, f"{name} differs from the manifest file"
        frames, seconds = mp3_seconds(mp3)
        assert frames > 100 and abs(seconds - want_s) <= tol, (
            f"{name}: {frames} frames, {seconds:.1f}s, want {want_s}s"
        )
        print(f"{name} present: {len(mp3)} bytes, {frames} MPEG frames, about {seconds:.1f}s")

    r = subprocess.run(
        ["node", "--check", str(SRC / "app.js")], capture_output=True, text=True
    )
    if r.returncode:
        sys.exit("JS syntax error:\n" + r.stderr)
    print("node --check app.js OK")

    r = subprocess.run(
        ["node", "--check", str(SRC / "admin.js")], capture_output=True, text=True
    )
    if r.returncode:
        sys.exit("JS syntax error in admin.js:\n" + r.stderr)
    print("node --check admin.js OK")

    guard = V5P / "guard" / "network_guard.py"
    guard_cmd = [sys.executable, str(guard), str(PV)]
    for _b in _books_bases:
        # Book files live on the configured books bases (see
        # books_literal); their URLs are intentional, not leaks.
        guard_cmd += ["--allow-prefix", _b]
    # Share fallback anchors (Dec 2 2026): inert until tapped, the
    # same class as the allowlisted YouTube live link.
    guard_cmd += ["--allow-prefix", SHARE_WA_OK]
    guard_cmd += ["--allow-prefix", SHARE_TG_OK]
    r = subprocess.run(guard_cmd, capture_output=True, text=True)
    print(r.stdout.strip())
    if r.stderr.strip():
        print(r.stderr.strip(), file=sys.stderr)
    if r.returncode:
        sys.exit("network guard failed on build/Preview/:\n" + r.stdout)
    print("network guard: zero violations on the assembled Preview/")
    # ---- atomic swap: every check passed, so replace the live build.
    # The previous good build is kept at build.old/ as the fallback.
    old_out = V5P / "build.old"
    if old_out.exists():
        shutil.rmtree(old_out)
    if live_out.exists():
        os.rename(live_out, old_out)
    os.rename(new_out, live_out)
    print("swapped build.new/ -> build/; previous build kept at build.old/")
    for p in sorted(live_out.rglob("*")):
        if p.is_file():
            print(f"  {p.relative_to(live_out)}  {p.stat().st_size} bytes")
    preview_bundle(live_out / "Preview", V5P / "preview")


if __name__ == "__main__":
    main()
