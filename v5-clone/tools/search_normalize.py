"""Arabic search normalization for the Sheikh archive site.

Builds search forms with camel_tools 1.6.0 so that a query typed the way
people actually type (no hamza seats, no diacritics, heh for teh marbuta,
yeh for alef maksura, Latin or Eastern digits, words in any order) matches
titles written the way the channel writes them.

build.py imports this module and emits assets/search-forms.js at build
time, keyed by catalog id, so the forms can never go stale against the
catalog. The hosted catalog projection (diet P1) keeps id, title and
titleEn, so the forms asset joins cleanly under both flavors; the page
also computes fallback pools from the titles themselves, so search keeps
working if the asset never loads.

Engine: camel_tools when importable (the design authority; run the
parity check below to prove the fallback agrees). When camel_tools is
absent (a plain system python3), a standard-library mirror of the same
rules runs instead, so the build never depends on a venv path. The
parity command compares both engines over the full catalog and fails
loudly on any difference.

Rules (glossary alignment refers to audit/glossary-en.md, which fixes one
English rendering per Arabic term and converts Arabic-Indic digits to
Latin digits in English titles):

 1. Unicode compatibility fold (camel_tools normalize_unicode: NFKC plus
    Arabic presentation-form folding). Titles carry the ligatures
    U+FDFA (12 titles) and U+FDFB (59 titles); a user types the
    spelled-out words, never the glyph. Folding turns the glyph into
    the words so both meet.
 2. Dediacritization (camel_tools dediac_ar) plus tatweel removal. 167
    video titles are vocalized; queries almost never are. Covers the
    full Arabic mark set (harakat, shadda, superscript alef, Qur'anic
    annotation marks, variation selector U+FE0F).
 3. Hamza seat unification: U+0622, U+0623, U+0625, U+0671 to bare alef
    (camel_tools normalize_alef_ar); U+0624 to waw; U+0626 to yeh.
    Keyboards and habits drop seats.
 4. Teh marbuta to heh and alef maksura to yeh as the canonical form
    (camel_tools normalize_teh_marbuta_ar, normalize_alef_maksura_ar),
    with the original spellings kept as additional tokens. The two most
    common typing swaps in Arabic search; keeping the originals
    preserves exact-match behaviour.
 5. Hamza-drop variant: standalone hamza U+0621 removed, and the doubled
    yeh that rule 3 creates from yeh-hamza collapsed. Users who drop the
    hamza entirely type the shorter form; seat unification alone still
    misses those. Stored only as additional tokens, never replacing the
    canonical form.
 6. Digits: Arabic-Indic U+0660..U+0669 and Eastern Arabic-Indic
    U+06F0..U+06F9 to ASCII 0..9. Lesson numbers in titles are
    Arabic-Indic; queries arrive as ASCII or Eastern digits.
 7. Persian-keyboard letters: U+06CC to yeh, U+06A9 to kaf.
 8. Latin side: lowercase; apostrophes deleted so Qur'an meets quran
    (691 English titles carry an apostrophe); hyphens and all other
    punctuation become spaces so al-Baqarah meets "al baqarah".
 9. Whitespace collapse and tokenization (camel_tools
    simple_word_tokenize for token boundaries). Matching is token-AND:
    every query token must appear inside some title token, so skipped
    words, reordering and punctuation between words stop mattering.

Forms per item: [canonical, alt] where canonical is the rule 1-9 string
over the Arabic title plus the English title, and alt is a space-joined
string of additional tokens (original teh-marbuta / alef-maksura /
hamza-seat spellings after dediacritization, plus hamza-drop variants),
present only when it adds a token the canonical string lacks.
"""

import json
import pathlib
import re
import unicodedata

try:
    from camel_tools.tokenizers.word import simple_word_tokenize
    from camel_tools.utils.dediac import dediac_ar
    from camel_tools.utils.normalize import (
        normalize_alef_ar,
        normalize_alef_maksura_ar,
        normalize_teh_marbuta_ar,
        normalize_unicode,
    )

    ENGINE = "camel_tools"
except ImportError:  # pragma: no cover - exercised by the parity check
    ENGINE = "stdlib"

    # Standard-library mirror of the camel_tools calls above. The parity
    # check (main, "parity") proves this mirror agrees with camel_tools
    # on every catalog title; keep the two in step.
    _MARKS = re.compile(
        "[\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8"
        "\u06ea-\u06ed\u08d3-\u08e1]"
    )

    def normalize_unicode(s):
        return unicodedata.normalize("NFKC", s)

    def dediac_ar(s):
        return _MARKS.sub("", s)

    def normalize_alef_ar(s):
        return re.sub("[\u0622\u0623\u0625\u0671]", "\u0627", s)

    def normalize_alef_maksura_ar(s):
        return s.replace("\u0649", "\u064a")

    def normalize_teh_marbuta_ar(s):
        return s.replace("\u0629", "\u0647")

    def simple_word_tokenize(s):
        return s.split()


# Rule 3 (waw/yeh hamza seats), rule 7 (Persian letters), rule 6 (digits).
_CHAR_MAP = {
    "\u0624": "\u0648",  # waw hamza -> waw
    "\u0626": "\u064a",  # yeh hamza -> yeh
    "\u06cc": "\u064a",  # Farsi yeh -> yeh
    "\u06a9": "\u0643",  # keheh -> kaf
}
for _i in range(10):
    _CHAR_MAP[chr(0x0660 + _i)] = str(_i)  # Arabic-Indic
    _CHAR_MAP[chr(0x06F0 + _i)] = str(_i)  # Eastern Arabic-Indic

_APOSTROPHES = "'\u2019\u2018\u02bc`"
# Rule 2 leftovers: tatweel, variation selector, high hamza, Arabic
# Extended-A marks that dediac_ar leaves in place.
_EXTRA_MARKS = re.compile("[\u0640\u0674\ufe0f\u08e2\u08d3-\u08e1]")


def _fold_chars(s):
    return "".join(_CHAR_MAP.get(ch, ch) for ch in s)


def _punct_to_space(s):
    out = []
    for ch in s:
        if ch in _APOSTROPHES:
            continue  # rule 8: deleted, not spaced (Qur'an -> quran)
        cat = unicodedata.category(ch)
        out.append(ch if cat[0] in "LMN" else " ")
    return "".join(out)


def light(text):
    """Dediacritized, digit-folded, punctuation-spaced form that KEEPS
    hamza seats, teh marbuta, and alef maksura (the original spelling)."""
    s = normalize_unicode(str(text or ""))
    s = dediac_ar(s)
    s = _EXTRA_MARKS.sub("", s)
    s = _fold_chars(s)
    s = _punct_to_space(s.lower())
    return " ".join(s.split())


def canonical(text):
    """The single search form every query is also reduced to (rules 1-9)."""
    s = normalize_unicode(str(text or ""))
    s = dediac_ar(s)
    s = _EXTRA_MARKS.sub("", s)
    s = normalize_alef_ar(s)
    s = normalize_alef_maksura_ar(s)
    s = normalize_teh_marbuta_ar(s)
    s = _fold_chars(s)
    s = _punct_to_space(s.lower())
    return " ".join(s.split())


def hamza_drop(token):
    """Rule 5 variant of one canonical token."""
    t = token.replace("\u0621", "")
    t = re.sub("\u064a\u064a+", "\u064a", t)
    return t


def forms_for(*texts):
    """Return [canonical, alt_or_None] for the joined source texts."""
    joined = " ".join(t for t in texts if t)
    can = canonical(joined)
    can_tokens = set(can.split())
    alt = []
    for tok in simple_word_tokenize(light(joined)):
        if tok not in can_tokens and tok not in alt:
            alt.append(tok)  # original spelling (rule 4 keep-original)
    for tok in list(can_tokens):
        hd = hamza_drop(tok)
        if hd and hd != tok and hd not in can_tokens and hd not in alt:
            alt.append(hd)  # rule 5 variant
    return [can, " ".join(sorted(alt)) or None]


def query_tokens(query):
    """Query side mirror of canonical(), then tokenize (rule 9)."""
    return canonical(query).split()


def matches(query, form):
    """Token-AND match: every query token (or its hamza-drop variant)
    must appear inside some canonical or alt token."""
    can, alt = form
    pool = can.split() + (alt.split() if alt else [])
    for qt in query_tokens(query):
        variants = {qt, hamza_drop(qt)}
        if not any(v in tok for tok in pool for v in variants):
            return False
    return True


def build_forms(videos, playlists, books):
    """Forms for every shipped item, keyed by id.

    videos/playlists: catalog entries with id/title/titleEn (admin
    overrides already applied by the caller). books: shipped book works
    with id/ar/en/author_ar/author_en (books_literal output).
    """
    return {
        "videos": {
            v["id"]: forms_for(v.get("title"), v.get("titleEn")) for v in videos
        },
        "series": {
            p["id"]: forms_for(p.get("title"), p.get("titleEn")) for p in playlists
        },
        "books": {
            b["id"]: forms_for(
                b.get("ar"), b.get("en"), b.get("author_ar"), b.get("author_en")
            )
            for b in books
        },
    }


def _load_catalog(v5):
    t = (v5 / "audit" / "catalog-reconciled.js").read_text(encoding="utf-8")
    return json.loads(t[t.index("{") : t.rindex("}") + 1])


def _parity(v5):
    """Prove the stdlib mirror agrees with camel_tools on every title.

    Run with the camel_tools venv. Recomputes canonical() with the
    mirror functions and compares against the camel_tools result.
    """
    assert ENGINE == "camel_tools", "parity needs the camel_tools venv"
    marks = re.compile(
        "[\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8"
        "\u06ea-\u06ed\u08d3-\u08e1]"
    )

    def mirror(text):
        s = unicodedata.normalize("NFKC", str(text or ""))
        s = marks.sub("", s)
        s = _EXTRA_MARKS.sub("", s)
        s = re.sub("[\u0622\u0623\u0625\u0671]", "\u0627", s)
        s = s.replace("\u0649", "\u064a").replace("\u0629", "\u0647")
        s = _fold_chars(s)
        s = _punct_to_space(s.lower())
        return " ".join(s.split())

    data = _load_catalog(v5)
    texts = []
    for v in data["videos"]:
        texts.append((v.get("title") or "") + " " + (v.get("titleEn") or ""))
    for p in data["playlists"]:
        texts.append((p.get("title") or "") + " " + (p.get("titleEn") or ""))
    bad = []
    for t in texts:
        a, b = canonical(t), mirror(t)
        if a != b:
            bad.append((t, a, b))
    print(f"parity: {len(texts)} titles, {len(bad)} differences")
    for t, a, b in bad[:10]:
        print("DIFF", repr(t[:80]), "\n  camel:", a[:120], "\n  mirror:", b[:120])
    return 1 if bad else 0


if __name__ == "__main__":
    import sys

    v5 = pathlib.Path(__file__).resolve().parent.parent
    if len(sys.argv) > 1 and sys.argv[1] == "parity":
        sys.exit(_parity(v5))
    if len(sys.argv) > 1 and sys.argv[1] == "build":
        data = _load_catalog(v5)
        forms = build_forms(data["videos"], data["playlists"], [])
        out = pathlib.Path(__file__).with_name("search-forms-check.json")
        out.write_text(
            json.dumps(forms, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        print(f"engine={ENGINE} videos={len(forms['videos'])} "
              f"series={len(forms['series'])} bytes={out.stat().st_size}")
    else:
        for sample in [
            "الإِسْرَاءُ وَالْمِعْرَاجُ ﷺ",
            "سورة البقرة ١٤٣٩هـ",
            "Surah al-Baqarah: the Noble Qur'an",
            "٣٥- اسم الله ﷻ ( الحليم )",
        ]:
            print(repr(sample), "->", forms_for(sample))
