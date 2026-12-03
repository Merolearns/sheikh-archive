#!/usr/bin/env python3
"""YouTube catalog sync for the Sheikh archive (standing rule, Dec 2 2026).

Keeps audit/catalog-reconciled.js in step with the Sheikh's YouTube
channel (UCL3kWde1EGAWiFQ5hw_YkDA) with no manual work:

  discover  List the channel's public videos and playlists (yt-dlp flat
            extraction; no API key), diff against the catalog, fetch
            metadata + embed checks for new videos, and write a report.
  apply     Fold a discover report into the catalog: append new videos
            (English titles supplied by the operator agent per
            audit/glossary-en.md), append playlist memberships, add new
            playlists (+ pillars entry), recompute counts, and record
            every addition in audit/yt-sync-ledger.json. Videos that
            fail verification are held out and reported, never shipped
            broken. Catalog entries whose videos vanished from YouTube
            are NEVER removed; they are probed and logged.

build.py guards the result: the catalog minus the ledger's additions
must still deep-equal the v4 catalog (titleEn aside), so growth is
only ever the recorded sync additions.
"""

import argparse
import json
import pathlib
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import date

V5P = pathlib.Path(__file__).resolve().parent.parent
AUDIT = V5P / "audit"
CATALOG_JS = AUDIT / "catalog-reconciled.js"
COUNTS_JSON = AUDIT / "counts.json"
LEDGER_JSON = AUDIT / "yt-sync-ledger.json"
CONTENT_JSON = V5P / "src" / "content.json"
CHANNEL_ID = "UCL3kWde1EGAWiFQ5hw_YkDA"
UPLOADS_PL = "UU" + CHANNEL_ID[2:]
YTDLP = str(pathlib.Path.home() / ".local" / "bin" / "yt-dlp")
ORDER_SENTINEL = 2147483647


def load_catalog():
    text = CATALOG_JS.read_text(encoding="utf-8")
    j = text.find("{", text.find("const DATA ="))
    data, _ = json.JSONDecoder().raw_decode(text[j:])
    return data


def save_catalog(data):
    literal = json.dumps(data, ensure_ascii=False, separators=(", ", ": "))
    CATALOG_JS.write_text(f"const DATA = {literal};\n", encoding="utf-8")


def load_ledger():
    if LEDGER_JSON.exists():
        return json.loads(LEDGER_JSON.read_text(encoding="utf-8"))
    return {"videos": {}, "playlists": {}, "memberships": {}}


def ytdlp_flat(url):
    """[(id, title)] for a playlist URL, in playlist order."""
    out = subprocess.run(
        [YTDLP, "--flat-playlist", "--print", "%(id)s\t%(title)s", url],
        capture_output=True, text=True, timeout=1800,
    )
    if out.returncode != 0:
        raise RuntimeError(f"yt-dlp flat failed for {url}: {out.stderr[-500:]}")
    rows = []
    for line in out.stdout.splitlines():
        parts = line.split("\t")
        if parts and re.fullmatch(r"[A-Za-z0-9_-]{11}", parts[0]):
            rows.append((parts[0], parts[1] if len(parts) > 1 else ""))
    return rows


def ytdlp_playlists():
    """[(playlist_id, title)] for the channel's playlists page."""
    out = subprocess.run(
        [YTDLP, "--flat-playlist", "--print", "%(id)s\t%(title)s",
         f"https://www.youtube.com/channel/{CHANNEL_ID}/playlists"],
        capture_output=True, text=True, timeout=1800,
    )
    if out.returncode != 0:
        raise RuntimeError(f"yt-dlp playlists failed: {out.stderr[-500:]}")
    rows = []
    for line in out.stdout.splitlines():
        parts = line.split("\t")
        if parts and parts[0].startswith("PL"):
            rows.append((parts[0], parts[1] if len(parts) > 1 else ""))
    return rows


def video_meta(vid):
    """Full metadata for one video (Arabic titles requested)."""
    out = subprocess.run(
        [YTDLP, "--dump-json", "--no-playlist",
         "--extractor-args", "youtube:lang=ar",
         f"https://www.youtube.com/watch?v={vid}"],
        capture_output=True, text=True, timeout=600,
    )
    if out.returncode != 0:
        return None, out.stderr.strip().splitlines()[-1] if out.stderr.strip() else "yt-dlp failed"
    d = json.loads(out.stdout)
    return {
        "id": vid,
        "title": (d.get("title") or "").strip(),
        "duration": int(d.get("duration") or 0),
        "uploadDate": _fmt_date(d.get("upload_date")),
        "availability": d.get("availability"),
        "live_status": d.get("live_status"),
    }, None


def _fmt_date(yyyymmdd):
    if yyyymmdd and re.fullmatch(r"\d{8}", yyyymmdd):
        return f"{yyyymmdd[:4]}-{yyyymmdd[4:6]}-{yyyymmdd[6:8]}"
    return ""


def oembed_ok(vid):
    """True when YouTube allows embedding this video (exists + embeddable)."""
    url = ("https://www.youtube.com/oembed?format=json&url=" +
           urllib.parse.quote(f"https://www.youtube.com/watch?v={vid}", safe=""))
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status == 200, r.status
    except urllib.error.HTTPError as e:
        return False, e.code
    except Exception as e:  # network hiccup: not a verdict on the video
        return None, str(e)


def playlist_rss_items(pid):
    """Latest ~15 video ids in a playlist, from its RSS feed (no API key)."""
    url = f"https://www.youtube.com/feeds/videos.xml?playlist_id={pid}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode("utf-8", "replace")
    return re.findall(r"<yt:videoId>([^<]+)</yt:videoId>", text)


def _cache_load(cache_dir, name):
    p = cache_dir / name
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))
    return None


def _cache_store(cache_dir, name, value):
    (cache_dir / name).write_text(
        json.dumps(value, ensure_ascii=False), encoding="utf-8")


def discover(args):
    import time as _time

    cache_dir = pathlib.Path(args.cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    stamp = cache_dir / "run-stamp.json"
    now = _time.time()
    fresh = False
    if stamp.exists():
        try:
            fresh = now - json.loads(stamp.read_text(encoding="utf-8"))["t"] < 7200
        except Exception:
            fresh = False
    if not fresh:
        for old in cache_dir.glob("*.json"):
            old.unlink()
        _cache_store(cache_dir, "run-stamp.json", {"t": now})

    catalog = load_catalog()
    cat_ids = {v["id"] for v in catalog["videos"]}
    cat_pls = {p["id"]: p for p in catalog["playlists"]}

    uploads = _cache_load(cache_dir, "uploads.json")
    if uploads is None:
        uploads = ytdlp_flat(f"https://www.youtube.com/playlist?list={UPLOADS_PL}")
        _cache_store(cache_dir, "uploads.json", uploads)
    public_ids = [i for i, _ in uploads]
    public_set = set(public_ids)

    channel_pls = _cache_load(cache_dir, "playlists.json")
    if channel_pls is None:
        channel_pls = ytdlp_playlists()
        _cache_store(cache_dir, "playlists.json", channel_pls)
    channel_pls = [tuple(x) for x in channel_pls]
    new_playlists = [(pid, t) for pid, t in channel_pls if pid not in cat_pls]

    # Membership: routine runs read each playlist's RSS feed; --membership
    # flat lists every playlist in full (baseline + monthly reconciliation,
    # catches deep backfills RSS cannot see). Playlist RSS returns only the
    # first ~15 items in playlist order (proven Dec 3, 2026: episodes
    # 24-29 appended to a 21-item playlist were invisible to RSS), so a
    # full 15-item RSS window is truncated and that playlist is listed
    # flat instead. Cache keys carry the mode so a flat run never reuses
    # RSS-window data.
    membership = {}  # video id -> [playlist ids in channel order]
    pl_items = {}
    missing_pls = [pid for pid, _t in channel_pls
                   if _cache_load(cache_dir, f"pl-{args.membership}-{pid}.json") is None]
    if missing_pls:
        from concurrent.futures import ThreadPoolExecutor

        def _fetch_pl(pid):
            if args.membership == "flat":
                items = [i for i, _ in ytdlp_flat(f"https://www.youtube.com/playlist?list={pid}")]
            else:
                items = playlist_rss_items(pid)
                if len(items) >= 15:
                    items = [i for i, _ in ytdlp_flat(f"https://www.youtube.com/playlist?list={pid}")]
            _cache_store(cache_dir, f"pl-{args.membership}-{pid}.json", items)
            return pid

        with ThreadPoolExecutor(max_workers=6) as ex:
            list(ex.map(_fetch_pl, missing_pls))
    for pid, _t in channel_pls:
        items = _cache_load(cache_dir, f"pl-{args.membership}-{pid}.json")
        pl_items[pid] = items
        for vid in items:
            membership.setdefault(vid, []).append(pid)

    new_ids = [vid for vid in public_ids if vid not in cat_ids]
    missing_meta = [vid for vid in new_ids
                    if _cache_load(cache_dir, f"meta-{vid}.json") is None]
    if missing_meta:
        from concurrent.futures import ThreadPoolExecutor

        def _fetch_meta(vid):
            meta, err = video_meta(vid)
            embed, embed_detail = oembed_ok(vid)
            _cache_store(cache_dir, f"meta-{vid}.json",
                         {"meta": meta, "meta_error": err,
                          "embed_ok": embed, "embed_detail": embed_detail})
            return vid

        with ThreadPoolExecutor(max_workers=6) as ex:
            list(ex.map(_fetch_meta, missing_meta))

    new_videos = []
    for vid in new_ids:
        cached = _cache_load(cache_dir, f"meta-{vid}.json")
        new_videos.append({
            "id": vid,
            "meta": cached["meta"],
            "meta_error": cached["meta_error"],
            "embed_ok": cached["embed_ok"],
            "embed_detail": cached["embed_detail"],
            "playlists": membership.get(vid, []),
        })

    # Membership additions for videos already in the catalog.
    membership_additions = {}
    cat_pl_of = {}
    for p in catalog["playlists"]:
        for it in p["items"]:
            cat_pl_of.setdefault(it["id"], set()).add(p["id"])
    for vid, pls in membership.items():
        if vid not in cat_ids:
            continue
        added = [pid for pid in pls if pid not in cat_pl_of.get(vid, set())]
        if added:
            membership_additions[vid] = added

    vanished = []
    for vid in sorted(cat_ids - public_set):
        cached = _cache_load(cache_dir, f"oembed-{vid}.json")
        if cached is None:
            embed, detail = oembed_ok(vid)
            cached = {"embed_ok": embed, "detail": detail}
            _cache_store(cache_dir, f"oembed-{vid}.json", cached)
        vanished.append({"id": vid, "embed_ok": cached["embed_ok"],
                         "detail": cached["detail"]})

    report = {
        "date": str(date.today()),
        "membership_mode": args.membership,
        "public_videos": len(public_ids),
        "catalog_videos": len(cat_ids),
        "new_videos": new_videos,
        "new_playlists": [{"id": pid, "title": t, "items": pl_items.get(pid, [])}
                          for pid, t in new_playlists],
        "membership_additions": membership_additions,
        "playlist_items": {pid: pl_items[pid] for pid in pl_items
                           if pid in cat_pls or pid in dict(new_playlists)},
        "vanished": vanished,
    }
    pathlib.Path(args.out).write_text(
        json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"public={len(public_ids)} catalog={len(cat_ids)} "
          f"new_videos={len(new_videos)} new_playlists={len(new_playlists)} "
          f"membership_additions={len(membership_additions)} vanished={len(vanished)}")
    for nv in new_videos:
        m = nv["meta"] or {}
        print(f"  NEW {nv['id']} embed={nv['embed_ok']} "
              f"playlists={nv['playlists']} title={m.get('title', nv['meta_error'])[:70]}")
    return 0


def _media_name(title, vid, ext):
    name = f"{title} [{vid}].{ext}"
    return "videos/" + urllib.parse.quote(name, safe="()-._~")


def apply(args):
    report = json.loads(pathlib.Path(args.report).read_text(encoding="utf-8"))
    tr = json.loads(pathlib.Path(args.translations).read_text(encoding="utf-8"))
    video_en = tr.get("videos", {})
    playlist_en = tr.get("playlists", {})
    pillars_in = tr.get("pillars", {})

    catalog = load_catalog()
    ledger = load_ledger()
    today = str(date.today())
    videos = {v["id"]: v for v in catalog["videos"]}
    playlists = {p["id"]: p for p in catalog["playlists"]}
    held = []
    added_videos = []
    added_playlists = []
    memberships_added = {}

    # New playlists first so memberships can reference them.
    content = json.loads(CONTENT_JSON.read_text(encoding="utf-8"))
    for npl in report["new_playlists"]:
        pid = npl["id"]
        if pid in playlists:
            continue
        title_en = playlist_en.get(pid, "")
        first_id = npl["items"][0] if npl["items"] else ""
        cover = ""
        if first_id:
            cover = _media_name(_title_of(report, first_id) or first_id, first_id, "webp")
        playlists[pid] = {
            "id": pid, "cover": cover, "titleEn": title_en,
            "count": 0, "title": npl["title"].strip(), "items": [],
        }
        catalog["playlists"].append(playlists[pid])
        ledger["playlists"][pid] = {"added": today, "titleEnHeld": not title_en}
        pillar = pillars_in.get(pid)
        if not pillar:
            pillar = ["quran", "beginner"]
            held.append(f"playlist {pid} pillar defaulted to {pillar} (no assignment supplied)")
        content["pillars"][pid] = pillar
        added_playlists.append(pid)

    finite_orders = [v["order"] for v in catalog["videos"]
                     if isinstance(v.get("order"), int) and v["order"] != ORDER_SENTINEL]
    next_order = (max(finite_orders) + 1) if finite_orders else 0

    new_sorted = sorted(
        report["new_videos"],
        key=lambda nv: ((nv["meta"] or {}).get("uploadDate") or "9999", nv["id"]))
    for nv in new_sorted:
        vid = nv["id"]
        if vid in videos:
            continue
        meta = nv["meta"]
        if not meta or nv["embed_ok"] is not True:
            held.append(f"video {vid} held: meta_error={nv['meta_error']} "
                        f"embed={nv['embed_ok']} ({nv['embed_detail']})")
            continue
        title = meta["title"]
        title_en = video_en.get(vid, "")
        if not title_en:
            held.append(f"video {vid} English title held (no translation supplied): {title[:60]}")
        entry = {
            "media": _media_name(title, vid, "mkv"),
            "id": vid,
            "subtitles": [None],
            "order": next_order,
            "playlistIds": [],
            "titleEn": title_en,
            "uploadDate": meta["uploadDate"],
            "categories": ["videos"],
            "title": title,
            "duration": meta["duration"],
            "thumbnail": _media_name(title, vid, "webp"),
        }
        next_order += 1
        catalog["videos"].append(entry)
        videos[vid] = entry
        ledger["videos"][vid] = {"added": today, "titleEnHeld": not title_en}
        added_videos.append(vid)

    # Memberships: new videos (from discover) + additions for old videos.
    # Each addition is inserted at its YouTube-relative position (after
    # the nearest YouTube predecessor already in the items), so a
    # numbered series keeps ascending order; existing items never move.
    yt_order = report.get("playlist_items", {})

    def add_membership(vid, pid):
        p = playlists.get(pid)
        v = videos.get(vid)
        if p is None or v is None:
            held.append(f"membership {vid} -> {pid} skipped (unknown playlist or held video)")
            return
        if any(it["id"] == vid for it in p["items"]):
            return
        items = p["items"]
        order = yt_order.get(pid, [])
        placed = {it["id"]: i for i, it in enumerate(items)}
        idx = None
        if vid in order:
            k = order.index(vid)
            for prev in reversed(order[:k]):
                if prev in placed:
                    idx = placed[prev] + 1
                    break
            if idx is None:
                for nxt in order[k + 1:]:
                    if nxt in placed:
                        idx = placed[nxt]
                        break
        if idx is None:
            items.append({"id": vid})
        else:
            items.insert(idx, {"id": vid})
        if pid not in v["playlistIds"]:
            v["playlistIds"].append(pid)
        memberships_added.setdefault(vid, []).append(pid)

    pending = []
    for nv in report["new_videos"]:
        if nv["id"] in added_videos:
            for pid in nv["playlists"]:
                pending.append((nv["id"], pid))
    for vid, pids in report["membership_additions"].items():
        for pid in pids:
            pending.append((vid, pid))
    # Insert in YouTube order per playlist so predecessors land first.
    pending.sort(key=lambda vp: (vp[1], yt_order.get(vp[1], []).index(vp[0])
                                 if vp[0] in yt_order.get(vp[1], []) else 1 << 30))
    for vid, pid in pending:
        add_membership(vid, pid)

    for p in catalog["playlists"]:
        p["count"] = len(p["items"])

    # Reconcile admin overrides: an itemsAdd entry the sync just put
    # into the base items is fulfilled; leaving it staged would
    # double-add it (build.py refuses restated itemsAdd). Prune only
    # the fulfilled ids; the rest of the override stands.
    overrides_path = V5P / "src" / "admin-overrides.json"
    overrides = json.loads(overrides_path.read_text(encoding="utf-8"))
    pruned = {}
    for pid, o in (overrides.get("series") or {}).items():
        added = o.get("itemsAdd") or []
        if not added or pid not in playlists:
            continue
        base_items = {it["id"] for it in playlists[pid]["items"]}
        keep = [i for i in added if i not in base_items]
        gone = [i for i in added if i in base_items]
        if gone:
            o["itemsAdd"] = keep
            pruned[pid] = gone
    if pruned:
        overrides_path.write_text(
            json.dumps(overrides, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8")

    for vid, pids in memberships_added.items():
        cur = ledger["memberships"].setdefault(vid, [])
        for pid in pids:
            if pid not in cur:
                cur.append(pid)

    save_catalog(catalog)
    LEDGER_JSON.write_text(json.dumps(ledger, ensure_ascii=False, indent=1), encoding="utf-8")
    CONTENT_JSON.write_text(json.dumps(content, ensure_ascii=False, indent=1), encoding="utf-8")

    counts = json.loads(COUNTS_JSON.read_text(encoding="utf-8"))
    counts["reconciled_video_ids"]["value"] = len(catalog["videos"])
    counts["reconciled_playlists"]["value"] = len(catalog["playlists"])
    counts["reconciled_entries"]["value"] = sum(len(p["items"]) for p in catalog["playlists"])
    COUNTS_JSON.write_text(json.dumps(counts, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    summary = {
        "date": today,
        "added_videos": added_videos,
        "added_playlists": added_playlists,
        "memberships_added": memberships_added,
        "overrides_pruned": pruned,
        "held": held,
        "vanished": report["vanished"],
        "totals": {
            "videos": len(catalog["videos"]),
            "playlists": len(catalog["playlists"]),
            "memberships": sum(len(p["items"]) for p in catalog["playlists"]),
        },
    }
    pathlib.Path(args.summary_out).write_text(
        json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"added_videos={len(added_videos)} added_playlists={len(added_playlists)} "
          f"memberships={sum(len(v) for v in memberships_added.values())} held={len(held)}")
    for h in held:
        print("  HELD:", h)
    print(f"totals: {summary['totals']}")
    return 0


def _title_of(report, vid):
    for nv in report["new_videos"]:
        if nv["id"] == vid and nv["meta"]:
            return nv["meta"]["title"]
    return ""


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("discover")
    d.add_argument("--out", required=True)
    d.add_argument("--membership", choices=["rss", "flat"], default="rss")
    d.add_argument("--cache-dir", default=str(V5P / "work" / "yt-sync-cache"))
    a = sub.add_parser("apply")
    a.add_argument("--report", required=True)
    a.add_argument("--translations", required=True)
    a.add_argument("--summary-out", required=True)
    args = ap.parse_args()
    if args.cmd == "discover":
        return discover(args)
    return apply(args)


if __name__ == "__main__":
    sys.exit(main())
