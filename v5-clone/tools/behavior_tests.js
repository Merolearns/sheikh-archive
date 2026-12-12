// v4 behaviour checks (v3's 14 kept, the recitation check inverted, v4 checks added) in headless Chromium against the real server (requests relayed, see shots.js).
// Usage: node tools/behavior_tests.js http://127.0.0.1:8765
const {
  chromium,
} = require("/home/hatch/workspace/linkedin-posts/node_modules/playwright-core");
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const RELAY = process.argv[2];
const ids = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "testroot", "test-ids.json")),
);
// Expected counts come from the catalog itself: the YouTube sync grows
// it, and the checks below assert the UI agrees with the catalog
// (cards, Sheikh-tab totals, held English titles), not a frozen number.
const CAT = (() => {
  const t = fs.readFileSync(
    path.join(__dirname, "..", "audit", "catalog-reconciled.js"),
    "utf8",
  );
  const d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  const vids = Object.fromEntries(d.videos.map((v) => [v.id, v]));
  const prog = d.playlists.find((p) => /Programme to Memorise/.test(p.titleEn));
  // Replicate the site's series order (seriesNum/seriesCmp in app.js):
  // numbered lessons ascend, an unnumbered introduction opens, stable.
  const sNum = (v) => {
    const s = (v.titleEn || v.title || "")
      .trim()
      .replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c));
    let m = s.match(/^\s*(\d+)(?:\s*[-–—/.]\s*(\d+))?/);
    if (m) return [Number(m[1]), m[2] ? Number(m[2]) : 0];
    m = s.match(/^(?:Lesson|الدرس)\s+(\d+)(?:\s*[-–—/.]\s*(\d+))?/i);
    if (m) return [Number(m[1]), m[2] ? Number(m[2]) : 0];
    if (/^(مقدمة|Introduction)\b/i.test(s)) return [0, 0];
    m = s.match(/(\d+)\s*[-–—]\s*(?:Chapter|Lesson|Part)/);
    if (m) return [Number(m[1]), 0];
    m = s.match(/(?:Chapter|Book)\s+(\d+)/);
    if (m) return [Number(m[1]), 0];
    return null;
  };
  const ordered = prog.items
    .map((it) => vids[it.id])
    .sort((a, b) => {
      const na = sNum(a),
        nb = sNum(b);
      if (na && nb) return na[0] - nb[0] || na[1] - nb[1];
      if (na) return -1;
      if (nb) return 1;
      return 0;
    });
  const progNums = ordered.map((v) => {
    const s = v.title
      .trim()
      .replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c));
    const m = s.match(/^(\d+)/);
    return m ? +m[1] : null;
  });
  return {
    videos: d.videos.length,
    playlists: d.playlists.length,
    // Library-wide hours the About stats must show: catalog durations
    // summed over unique videos, rounded to whole hours (STATS.hours).
    hours: Math.round(
      d.videos.reduce((a, v) => a + (v.duration || 0), 0) / 3600,
    ),
    heldTitles: d.playlists.filter((p) => !p.titleEn).map((p) => p.title),
    progNums,
  };
})();
const POL =
  "/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt";
const args = fs.existsSync(POL)
  ? [
      `--hatch-webgl-allowed-domains-file=${POL}`,
      `--hatch-webgl-allowed-domains-sha256=${crypto.createHash("sha256").update(fs.readFileSync(POL)).digest("hex")}`,
    ]
  : [];
let fails = 0;
const check = (name, ok, detail) => {
  fails += !ok;
  console.log((ok ? "PASS " : "FAIL ") + name + " :: " + detail);
};

// VM load starves the window load event (catalog + assets) for minutes;
// navigation waits for DOMContentLoaded instead. Assertions unchanged:
// every check after a goto already waits for its own conditions.
const wrapGoto = (p) => {
  const g = p.goto.bind(p);
  p.goto = (url, o) => g(url, { waitUntil: "domcontentloaded", ...(o || {}) });
  const r = p.reload.bind(p);
  p.reload = (o) => r({ waitUntil: "domcontentloaded", ...(o || {}) });
  p.setDefaultNavigationTimeout(240000);
  p.setDefaultTimeout(240000);
  return p;
};

async function page(browser, opts) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...(opts || {}),
  });
  const pg = wrapGoto(await ctx.newPage());
  ctx.on("page", wrapGoto);
  // VM load can starve the 30s defaults; assertions are unchanged.
  pg.setDefaultNavigationTimeout(240000);
  pg.setDefaultTimeout(240000);
  // The opening probes Supabase provider settings on every visit.
  // Answer it here (Google off) so no test reaches the real project;
  // the Google checks register their own page route over this one.
  await ctx.route(/supabase\.co\/auth\/v1\/settings/, async (route) => {
    const r = route.request();
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
    };
    if (r.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: cors });
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify({ external: { google: false } }),
    });
  });
  // on the context, so a second tab in the same browser is served too
  await ctx.route("http://archive.test/**", async (route) => {
    const r = route.request(),
      u = new URL(r.url());
    const res = await fetch(RELAY + u.pathname + u.search, {
      method: r.method(),
      headers: r.headers().range ? { range: r.headers().range } : {},
    });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: r.method() === "HEAD" ? "" : Buffer.from(await res.arrayBuffer()),
    });
  });
  return pg;
}
const rects = (pg) =>
  pg.evaluate(() =>
    [".brand", "#langSeg", "#nav", "#themeBtn"].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [s, Math.round(r.x), Math.round(r.y)];
    }),
  );
const G = "http://archive.test";

(async () => {
  const browser = await chromium.launch({
    executablePath: "/opt/meta-chromium/chrome",
    timeout: 240000,
    args: ["--autoplay-policy=no-user-gesture-required", ...args],
  });
  let pg;

  // 1. language switch keeps the RTL chrome fixed
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/start");
  await pg.evaluate(() => document.fonts.ready);
  await pg.evaluate(() => scrollTo(0, 900));
  const a = await rects(pg);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  await pg.waitForTimeout(600);
  const b = await rects(pg);
  const s1 = await pg.evaluate(() => ({
    dir: document.documentElement.dir,
    y: scrollY,
    nav: document.querySelectorAll("#nav a").length,
    navText: [...document.querySelectorAll("#nav a")]
      .map((x) => x.textContent)
      .join("|"),
  }));
  check(
    "chrome does not move on AR->EN",
    JSON.stringify(a) === JSON.stringify(b),
    JSON.stringify(a) + " vs " + JSON.stringify(b),
  );
  check(
    "html stays dir=rtl, scroll kept",
    s1.dir === "rtl" && Math.abs(s1.y - 900) < 5,
    JSON.stringify(s1),
  );
  check("nav has exactly 5 items", s1.nav === 5, s1.navText);
  await pg.context().close();

  // 2. opening: verse + one main option (Continue as a guest) with a
  // small Create account link beside it (Dec 3 2026 opening order);
  // the sign-in panel stays hidden until the link is chosen. Enter
  // mid-sequence jumps to the end and enters
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(900);
  const op = await pg.evaluate(() => ({
    controls: [
      ...document.querySelectorAll(
        "#splash button, #splash input, #splash select, #splash a, #splash [role=switch]",
      ),
    ].filter((el) => el.offsetParent !== null).length,
    formHidden: document.querySelector("#lgForm").hidden,
    verse: document.querySelector("#spVerse").textContent,
    birds: document.querySelectorAll("#sky .bird").length,
    running: document.getAnimations().filter((x) => x.playState === "running")
      .length,
  }));
  check(
    "opening has exactly four controls (English + Arabic, then guest main + create account link), panel hidden",
    op.controls === 4 && op.formHidden,
    JSON.stringify(op),
  );
  check(
    "opening is mid-sequence at 900ms (animations running)",
    op.running > 0,
    "running=" + op.running,
  );
  // Under heavy VM load the WAAPI entrance can starve Playwright's
  // actionability checks at the fixed 900ms mark; wait until the guest
  // button is truly actionable (laid out, faded in) before clicking.
  // The mid-sequence assertions above already ran at 900ms.
  await pg.waitForFunction(
    () => {
      const b = document.querySelector("#enterBtn");
      if (!b || b.hidden || b.offsetParent === null) return false;
      const cs = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      return cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.5 && r.width > 0 && r.height > 0;
    },
    null,
    { timeout: 60000 },
  );
  await pg.click("#enterBtn", { timeout: 60000 });
  await pg.waitForTimeout(900);
  const after = await pg.evaluate(() => ({
    hidden: document.querySelector("#splash").hidden,
    entered: JSON.parse(sessionStorage.getItem("archive-v5-entered")),
  }));
  check(
    "Enter mid-sequence enters the library and sets the entered flag in sessionStorage",
    after.hidden && after.entered && after.entered.mode === "guest" && !!after.entered.at,
    JSON.stringify(after),
  );
  // A same-session reload after entering goes straight to the library
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(900);
  const again = await pg.evaluate(() => ({
    splashHidden: document.querySelector("#splash").hidden,
    main: getComputedStyle(document.querySelector("#main")).visibility,
    home: document.querySelector("#v-home").classList.contains("on"),
    entered: !!sessionStorage.getItem("archive-v5-entered"),
  }));
  check(
    "[r3] guest entered, same-session reload: no opening, the library shows, entered flag kept",
    again.splashHidden && again.main === "visible" && again.home && again.entered,
    JSON.stringify(again),
  );
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(600);
  const forced = await pg.evaluate(() => !document.querySelector("#splash").hidden);
  check("[r3] ?splash=1 still forces the opening after entering", forced, "splash visible=" + forced);
  // 2b. P0 first paint (payload diet): the stage is visible and the CSS
  // entrance is running before the catalog arrives, an early guest tap is
  // queued and replayed, and calm shows the final frame at once.
  pg = await page(browser);
  // The hosted page lives under /Preview/ in the testroot, so its
  // relative catalog path resolves to /Preview/Preview/catalog.js;
  // fulfil that from the real catalog with a delay, the same bytes the
  // deployed bundle serves as assets/catalog.js.
  await pg.route("**/Preview/Preview/catalog.js*", async (r) => {
    await new Promise((res) => setTimeout(res, 3000));
    const res = await fetch(RELAY + "/Preview/catalog.js");
    await r.fulfill({
      status: res.status,
      headers: { "content-type": "text/javascript; charset=utf-8" },
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  // Hosted flavor: DATA arrives via the deferred catalog, so the stage
  // must already be visible while DATA is still undefined.
  await pg.goto(G + "/Preview/archive-hosted.html?splash=1", {
    waitUntil: "domcontentloaded",
    timeout: 180000,
  });
  await pg.waitForTimeout(600);
  const earlyP0 = await pg.evaluate(() => {
    const sp = document.querySelector("#splash");
    const stage = sp.querySelector(".sp-stage");
    return {
      ready: sp.classList.contains("ready"),
      stageVis: getComputedStyle(stage).visibility,
      queued: typeof window.__spQueue,
      data: typeof DATA,
    };
  });
  check(
    "[p0] splash stage visible at first paint, catalog still blocked",
    earlyP0.ready && earlyP0.stageVis === "visible" && earlyP0.data === "undefined",
    JSON.stringify(earlyP0),
  );
  await pg.click("#enterBtn");
  // Catalog executes at ready+3400ms plus the 3s route delay, then the
  // app boots and replays the queued tap; poll instead of a fixed wait
  // so a loaded VM cannot starve the check.
  const enteredAfterQueue = await pg
    .waitForFunction(
      () => {
        const sp = document.querySelector("#splash");
        return sp.hidden || sp.classList.contains("gone");
      },
      null,
      { timeout: 120000 },
    )
    .then(() => true)
    .catch(() => false);
  check(
    "[p0] early guest tap queued, entry completes after catalog loads",
    enteredAfterQueue,
    "entered=" + enteredAfterQueue,
  );
  await pg.context().close();
  pg = await page(browser);
  await pg.goto(G + "/?splash=1&calm=1");
  await pg.waitForTimeout(900);
  const calmState = await pg.evaluate(() => {
    const sp = document.querySelector("#splash");
    const op = (s) => getComputedStyle(sp.querySelector(s)).opacity;
    return {
      calmEarly: sp.classList.contains("calm-early"),
      verse: op("#spVerse"),
      name: op("#spName"),
      guest: document.activeElement && document.activeElement.id,
    };
  });
  check(
    "[p0] calm opening is the final frame at once, guest focused",
    calmState.calmEarly && calmState.verse === "1" && calmState.name === "1" && calmState.guest === "enterBtn",
    JSON.stringify(calmState),
  );
  await pg.context().close();

  await pg.context().close();

  // 3. reduced motion: one static, fully composed frame
  pg = await page(browser, { reducedMotion: "reduce" });
  await pg.goto(G + "/?splash=1");
  // Boot render under load can land after a fixed sleep, catching its
  // collapsed (.01ms) animations mid-frame; wait for the steady state
  // the assertion requires. Assertion unchanged.
  await pg
    .waitForFunction(
      () =>
        document.getAnimations().filter((x) => x.playState === "running")
          .length === 0,
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
  const rm = await pg.evaluate(() => ({
    running: document.getAnimations().filter((x) => x.playState === "running")
      .length,
    verseOpacity: getComputedStyle(document.querySelector("#spVerse")).opacity,
    btnOpacity: getComputedStyle(document.querySelector("#enterBtn")).opacity,
  }));
  check(
    "reduced motion: nothing running, verse and button visible",
    rm.running === 0 && rm.verseOpacity === "1" && rm.btnOpacity === "1",
    JSON.stringify(rm),
  );
  await pg.context().close();

  // 4. theme swatches switch live and persist
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.click("#themeBtn");
  await pg.waitForTimeout(300);
  const bg0 = await pg.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );
  await pg.click('#swGrid .sw[data-th="parchment"]');
  await pg.waitForTimeout(900);
  const th = await pg.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    bg: getComputedStyle(document.body).backgroundColor,
    stored: localStorage.getItem("archive-v2-theme"),
    popOpen: !document.querySelector("#themePop").hidden,
    swatches: document.querySelectorAll("#swGrid .sw").length,
  }));
  check(
    "swatch switches theme live without reload",
    th.theme === "parchment" &&
      th.bg !== bg0 &&
      th.stored === '"parchment"' &&
      th.swatches === 6,
    bg0 + " -> " + JSON.stringify(th),
  );
  await pg.context().close();

  // 5. transcript: tap a line jumps the video; the current line highlights
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/lesson/" + ids.with_subs);
  await pg.waitForSelector(".tx-line[data-cue='1']", { timeout: 8000 });
  await pg.evaluate(() => document.querySelector("#vid").pause());
  await pg.click(".tx-line[data-cue='1']");
  await pg.waitForTimeout(1200);
  const tx = await pg.evaluate(() => ({
    t: document.querySelector("#vid").currentTime,
    now: [...document.querySelectorAll(".tx-line.now")].map(
      (x) => x.dataset.cue,
    ),
  }));
  check(
    "tapping transcript line 2 jumps the video to 0:05 and highlights it",
    tx.t >= 5 && tx.t < 8 && tx.now.join() === "1",
    JSON.stringify(tx),
  );
  await pg.context().close();

  // 6. 404: human message, raw path only behind a Details disclosure
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/lesson/" + ids.missing);
  await pg.waitForTimeout(3000);
  const e = await pg.evaluate(() => {
    const d = document.querySelector("#v-lesson details");
    return {
      text: document.querySelector("#v-lesson").innerText.slice(0, 2000),
      hasDetails: !!d,
      open: d && d.open,
      codeInDetails: !!(d && d.querySelector("code")),
      codeOutside: [...document.querySelectorAll("#v-lesson code")].filter(
        (c) => !c.closest("details"),
      ).length,
    };
  });
  check(
    "404 shows the human message with a closed Details disclosure",
    /غير موجود على هذا الجهاز/.test(e.text) &&
      e.hasDetails &&
      !e.open &&
      e.codeInDetails &&
      e.codeOutside === 0,
    JSON.stringify({ ...e, text: e.text.slice(0, 80) }),
  );
  await pg.context().close();

  // 7. recitation: present, controls offered, silent until asked
  pg = await page(browser);
  await pg.goto(G + "/?splash=0");
  await pg.waitForTimeout(900);
  const rec = await pg.evaluate(() => ({
    ctlHidden: document.querySelector("#recCtl").hidden,
    status: document.querySelector("#recStatus").textContent,
    paused: document.querySelector("#recAudio").paused,
    src: document.querySelector("#recAudio").getAttribute("src"),
  }));
  check(
    "recitation: controls shown, ready status names Minshawi, silent by default",
    !rec.ctlHidden &&
      rec.status === "جاهزة: سورة طه، الآية ١١٤، محمد صديق المنشاوي." &&
      rec.paused &&
      !rec.src,
    JSON.stringify(rec),
  );
  await pg.context().close();

  // 8. owner's v2 favorites and progress carry over (same keys)
  pg = await page(browser);
  await pg.addInitScript((id) => {
    if (!localStorage.getItem("seeded")) {
      localStorage.setItem(
        "archive-favorites-v4",
        JSON.stringify({ [id]: Date.now() }),
      );
      localStorage.setItem(
        "archive-progress-v4",
        JSON.stringify({ [id]: 120 }),
      );
      localStorage.setItem("seeded", "1");
    }
  }, ids.with_subs);
  await pg.goto(G + "/?splash=0#/saved");
  await pg.waitForTimeout(900);
  const sv = await pg.evaluate(
    (id) => document.querySelector("#v-saved").innerHTML.includes(id),
    ids.with_subs,
  );
  check("v2 favorite (archive-favorites-v4) shows on Saved", sv, "found=" + sv);
  await pg.context().close();

  // 9. sort is one disclosure button (default series order) and remembers the choice across reloads
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/playlist/PLXKSrZvHoN9cmAY-O5kHl5JBsujbnpfIU");
  await pg.waitForTimeout(800);
  const s0 = await pg.evaluate(() => ({
    n: document.querySelectorAll("#v-playlist .sortd").length,
    selects: document.querySelectorAll("#v-playlist select").length,
    checked: document.querySelector("#v-playlist .sortd [aria-checked=true]")
      .dataset.sort,
  }));
  await pg.click("#v-playlist .sortd > button");
  const opts = await pg.$$eval("#v-playlist .sortd [data-sort]", (bs) =>
    bs.map((x) => x.dataset.sort),
  );
  const pick = opts.find((o) => o !== s0.checked);
  await pg.click(`#v-playlist .sortd [data-sort="${pick}"]`);
  await pg.waitForTimeout(500);
  await pg.reload();
  await pg.waitForTimeout(900);
  const s2 = await pg.evaluate(
    () =>
      document.querySelector("#v-playlist .sortd [aria-checked=true]").dataset
        .sort,
  );
  check(
    "one Sort disclosure, default first, choice remembered after reload",
    s0.n === 1 && s0.selects === 0 && s2 === pick,
    JSON.stringify({ ...s0, opts, pick, afterReload: s2 }),
  );
  await pg.context().close();

  // 10. offline: the browser is offline and every non-archive request is refused; the page still works
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    offline: true,
  });
  pg = wrapGoto(await ctx.newPage());
  ctx.on("page", wrapGoto);
  pg.setDefaultNavigationTimeout(240000);
  pg.setDefaultTimeout(240000);
  const ext = [];
  await pg.route("**/*", async (route) => {
    const r = route.request(),
      u = new URL(r.url());
    if (u.origin !== G) {
      ext.push(r.url());
      return route.abort();
    }
    const res = await fetch(RELAY + u.pathname + u.search, {
      method: r.method(),
    });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: r.method() === "HEAD" ? "" : Buffer.from(await res.arrayBuffer()),
    });
  });
  const errs = [];
  pg.on("pageerror", (x) => errs.push(x.message));
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1500);
  const off = await pg.evaluate(() => ({
    online: navigator.onLine,
    cards: document.querySelectorAll("#v-home article, #v-home .pcard").length,
    font:
      document.fonts.check("16px 'Noto Sans Arabic'") &&
      [...document.fonts].filter((f) => f.status === "loaded").length,
  }));
  check(
    "offline: page renders, fonts load locally, zero external requests",
    !off.online &&
      off.cards > 10 &&
      off.font > 0 &&
      ext.length === 0 &&
      errs.length === 0,
    JSON.stringify({ ...off, ext: ext.length, errs }),
  );
  await ctx.close();

  const audio = (pg) =>
    pg.evaluate(() => {
      const a = document.querySelector("#recAudio");
      return {
        paused: a.paused,
        t: +a.currentTime.toFixed(2),
        src: a.getAttribute("src"),
        dur: +(a.duration || 0).toFixed(1),
      };
    });

  // 11. Enter on the opening plays the verse; a lesson video starting stops it (never overlap)
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(2500);
  const r1 = await audio(pg);
  check(
    "Enter plays the recitation (first visit: Minshawi)",
    !r1.paused &&
      r1.t > 0.5 &&
      r1.src === "Preview/assets/recitation-minshawi.mp3" &&
      r1.dur > 18 &&
      r1.dur < 20,
    JSON.stringify(r1),
  );
  await pg.evaluate(
    (id) => (location.hash = "#/lesson/" + id),
    ids.playable[1],
  );
  await pg.waitForSelector("#vid");
  await pg.waitForTimeout(600);
  await pg.evaluate(() => document.querySelector("#vid").play());
  await pg.waitForTimeout(1200);
  const r2 = await audio(pg);
  const v2 = await pg.evaluate(() => ({
    paused: document.querySelector("#vid").paused,
    t: document.querySelector("#vid").currentTime,
  }));
  check(
    "lesson video starting stops the recitation",
    r2.paused && r2.t === 0 && !v2.paused && v2.t > 0,
    JSON.stringify({ rec: r2, vid: v2 }),
  );
  await pg.click("#recPlay");
  await pg.waitForTimeout(900);
  const r3 = await audio(pg);
  const v3 = await pg.evaluate(() => document.querySelector("#vid").paused);
  check(
    "pressing play on the recitation pauses the lesson video",
    !r3.paused && v3,
    JSON.stringify({ rec: r3, vidPaused: v3 }),
  );
  await pg.click("#recPlay");
  await pg.waitForTimeout(300);
  const r4 = await audio(pg);
  await pg.click("#recMute");
  const muted = await pg.evaluate(
    () => document.querySelector("#recAudio").muted,
  );
  check(
    "recitation pause and mute controls work",
    r4.paused && muted,
    JSON.stringify({ ...r4, muted }),
  );
  await pg.context().close();

  // 12. skipping the opening (Escape) never starts the voice
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(800);
  await pg.keyboard.press("Escape");
  await pg.waitForTimeout(1500);
  const r5 = await audio(pg);
  const gone = await pg.evaluate(
    () => document.querySelector("#splash").hidden,
  );
  check(
    "skip (Escape) enters silently",
    r5.paused && !r5.src && gone,
    JSON.stringify({ ...r5, gone }),
  );
  await pg.context().close();

  // 13. Scholars section gone; Bayoun's Aqeeda series still reachable by library, search and URL
  const IMAD = "PLXKSrZvHoN9dOyWCCK6Qm8AS4blW3Ylwm";
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  const home = await pg.evaluate(
    (id) => ({
      sch: document.querySelectorAll("#v-home .sch, #v-home .mono").length,
      heading: /العلماء/.test(
        [...document.querySelectorAll("#v-home h2")]
          .map((h) => h.textContent)
          .join("|"),
      ),
      imadLink: !!document.querySelector(`#v-home a[href*="${id}"]`),
      imadName: /عماد/.test(document.querySelector("#v-home").innerText),
    }),
    IMAD,
  );
  check(
    "home has no Scholars section and no Bayoun rail card",
    !home.sch && !home.heading && !home.imadLink && !home.imadName,
    JSON.stringify(home),
  );
  await pg.goto(G + "/?splash=0#/library?pillar=beliefs");
  await pg.waitForTimeout(900);
  const lib = await pg.evaluate(
    (id) => !!document.querySelector(`#v-library [data-k="${id}"]`),
    IMAD,
  );
  const reach = { libraryPillar: lib };
  for (const q of ["عماد", "Bayoun", "عقيدة"]) {
    await pg.goto(G + "/?splash=0#/library?q=" + encodeURIComponent(q));
    await pg.waitForTimeout(900);
    reach[q] = await pg.evaluate(
      (id) => !!document.querySelector(`#v-library [data-k="${id}"]`),
      IMAD,
    );
  }
  await pg.goto(G + "/?splash=0#/playlist/" + IMAD);
  await pg.waitForTimeout(900);
  reach.url = await pg.evaluate(() => ({
    h1: document.querySelector("#v-playlist h1").textContent,
    by: document.querySelector("#v-playlist .ph .eyebrow").textContent,
    eps: document.querySelectorAll("#plGrid .lcard").length,
  }));
  check(
    "Bayoun series reachable: Beliefs pillar, search (3 terms), direct URL with byline",
    Object.values(reach).every(Boolean) &&
      /عماد/.test(reach.url.by) &&
      reach.url.eps > 0,
    JSON.stringify(reach),
  );
  await pg.context().close();

  // 14. Arabic plurals and numerals: no wrong count forms on any main screen; durations Arabic-Indic
  pg = await page(browser);
  const bad = [];
  const BAD =
    /(?:^|[^٠-٩])(?:[٢-٩]|١٠)\s(?:درسًا|سلسلة|نتيجة|دقيقة|ملفًا|ساعة)(?![؀-ۿ])|(?:^|[^٠-٩])٢\s(?:دروس|درس|سلاسل|نتائج|دقائق)/;
  for (const r of [
    "#/home",
    "#/library",
    "#/library?scope=all",
    "#/start",
    "#/about",
    "#/about/sheikh",
    "#/library?q=" + encodeURIComponent("عماد"),
  ]) {
    await pg.goto(G + "/?splash=0" + r);
    await pg.waitForTimeout(1100);
    const txt = await pg.evaluate(
      () => document.querySelector(".view.on").innerText,
    );
    txt
      .split("\n")
      .forEach(
        (l) => BAD.test(l) && bad.push(r + " :: " + l.trim().slice(0, 60)),
      );
  }
  await pg.goto(G + "/?splash=0#/library?scope=all");
  await pg.waitForTimeout(1000);
  const chips = await pg.$$eval("#v-library .lcard .chip", (c) =>
    c.slice(0, 40).map((x) => x.textContent),
  );
  const latin = chips.filter((c) => /[0-9]/.test(c));
  const forms = await pg.evaluate(() => {
    const out = {};
    for (const p of DATA.playlists) {
      const n = p.items.length;
      const k = n === 2 ? "two" : n >= 3 && n <= 10 ? "few" : null;
      if (k && !out[k]) out[k] = p.id;
    }
    return out;
  });
  const seen = {};
  for (const [k, id] of Object.entries(forms)) {
    await pg.goto(G + "/?splash=0&f=" + k + "#/playlist/" + id);
    await pg.waitForFunction(
      () =>
        [...document.querySelectorAll("#v-playlist .ph .facts .pill")].some(
          (x) => /درو?س/.test(x.textContent),
        ),
      null,
      { timeout: 8000 },
    );
    seen[k] = await pg.evaluate(() =>
      [...document.querySelectorAll("#v-playlist .ph .facts .pill")]
        .map((x) => x.textContent)
        .find((x) => /درو?س/.test(x)),
    );
  }
  check(
    "no wrong Arabic plural forms on 7 screens",
    bad.length === 0,
    bad.length ? bad.slice(0, 5).join(" | ") : "0 bad lines",
  );
  check(
    "dual and 3-10 forms render (درسان / ٣-١٠ دروس)",
    (!forms.two || seen.two === "درسان") &&
      (!forms.few || /^[٣-٩١٠]+ دروس$/.test(seen.few)),
    JSON.stringify(seen),
  );
  check(
    "Arabic durations use Arabic-Indic digits",
    chips.length > 10 && latin.length === 0,
    `${chips.length} chips, latin: ${latin.slice(0, 3)}`,
  );
  await pg.context().close();

  // 15. search with matching lessons but no series: no contradiction, lessons are the primary action
  pg = await page(browser);
  const probe = await (async () => {
    await pg.goto(G + "/?splash=0#/library");
    await pg.waitForTimeout(800);
    // a word from a lesson title that is in no series title
    return pg.evaluate(() => {
      // Canon-aware probe (camel_tools search): the word must match its
      // own lesson under token-AND matching and match no series, using
      // the same canonicalization the search uses.
      const canon = (x) =>
        String(x || "")
          .normalize("NFKC")
          .toLowerCase()
          .replace(
            /[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u08D3-\u08E1\u0640\u0674\uFE0F\u08E2]/g,
            "",
          )
          .replace(/[إأآٱ]/g, "ا")
          .replace(/ى/g, "ي")
          .replace(/ة/g, "ه")
          .replace(/ؤ/g, "و")
          .replace(/ئ/g, "ي")
          .replace(/ی/g, "ي")
          .replace(/ک/g, "ك")
          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
          .replace(/['’‘ʼ`]/g, "")
          .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
          .replace(/\s+/g, " ")
          .trim();
      const hd = (t) => t.replace(/ء/g, "").replace(/يي+/g, "ي");
      const seriesToks = DATA.playlists.map((p) =>
        canon(p.title + " " + (p.titleEn || "")).split(" "),
      );
      const seriesHit = (ct) =>
        seriesToks.some((toks) =>
          toks.some((tok) => tok.includes(ct) || tok.includes(hd(ct))),
        );
      for (const v of DATA.videos)
        for (const w of v.title.split(/\s+/)) {
          if (w.length <= 5 || /[#\[\]()]/.test(w)) continue;
          const ct = canon(w);
          if (!ct || ct.includes(" ") || ct.length <= 3) continue;
          if (!seriesHit(ct)) return w;
        }
    });
  })();
  await pg.goto(G + "/?splash=0#/library?q=" + encodeURIComponent(probe));
  await pg.waitForTimeout(1000);
  const nr = await pg.evaluate(() => {
    const e = document.querySelector("#v-library .empty");
    return {
      h1: document.querySelector("#v-library h1").textContent,
      empty: e && e.innerText,
      primary:
        e &&
        e.querySelector(".btn.primary") &&
        e.querySelector(".btn.primary").getAttribute("href"),
      btns: e ? e.querySelectorAll(".btn").length : 0,
      zeroCount: !!document.querySelector("#v-library .lib-h .cnt"),
      scopeLine: !!document.querySelector("#libRes .scope"),
      framed: e && e.classList.contains("framed"),
    };
  });
  check(
    "no series but N lessons: one honest message, Show lessons primary, Browse second",
    nr.empty &&
      /لا توجد سلاسل مطابقة/.test(nr.empty) &&
      !/لا توجد نتائج/.test(nr.empty) &&
      /scope=all/.test(nr.primary) &&
      nr.btns === 2 &&
      !nr.scopeLine &&
      !nr.zeroCount &&
      nr.h1 === "نتائج البحث" &&
      nr.framed,
    JSON.stringify({ probe, ...nr }),
  );
  await pg.goto(
    G + "/?splash=0#/library?q=" + encodeURIComponent("zzqqxxnotaword"),
  );
  await pg.waitForTimeout(1000);
  const nr2 = await pg.evaluate(() => {
    const e = document.querySelector("#v-library .empty");
    return {
      text: e && e.innerText,
      links: e ? [...e.querySelectorAll(".btn")].map((b) => b.textContent) : [],
    };
  });
  check(
    "true no-results: clear search plus quiet Browse the library",
    nr2.text &&
      /لا توجد نتائج مطابقة/.test(nr2.text) &&
      nr2.links.length === 2 &&
      nr2.links.includes("تصفح المكتبة"),
    JSON.stringify(nr2),
  );
  await pg.context().close();

  // 15b. Arabic search forms (camel_tools): queries typed the way people
  // type find titles written the channel's way, in the library, inside a
  // series, and on the books page; the runtime fallback finds them too
  // when the forms asset is blocked.
  pg = await page(browser);
  const searchFinds = async (hash, target, viewSel) => {
    await pg.goto(G + "/?splash=0" + hash);
    await pg.waitForTimeout(900);
    const has = () =>
      pg.evaluate(
        ([t, sel]) =>
          !!document.querySelector(sel + ' [data-k="' + t + '"]'),
        [target, viewSel],
      );
    for (let i = 0; i < 12 && !(await has()); i++) {
      const more = await pg.$(viewSel + " .more-row .btn");
      if (!more) break;
      await more.click();
      await pg.waitForTimeout(300);
    }
    return has();
  };
  const libQ = (q) => "#/library?scope=all&q=" + encodeURIComponent(q);
  check(
    "search: hamza-less قراه finds the قراءة lesson",
    await searchFinds(libQ("قراه"), "PdZxP4bf1fw", "#v-library"),
    "PdZxP4bf1fw",
  );
  check(
    "search: diacritic-less reordered الحاجة تعرض finds the vocalized lesson",
    await searchFinds(libQ("الحاجة تعرض"), "EXurU_9Fj54", "#v-library"),
    "EXurU_9Fj54",
  );
  check(
    "search: teh-marbuta as heh سوره الناس تجويد finds the lesson",
    await searchFinds(libQ("سوره الناس تجويد"), "PdZxP4bf1fw", "#v-library"),
    "PdZxP4bf1fw",
  );
  check(
    "search: alef-maksura as yeh النور الي الظلمات finds the lesson",
    await searchFinds(libQ("النور الي الظلمات"), "L9Knyb9Xd2M", "#v-library"),
    "L9Knyb9Xd2M",
  );
  check(
    "search: ASCII digits 35 الحليم finds the ٣٥ lesson",
    await searchFinds(libQ("35 الحليم"), "TkrEIxMUjDI", "#v-library"),
    "TkrEIxMUjDI",
  );
  check(
    "search: spelled-out ﷺ finds the ligature lesson",
    await searchFinds(
      libQ("هجرة الرسول صلى الله عليه وسلم"),
      "9CxsXS6_ltw",
      "#v-library",
    ),
    "9CxsXS6_ltw",
  );
  await pg.goto(G + "/?splash=0" + libQ("quran"));
  await pg.waitForTimeout(900);
  const quranHits = await pg.evaluate(
    () => document.querySelectorAll("#v-library [data-k]").length,
  );
  check(
    "search: English quran without apostrophe finds the Qur'an lessons",
    quranHits >= 90,
    "cards=" + quranHits,
  );
  check(
    "search: in-series Eastern digits ۳۵ الحليم finds the lesson",
    await searchFinds(
      "#/playlist/PLXKSrZvHoN9dcyYB5Lj6Hqs3EmxTeVQco?in=1&q=" +
        encodeURIComponent("۳۵ الحليم"),
      "TkrEIxMUjDI",
      "#v-playlist",
    ),
    "TkrEIxMUjDI",
  );
  check(
    "search: book query الفرقه بين الزوجين finds the book",
    await searchFinds(
      "#/books?q=" + encodeURIComponent("الفرقه بين الزوجين"),
      "b01",
      "#v-books",
    ),
    "b01",
  );
  await pg.route("**/search-forms.js*", (r) => r.abort());
  check(
    "search: forms asset blocked, runtime fallback still finds قراه",
    await searchFinds(libQ("قراه"), "PdZxP4bf1fw", "#v-library"),
    "PdZxP4bf1fw",
  );
  await pg.context().close();

  // 16. error screens: the dead native player is gone, the designed empty state takes its place
  for (const [kind, id] of [
    ["404", ids.missing],
    ["format", ids.corrupt],
  ]) {
    pg = await page(browser);
    await pg.goto(G + "/?splash=0#/lesson/" + id);
    await pg.waitForTimeout(3500);
    const er = await pg.evaluate(() => ({
      err: document.querySelector("#pframe").classList.contains("err"),
      videoShown:
        getComputedStyle(document.querySelector("#vid")).display !== "none",
      emblem:
        getComputedStyle(document.querySelector("#stageEmpty")).display !==
          "none" && !!document.querySelector("#stageEmpty .se-kh"),
      msg: document.querySelector("#stageMsg").innerText.slice(0, 60),
    }));
    check(
      `${kind}: player hidden, khatam empty state with the notice`,
      er.err && !er.videoShown && er.emblem && er.msg.length > 10,
      JSON.stringify(er),
    );
    await pg.context().close();
  }

  // 17. mark as watched: toggles, persists across reload, and marks the card
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/lesson/" + ids.missing);
  await pg.waitForSelector("[data-done]");
  await pg.click("#lsInfo [data-done]");
  await pg.reload();
  await pg.waitForSelector("[data-done]");
  const mw = await pg.evaluate(
    (id) => ({
      pressed: document
        .querySelector("#lsInfo [data-done]")
        .getAttribute("aria-pressed"),
      label: document.querySelector("#lsInfo [data-done]").textContent,
      stored: JSON.parse(localStorage.getItem("archive-v2-done") || "{}")[id],
    }),
    ids.missing,
  );
  await pg.click("#lsInfo [data-done]");
  const mw2 = await pg.evaluate(
    (id) => ({
      pressed: document
        .querySelector("#lsInfo [data-done]")
        .getAttribute("aria-pressed"),
      stored:
        JSON.parse(localStorage.getItem("archive-v2-done") || "{}")[id] || 0,
    }),
    ids.missing,
  );
  check(
    "mark as watched persists across reload and can be undone",
    mw.pressed === "true" &&
      mw.stored === 1 &&
      mw.label === "شاهدتَه" &&
      mw2.pressed === "false" &&
      !mw2.stored,
    JSON.stringify({ mw, mw2 }),
  );
  await pg.context().close();

  // 18. motion: entrances, drawn lines and the golden thread run; Calm shows final frames with nothing running
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(250);
  await pg.evaluate(() => scrollTo(0, 700));
  // Wait for the divider to actually start drawing (render + observer
  // lag under load outruns a fixed sleep); the assertion below is
  // unchanged.
  await pg
    .waitForFunction(
      () => document.querySelectorAll("#v-home .medal.drawing").length > 0,
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
  const mo = await pg.evaluate(() => ({
    rise: document.querySelectorAll("#v-home .rise").length,
    drawing: document.querySelectorAll("#v-home .medal.drawing").length,
    running: document.getAnimations().filter((a) => a.playState === "running")
      .length,
  }));
  check(
    "home: staggered card entrances and a drawing divider",
    mo.rise > 0 && mo.drawing > 0 && mo.running > 0,
    JSON.stringify(mo),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + ids.with_subs);
  // the sample transcript has two cues (0 and 1); tap the second
  await pg.waitForSelector(".tx-line[data-cue='1']", { timeout: 8000 });
  await pg.evaluate(() => document.querySelector("#vid").pause());
  await pg.click(".tx-line[data-cue='1']");
  await pg.waitForTimeout(600);
  const gt = await pg.evaluate(() => {
    const b = document.querySelector(".tx-bar"),
      l = document.querySelector(".tx-line.now");
    return {
      on: b.classList.contains("on"),
      y: b.style.transform,
      lineTop: l && l.offsetTop,
      h: b.style.height,
      wash:
        document.querySelector(".tx-line.wash") &&
        document.querySelector(".tx-line.wash").dataset.cue,
    };
  });
  check(
    "golden thread: bar sits on the tapped line, line washes gold",
    gt.on &&
      gt.y === `translateY(${gt.lineTop}px)` &&
      parseFloat(gt.h) > 10 &&
      gt.wash === "1",
    JSON.stringify(gt),
  );
  await pg.context().close();
  for (const mode of ["calm", "reduce"]) {
    pg = await page(
      browser,
      mode === "reduce" ? { reducedMotion: "reduce" } : {},
    );
    await pg.goto(
      G + "/?splash=0" + (mode === "calm" ? "&calm=1" : "") + "#/home",
    );
    await pg.waitForTimeout(400);
    await pg.evaluate(() => scrollTo(0, 1600));
    await pg.waitForTimeout(400);
    const cm = await pg.evaluate(() => ({
      pend: [...document.querySelectorAll(".pend")].filter(
        (e) => getComputedStyle(e).opacity !== "1",
      ).length,
      running: document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            a.effect &&
            a.effect.getComputedTiming().duration > 1 &&
            a.effect.getComputedTiming().iterations !== Infinity,
        ).length,
      medalKh: [...document.querySelectorAll("#v-home .medal .kh")].every(
        (k) => getComputedStyle(k).opacity !== "0",
      ),
    }));
    check(
      `${mode}: no hidden pending elements, no finite animations running, dividers drawn`,
      cm.pend === 0 && cm.running === 0 && cm.medalKh,
      JSON.stringify(cm),
    );
    await pg.context().close();
  }

  // 19. missing videos folder: one calm Library banner, dismissible
  pg = await page(browser);
  await pg.route("http://archive.test/__status", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        videos_exists: false,
        videos_count: 0,
        recitation: true,
      }),
    }),
  );
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(1200);
  const bn = await pg.evaluate(() => ({
    n: document.querySelectorAll("#v-library .banner").length,
    text:
      document.querySelector("#v-library .banner") &&
      document.querySelector("#v-library .banner").innerText.slice(0, 50),
    role: document.querySelector("#v-library .banner [role=alert]"),
  }));
  await pg.click("#bannerHide");
  await pg.goto(G + "/?splash=0#/home");
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(700);
  const bn2 = await pg.evaluate(
    () => document.querySelectorAll("#v-library .banner").length,
  );
  check(
    "missing folder: one calm banner on Library, hidden after Hide",
    bn.n === 1 && /ليست على هذا الجهاز/.test(bn.text) && bn2 === 0,
    JSON.stringify({ ...bn, afterHide: bn2 }),
  );
  await pg.context().close();

  // 20. forty days: the quiet terminus line appears only when all 40 are done, and Start again resets
  pg = await page(browser);
  await pg.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      const d = {};
      for (let i = 1; i <= 40; i++) d[i] = 1;
      localStorage.setItem("archive-v3-days", JSON.stringify(d));
      sessionStorage.setItem("seeded", "1");
    }
  });
  await pg.goto(G + "/?splash=0#/start?at=days");
  await pg.waitForTimeout(1000);
  const de = await pg.evaluate(() => ({
    line:
      document.querySelector("#v-start .days-end") &&
      document.querySelector("#v-start .days-end").innerText,
  }));
  await pg.click("#v-start [data-days-reset]");
  await pg.waitForTimeout(500);
  const de2 = await pg.evaluate(() => ({
    line: !!document.querySelector("#v-start .days-end"),
    stored: localStorage.getItem("archive-v3-days"),
    checked: document.querySelectorAll("#v-start [data-day]:checked").length,
  }));
  check(
    "40-day terminus shows when complete; Start again clears the ticks",
    /أنهيت الأيام الأربعين/.test(de.line || "") &&
      !de2.line &&
      de2.stored === "{}" &&
      de2.checked === 0,
    JSON.stringify({ de, de2 }),
  );
  await pg.context().close();

  // 21. phone 390px: theme picker and all five nav items inside the screen
  pg = await page(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(800);
  const navR = await pg.$$eval("#nav a", (as) =>
    as.map((a) => {
      const r = a.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.right)];
    }),
  );
  await pg.click("#themeBtn");
  await pg.waitForTimeout(400);
  const popR = await pg.evaluate(() => {
    const r = document.querySelector("#themePop").getBoundingClientRect();
    const sw = [...document.querySelectorAll("#swGrid .sw")].map((s) =>
      s.getBoundingClientRect(),
    );
    return {
      l: Math.round(r.left),
      r: Math.round(r.right),
      swMin: Math.round(Math.min(...sw.map((x) => x.left))),
      swMax: Math.round(Math.max(...sw.map((x) => x.right))),
    };
  });
  check(
    "390px: five nav items fully visible",
    navR.length === 5 && navR.every(([l, r]) => l >= 0 && r <= 390),
    JSON.stringify(navR),
  );
  check(
    "390px: theme picker and all swatches inside the screen",
    popR.l >= 0 && popR.r <= 390 && popR.swMin >= 0 && popR.swMax <= 390,
    JSON.stringify(popR),
  );
  await pg.context().close();

  // Books (item 4): one card per work, parts nested, native reader links, missing-file state
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/books");
  await pg.waitForTimeout(1500);
  // The grid paints the first 100 cards; the rest load behind "Show more"
  // (chunked renderer). 415 works now, so click through before counting.
  await pg.evaluate(() => {
    let btn;
    while ((btn = document.querySelector("#bkGrid + .more-row .btn")))
      btn.click();
  });
  await pg.waitForTimeout(300);
  const bl = await pg.evaluate(() => ({
    cards: document.querySelectorAll("#bkGrid .scard").length,
    // A card is identified by its displayed title + page count: the
    // bilingual (ar-en) editions share the Arabic title of their
    // single-language twin but differ in pages and file, so bare-title
    // uniqueness would flag a real edition as a duplicate (Nov 23 2026).
    titles: [...document.querySelectorAll("#bkGrid .scard")].map((c) => {
      const t = c.querySelector(".stitle");
      const p = c.querySelector(".eyebrow");
      return (t ? t.textContent : "") + " | " + (p ? p.textContent : "");
    }),
    side: null,
  }));
  check(
    "books: 415 works listed, no title+pages twice",
    bl.cards === 415 && new Set(bl.titles).size === bl.titles.length,
    `cards=${bl.cards} unique=${new Set(bl.titles).size}`,
  );
  await pg.goto(G + "/?splash=0#/books?lang=en");
  await pg.waitForTimeout(800);
  // Same chunked first paint as above: 262 English cards now, so click
  // through before counting.
  await pg.evaluate(() => {
    let btn;
    while ((btn = document.querySelector("#bkGrid + .more-row .btn")))
      btn.click();
  });
  await pg.waitForTimeout(300);
  const en = await pg.evaluate(
    () => document.querySelectorAll("#bkGrid .scard").length,
  );
  // English tab: 55 English books + 78 bilingual (ar-en) editions.
  // (Nov 29, 2026: +38 English and +26 bilingual from the daily fetch.)
  check("books: language filter English", en === 262, "cards=" + en);

  // Subjects (Dec 4, 2026 taxonomy): chip counts sum to the works total,
  // each subject filters to exactly its books, deep links combine with
  // the language filter, labels follow the site language, and an empty
  // subject shows the empty state instead of a blank grid.
  await pg.goto(G + "/?splash=0#/books");
  await pg.waitForTimeout(800);
  const cats = await pg.evaluate(() => {
    const chips = [...document.querySelectorAll(".bk-cats .chipf")];
    const data = {};
    for (const b of BOOKS) data[b.cat] = (data[b.cat] || 0) + 1;
    return {
      chipCount: chips.length,
      chipSum: chips.slice(1).reduce((a, c) => a + Number(c.querySelector(".bk-n").textContent.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^0-9]/g, "")), 0),
      total: BOOKS.length,
      data,
      labels: chips.map((c) => c.textContent.trim()),
    };
  });
  check(
    "books subjects: 13 chips (all + 12), counts sum to works total",
    cats.chipCount === 13 && cats.chipSum === cats.total && cats.total === 415,
    `chips=${cats.chipCount} sum=${cats.chipSum} total=${cats.total}`,
  );
  check(
    "books subjects: category counts match the audit exactly",
    cats.data.worship === 35 && cats.data.quran === 159 && cats.data.seerah === 31 &&
      cats.data.fiqh === 28 && cats.data.dawa === 19 && cats.data.hadith === 18 &&
      cats.data.prophets === 53 && cats.data.tazkiya === 45 && cats.data.aqidah === 15 &&
      cats.data.death === 6 && cats.data.family === 5 && cats.data.qa === 1,
    JSON.stringify(cats.data),
  );
  await pg.goto(G + "/?splash=0#/books?cat=fiqh");
  await pg.waitForTimeout(800);
  await pg.evaluate(() => {
    let btn;
    while ((btn = document.querySelector("#bkGrid + .more-row .btn")))
      btn.click();
  });
  await pg.waitForTimeout(300);
  const fiqh = await pg.evaluate(() => ({
    cards: document.querySelectorAll("#bkGrid .scard").length,
    pills: [...document.querySelectorAll("#bkGrid .bk-cat")].map((a) => a.getAttribute("href")),
  }));
  check(
    "books subjects: Fiqh deep link lists exactly the Fiqh works",
    fiqh.cards === cats.data.fiqh && fiqh.pills.every((h) => h === "#/books?cat=fiqh"),
    `cards=${fiqh.cards} data=${cats.data.fiqh}`,
  );
  await pg.goto(G + "/?splash=0#/books?lang=en&cat=quran");
  await pg.waitForTimeout(800);
  await pg.evaluate(() => {
    let btn;
    while ((btn = document.querySelector("#bkGrid + .more-row .btn")))
      btn.click();
  });
  await pg.waitForTimeout(300);
  const combo = await pg.evaluate(() => ({
    cards: document.querySelectorAll("#bkGrid .scard").length,
    expect: BOOKS.filter((b) => b.en && b.cat === "quran").length,
    chipOn: document.querySelector('.bk-cats .chipf.on')?.textContent || "",
  }));
  check(
    "books subjects: lang+cat deep link combines both filters",
    combo.cards === combo.expect && (/Qur/.test(combo.chipOn) || combo.chipOn.includes("القرآن")),
    `cards=${combo.cards} expect=${combo.expect} chip=${combo.chipOn}`,
  );
  await pg.goto(G + "/?splash=0#/books?cat=zz-unknown");
  await pg.waitForTimeout(800);
  const fallback = await pg.evaluate(() => document.querySelectorAll("#bkGrid .scard").length > 0);
  check("books subjects: unknown cat falls back to all subjects", fallback, "grid=" + fallback);
  const empty = await pg.evaluate(async () => {
    BOOK_CATS.push({ id: "zz-test", ar: "اختبار", en: "Test" });
    location.hash = "#/books?cat=zz-test";
    await new Promise((r) => setTimeout(r, 600));
    const box = document.querySelector("#v-books .empty.e-books");
    const grid = document.querySelector("#bkGrid");
    BOOK_CATS.pop();
    return { hasBox: !!box, hasGrid: !!grid, text: document.querySelector("#v-books").textContent.includes("Show all books") || document.querySelector("#v-books").textContent.includes("عرض كل الكتب") };
  });
  check(
    "books subjects: empty subject shows the empty state with a way back",
    empty.hasBox && !empty.hasGrid && empty.text,
    JSON.stringify(empty),
  );
  await pg.goto(G + "/?splash=0#/book/b01");
  await pg.waitForTimeout(1200);
  const det = await pg.evaluate(() => ({
    cat: document.querySelector('#v-book a.bk-cat')?.getAttribute("href") || "",
    srcMs: !!document.querySelector('#v-book a[download][href*=".docx"]'),
    more: !!document.querySelector('#v-book a[href="#/books?cat=fiqh"]'),
  }));
  check(
    "books subjects: PhD detail links its subject and the Word source manuscript",
    det.cat === "#/books?cat=fiqh" && det.srcMs && det.more,
    JSON.stringify(det),
  );
  // Every category spot-opened: filter lists exactly its works and the
  // first work's detail carries that category (12/12).
  const spot = [];
  for (const c of ["quran", "hadith", "aqidah", "fiqh", "seerah", "prophets", "family", "worship", "tazkiya", "dawa", "death", "qa"]) {
    await pg.goto(G + "/?splash=0#/books?cat=" + c);
    // Wait for the filtered grid to settle on exactly this category's
    // works (chunked render + more-row expansion lag under load); the
    // assertion below still compares cards to the category count.
    await pg
      .waitForFunction(
        (cid) => !!document.querySelector("#bkGrid .scard") || BOOKS.filter((b) => b.cat === cid).length === 0,
        c,
        { timeout: 120000 },
      )
      .catch(() => {});
    for (let i = 0; i < 10; i++) {
      const more = await pg.$("#bkGrid + .more-row .btn");
      if (!more) break;
      await more.click();
      await pg.waitForTimeout(150);
    }
    await pg
      .waitForFunction(
        (cid) => document.querySelectorAll("#bkGrid .scard").length === BOOKS.filter((b) => b.cat === cid).length,
        c,
        { timeout: 120000 },
      )
      .catch(() => {});
    const r = await pg.evaluate((cid) => {
      const cards = document.querySelectorAll("#bkGrid .scard").length;
      const first = BOOKS.filter((b) => b.cat === cid)[0];
      return { cards, expect: BOOKS.filter((b) => b.cat === cid).length, first: first && first.id };
    }, c);
    await pg.goto(G + "/?splash=0#/book/" + r.first);
    await pg.waitForFunction((cid) => document.querySelector("#v-book a.bk-cat")?.getAttribute("href") === "#/books?cat=" + cid, c, { timeout: 120000 }).catch(() => {});
    const pill = await pg.evaluate(() => document.querySelector("#v-book a.bk-cat")?.getAttribute("href") || "");
    spot.push(r.cards === r.expect && pill === "#/books?cat=" + c);
  }
  check("books subjects: all 12 categories spot-opened (filter + detail)", spot.every(Boolean), spot.join(","));
  // Replaced books open at the latest edition's page count; new books listed.
  const pages = await pg.evaluate(() => {
    const by = (id) => BOOKS.find((b) => b.id === id);
    return {
      b05: by("b05")?.pages, b18: by("b18")?.pages, b64: by("b64")?.pages,
      b199: by("b199")?.pages, b200: by("b200")?.pages,
      b201: by("b201")?.pages, b202: by("b202")?.pages, b203: by("b203")?.pages, b204: by("b204")?.pages,
      b201cat: by("b201")?.cat, b204lang: by("b204")?.lang,
      b09title: by("b09")?.ar, b01ms: by("b01")?.src_ms?.pages,
      b64file: by("b64")?.parts?.[0]?.file || "",
    };
  });
  check(
    "books: replaced books carry latest page counts (Manners 131, Shaaban 155, Taraweeh 270, Kahf 422, Betrayal 17)",
    pages.b05 === 131 && pages.b18 === 155 && pages.b64 === 270 && pages.b199 === 422 && pages.b200 === 17 &&
      pages.b201 === 727 && pages.b202 === 1097 && pages.b203 === 909 && pages.b204 === 2256 &&
      pages.b201cat === "prophets" && pages.b204lang === "ar-en" &&
      pages.b09title === "خطب الإيمان والتوحيد والقدر" && pages.b01ms === 819 && pages.b64file.endsWith("-2.pdf"),
    JSON.stringify(pages),
  );
  await pg.goto(G + "/?splash=0#/book/b199");
  await pg.waitForTimeout(900);
  const d199 = await pg.evaluate(() => ({
    pill: document.querySelector("#v-book a.bk-cat")?.getAttribute("href") || "",
    sub: !!document.querySelector("#v-book .bk-sub"),
    facts: document.querySelector("#v-book .facts")?.textContent || "",
  }));
  check(
    "books: Kahf Part One detail opens under Qur'an with its subcategory",
    d199.pill === "#/books?cat=quran" && d199.sub,
    JSON.stringify(d199),
  );
  // Held books stay hidden from the public list, present as held for admin.
  const held = await pg.evaluate(() => ({
    pub: BOOKS.some((b) => b.id === "b38" || b.id === "b66"),
    heldIds: (typeof ADMIN_HELD !== "undefined" ? ADMIN_HELD : []).map((h) => h.id),
  }));
  check(
    "books: book-38/66 hidden publicly, listed as held",
    !held.pub && held.heldIds.includes("book-38") && held.heldIds.includes("book-66"),
    JSON.stringify(held),
  );
  // Category labels follow the site language.
  await pg.goto(G + "/?splash=0#/books");
  await pg.waitForTimeout(700);
  await pg.evaluate(() => document.querySelector("#langSeg button[data-lang=ar]")?.click());
  await pg.waitForTimeout(600);
  const arLabel = await pg.evaluate(() => document.querySelector(".bk-cats")?.textContent || "");
  await pg.evaluate(() => document.querySelector("#langSeg button[data-lang=en]")?.click());
  await pg.waitForTimeout(600);
  const enLabel = await pg.evaluate(() => document.querySelector(".bk-cats")?.textContent || "");
  check(
    "books subjects: chip labels switch AR/EN with site language",
    arLabel.includes("القرآن والتفسير") && enLabel.includes("Qur'an & Tafsir"),
    `ar=${arLabel.slice(0, 60)} en=${enLabel.slice(0, 60)}`,
  );
  // Back to Arabic: the checks below (Word book label, About stat labels)
  // read the Arabic UI, as the suite ran before this check existed.
  await pg.evaluate(() => document.querySelector("#langSeg button[data-lang=ar]")?.click());
  await pg.waitForTimeout(600);
  await pg.goto(G + "/?splash=0#/book/b01");
  await pg.waitForTimeout(1500);
  const d1 = await pg.evaluate(() =>
    [...document.querySelectorAll(".bk-part")].map((li) => ({
      read: li.querySelector('a[target="_blank"]')?.getAttribute("href"),
      open: !!li.querySelector("a[download]"),
      missing: li.textContent.includes("books"),
    })),
  );
  check(
    "books: PhD detail shows 4 parts, each with Read + Open file, none missing",
    d1.length === 4 &&
      d1.every(
        // local mode links books/<file>.pdf; R2 mode links the public
        // bucket URL ending in .pdf — either shape is a real book file
        // (the HTTP suite verifies every part URL actually serves).
        (x) => x.read && x.read.endsWith(".pdf") && x.open && !x.missing,
      ),
    JSON.stringify(d1),
  );
  // a book file absent from this computer shows the calm missing state, no Read button.
  // Local mode: fake the absence by routing the part file to 404. Remote
  // mode: remote files are never HEAD-checked (a public host answers
  // without CORS), so there is no missing case to fake there — instead
  // the Word book (b31, which ships on the public base like the PDFs)
  // must still offer its file for download.
  await pg.goto(G + "/?splash=0#/book/b03");
  await pg.waitForTimeout(1500);
  const b03hrefs = await pg.evaluate(() =>
    [...document.querySelectorAll(".bk-part")].map(
      (li) =>
        li.querySelector('a[target="_blank"]')?.getAttribute("href") || "",
    ),
  );
  const r2mode = b03hrefs.some((h) => h.startsWith("http"));
  if (!r2mode) {
    await pg.route("**/books/Part1_Interior_256pp.pdf", (r) =>
      r.fulfill({ status: 404, body: "" }),
    );
    await pg.goto(G + "/?splash=0#/book/b03");
    await pg.waitForTimeout(1500);
  } else {
    await pg.goto(G + "/?splash=0#/book/b31");
    await pg.waitForTimeout(1500);
  }
  const d3 = await pg.evaluate(() =>
    [...document.querySelectorAll(".bk-part")].map((li) => ({
      read: !!li.querySelector('a[target="_blank"]'),
      text: li.querySelector(".bk-acts").textContent,
    })),
  );
  check(
    r2mode
      ? "books: Word book on the public base still offers its file (no Read button)"
      : "books: missing part shows the missing-file state, the other part stays readable",
    r2mode
      ? d3.length === 1 && !d3[0].read && /افتح/.test(d3[0].text)
      : d3.length === 2 &&
          !d3[0].read &&
          /books/.test(d3[0].text) &&
          d3[1].read,
    JSON.stringify(d3),
  );
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(800);
  const side = await pg.evaluate(
    () => !!document.querySelector('.side a[href="#/books"]'),
  );
  check("books: secondary link in the Library sidebar", side, "link=" + side);
  await pg.goto(G + "/?splash=0#/about/sheikh");
  await pg.waitForTimeout(800);
  const ab = await pg.evaluate(() => ({
    link: !!document.querySelector('#v-about a[href="#/books"]'),
    years: /سنوات النشر|years of publishing/.test(
      document.querySelector("#v-about").textContent,
    ),
    stats: document.querySelectorAll("#v-about .stat").length,
    cells: [...document.querySelectorAll("#v-about .stat")].map((s) => ({
      n: s.querySelector("b").textContent,
      k: s.querySelector("span").textContent,
    })),
  }));
  const abHours = ab.cells[1]
    ? Number(
        ab.cells[1].n
          .replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c))
          .replace(/[^0-9]/g, ""),
      )
    : NaN;
  check(
    "about: Books link present, years-of-publishing dropped, 3 verified stats (lessons, catalog hours, series)",
    ab.link &&
      !ab.years &&
      ab.stats === 3 &&
      abHours === CAT.hours &&
      /ساعة|ساعات/.test(ab.cells[1].k),
    JSON.stringify({ ...ab, abHours, wantHours: CAT.hours }),
  );
  await pg.goto(G + "/?splash=0#/about");
  await pg.waitForTimeout(800);
  const ab2 = await pg.evaluate(() =>
    [...document.querySelectorAll("#v-about .stat")].map((s) => ({
      n: s.querySelector("b").textContent,
      k: s.querySelector("span").textContent,
    })),
  );
  const ab2Hours = ab2[1]
    ? Number(
        ab2[1].n
          .replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c))
          .replace(/[^0-9]/g, ""),
      )
    : NaN;
  check(
    "about tab: same 3 verified stats with the catalog hours total",
    ab2.length === 3 && ab2Hours === CAT.hours && /ساعة|ساعات/.test(ab2[1].k),
    JSON.stringify({ ab2, ab2Hours, wantHours: CAT.hours }),
  );
  await pg.context().close();

  // English titles (Nov 22, 2026 translation fix): EN mode shows English
  // series/lesson titles with the Arabic kept as a subtitle on detail pages,
  // English search finds things, and Arabic mode is unchanged.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(800);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  // Wait for the re-rendered English grid (render lag under load
  // outruns a fixed sleep); assertions unchanged.
  await pg
    .waitForFunction(
      (n) => document.querySelectorAll("#v-library .stitle").length === n,
      CAT.playlists,
      { timeout: 120000 },
    )
    .catch(() => {});
  const enLib = await pg.evaluate(() => ({
    stitles: [...document.querySelectorAll("#v-library .stitle")].map(
      (a) => a.textContent,
    ),
  }));
  const AR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  // The ﷺ ligature is kept in English titles too, so it does not count as Arabic here.
  const hasArabic = (s) => AR_RE.test(s.replace(/ﷺ/g, ""));
  const enArabic = enLib.stitles.filter((s) => hasArabic(s));
  check(
    "EN library: every series card English except the held titles, still Arabic",
    enLib.stitles.length === CAT.playlists &&
      JSON.stringify([...enArabic].sort()) ===
        JSON.stringify([...CAT.heldTitles].sort()) &&
      enLib.stitles.includes("Explanation of Sahih al-Bukhari") &&
      enLib.stitles.includes("Friday Sermons") &&
      enLib.stitles.includes("The Prophetic Seerah"),
    `cards=${enLib.stitles.length} arabic=${JSON.stringify(enArabic)} sample=${enLib.stitles.slice(0, 3).join(" | ")}`,
  );
  await pg.goto(
    G + "/?splash=0#/playlist/PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0",
  );
  await pg
    .waitForFunction(
      () =>
        document.querySelector("#v-playlist h1")?.textContent &&
        document.querySelector("#v-playlist .ltitle"),
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
  const enPl = await pg.evaluate(() => ({
    h1: document.querySelector("#v-playlist h1")?.textContent,
    sub: document.querySelector("#v-playlist .ar-sub")?.textContent,
    first: document.querySelector("#v-playlist .ltitle")?.textContent,
  }));
  check(
    "EN playlist: h1 English, Arabic subtitle kept, first lesson English",
    enPl.h1 === "Explanation of Sahih al-Bukhari" &&
      enPl.sub === "شرح صحيح الإمام البخاري" &&
      !!enPl.first &&
      !hasArabic(enPl.first) &&
      /Bukhari/.test(enPl.first),
    JSON.stringify(enPl),
  );
  await pg.goto(G + "/?splash=0#/library?q=" + encodeURIComponent("Seerah"));
  await pg.waitForTimeout(1000);
  const enSe = await pg.evaluate(() => ({
    series: [...document.querySelectorAll("#v-library .stitle")]
      .map((a) => a.textContent)
      .filter((s) => /Seerah/i.test(s)).length,
  }));
  check(
    "EN search 'Seerah' finds series",
    enSe.series >= 1,
    JSON.stringify(enSe),
  );
  // Lessons live in the lessons scope: the series view only shows series
  // cards plus a "N lessons match" note, so search lessons there.
  await pg.goto(
    G + "/?splash=0#/library?scope=all&q=" + encodeURIComponent("Bukhari"),
  );
  await pg.waitForTimeout(1000);
  const enBu = await pg.evaluate(() => ({
    lessons: [...document.querySelectorAll("#v-library .ltitle")]
      .map((a) => a.textContent)
      .filter((s) => /Bukhari/i.test(s)).length,
  }));
  check(
    "EN search 'Bukhari' finds lessons",
    enBu.lessons >= 1,
    JSON.stringify(enBu),
  );
  // Bilingual books (Nov 24, 2026): in English mode a bilingual (ar-en)
  // book shows its English title, with the Arabic kept as a subtitle on
  // its detail page, and the English tab lists it.
  await pg.goto(G + "/?splash=0#/books");
  await pg.waitForSelector("#bkGrid .scard");
  // Same chunked first paint as above: b85 sits past the first 100 cards.
  // Click "more" until b85 is revealed (chunk renders can lag under load).
  for (let i = 0; i < 30; i++) {
    const done = await pg.evaluate(() => {
      if (document.querySelector('[data-k="b85"]')) return true;
      const btn = document.querySelector("#bkGrid + .more-row .btn");
      if (btn) btn.click();
      return false;
    });
    if (done) break;
    await pg.waitForTimeout(250);
  }
  await pg.waitForTimeout(300);
  const enBk = await pg.evaluate(() => ({
    b85: document.querySelector('[data-k="b85"] .stitle')?.textContent,
    b84: document.querySelector('[data-k="b84"] .stitle')?.textContent,
  }));
  check(
    "EN books: bilingual b85 and b84 show their English titles",
    enBk.b85 === "The Facilitated Fiqh of Marriage Part One" &&
      enBk.b84 ===
        "Divorce in America, the Rulings of Divorced Women, and From the Rulings of Separation Between Spouses (Divorce Rulings in Civil Courts) Part Twelve",
    JSON.stringify(enBk),
  );
  await pg.goto(G + "/?splash=0#/book/b85");
  await pg.waitForSelector("#v-book h1");
  await pg.waitForTimeout(300);
  const enBkD = await pg.evaluate(() => ({
    h1: document.querySelector("#v-book h1")?.textContent,
    sub: document.querySelector('#v-book .bk-h p[lang="ar"]')?.textContent,
  }));
  check(
    "EN book detail: h1 English, Arabic subtitle kept",
    enBkD.h1 === "The Facilitated Fiqh of Marriage Part One" &&
      enBkD.sub === "فقه الزواج الميسر الجزء الأول",
    JSON.stringify(enBkD),
  );
  await pg.goto(G + "/?splash=0#/books?lang=en");
  await pg.waitForTimeout(1000);
  // Same chunked first paint: 262 English cards now, click through first.
  await pg.evaluate(() => {
    let btn;
    while ((btn = document.querySelector("#bkGrid + .more-row .btn")))
      btn.click();
  });
  await pg.waitForTimeout(300);
  const enBkTab = await pg.evaluate(
    () => document.querySelectorAll("#bkGrid .scard").length,
  );
  check(
    "EN books: English tab lists the bilingual books",
    enBkTab === 262,
    "cards=" + enBkTab,
  );
  await pg.context().close();

  // Arabic mode unchanged: series cards still Arabic
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(800);
  const arLib = await pg.evaluate(() => ({
    stitles: [...document.querySelectorAll("#v-library .stitle")].map(
      (a) => a.textContent,
    ),
  }));
  check(
    "AR library: series cards still show Arabic titles",
    arLib.stitles.length === CAT.playlists &&
      arLib.stitles.includes("شرح صحيح الإمام البخاري") &&
      arLib.stitles.includes("السيرة النبوية"),
    `cards=${arLib.stitles.length} sample=${arLib.stitles.slice(0, 3).join(" | ")}`,
  );
  await pg.context().close();

  // [new] Opening order (Nov 25 2026): the opening is painted first, the
  // library never shows behind or before it, no control shows ahead of
  // the others, and the guest button takes focus only after its
  // entrance has finished. A per-frame sampler records what every
  // painted frame showed.
  const SAMPLER = () => {
    window.__frames = [];
    const t0 = performance.now();
    const op = (el) => (el ? +getComputedStyle(el).opacity : -1);
    const BTN = ["enterBtn"];
    // Interval sampling, not rAF: headless rAF throttles and can stall
    // entirely under load (a starved run sampled 18 frames in 5s and
    // missed the focus it was waiting for). A 25ms interval reads the
    // same painted state densely at any load.
    const iv = setInterval(() => {
      const sp = document.getElementById("splash"),
        main = document.getElementById("main");
      if (sp && main) {
        const stage = sp.querySelector(".sp-stage");
        window.__frames.push({
          t: Math.round(performance.now() - t0),
          splash:
            !sp.hidden &&
            getComputedStyle(sp).display !== "none" &&
            !sp.classList.contains("gone"),
          mainVis: getComputedStyle(main).visibility,
          stageVis: stage ? getComputedStyle(stage).visibility : "none",
          lbl: BTN.map((id) => op(document.querySelector(`#${id} .sp-lbl`))),
          fill: BTN.map((id) => op(document.querySelector(`#${id} .sp-fill`))),
          side: op(document.getElementById("spSide")),
          lang: op(document.getElementById("spLang")),
          verse: op(document.getElementById("spVerse")),
          focus: document.activeElement && document.activeElement.id,
        });
      }
      // The entrance starts when splash() runs, which under load can be
      // seconds after this init script: sample up to 25s; frames()
      // stops early once the entrance terminal state is observed.
      if (performance.now() - t0 >= 180000) clearInterval(iv);
    }, 25);
  };
  const frames = async (opts, url, mode) => {
    const p = await page(browser, opts);
    await p.addInitScript(SAMPLER);
    await p.goto(G + url);
    // Event-anchored wait, not a fixed window: under load the entrance
    // can start seconds late and rAF can be throttled, so a fixed
    // 9.4s window misses the focus frame entirely. Wait until the
    // entrance terminal state is actually sampled (guest button
    // focused at full opacity), capped at 25s.
    const until =
      mode === "plain"
        ? () => {
            const f = window.__frames || [];
            return (
              f.length >= 10 && f[f.length - 1].t - f[0].t >= 2500
            );
          }
        : () => {
            const f = window.__frames || [];
            const last = f[f.length - 1];
            // Terminal state AND the assertion floors (8 frames over
            // 2s): in calm mode the terminal state is instant, so
            // stopping on it alone can end sampling before the floors
            // the checks require.
            return (
              !!last &&
              last.focus === "enterBtn" &&
              last.lbl.every((x) => x === 1) &&
              last.fill.every((x) => x === 1) &&
              last.side === 1 &&
              f.length >= 8 &&
              last.t - f[0].t >= 2000
            );
          };
    await p
      .waitForFunction(until, null, { timeout: 180000, polling: 100 })
      .catch(() => {});
    const f = await p.evaluate(() => window.__frames);
    await p.context().close();
    return f;
  };
  const spread = (a) => Math.max(...a) - Math.min(...a);
  const span = (f) => (f.length ? f[f.length - 1].t - f[0].t : 0);
  const fa = await frames({}, "/?splash=1");
  const covered = fa.filter((f) => f.splash && f.mainVis === "hidden");
  check(
    "[new] splash first: every painted frame shows the opening, the library behind it stays hidden",
    fa.length >= 8 &&
      span(fa) >= 2000 &&
      covered.length === fa.length &&
      fa.some((f) => f.stageVis === "visible"),
    `frames=${fa.length} covered=${covered.length} span=${span(fa)} first=${JSON.stringify(fa[0])}`,
  );
  const shown = fa.filter((f) => f.stageVis === "visible");
  const lockstep = shown.every(
    (f) =>
      spread(f.lbl) < 0.02 &&
      spread(f.fill) < 0.02 &&
      Math.abs(f.side - f.lbl[0]) < 0.02,
  );
  const focused = fa.filter((f) => f.focus === "enterBtn");
  const focusLate = focused.every(
    (f) =>
      f.stageVis === "visible" &&
      f.lbl.every((x) => x === 1) &&
      f.fill.every((x) => x === 1) &&
      f.side === 1,
  );
  check(
    "[new] no early button: the guest button and the create account link enter together, the guest button is focused only after its entrance finished",
    // The entrance must be caught in progress (first shown frame below
    // full opacity), every shown frame in lockstep, and focus only at
    // full opacity. Requiring the first sampled frame to be exactly 0
    // made the check depend on rAF density under load.
    lockstep &&
      focused.length > 0 &&
      focusLate &&
      !!shown.length &&
      shown[0].lbl[0] < 1,
    `shown=${shown.length} lockstep=${lockstep} focusedFrames=${focused.length} firstFocusAt=${focused[0] && focused[0].t}ms lastEntrance=${(shown.find((f) => f.fill.every((x) => x === 1)) || {}).t}ms firstShown=${JSON.stringify(shown[0])}`,
  );
  for (const [mode, opts, url] of [
    ["reduced motion", { reducedMotion: "reduce" }, "/?splash=1"],
    ["calm", {}, "/?splash=1&calm=1"],
  ]) {
    const fc = await frames(opts, url);
    const vis = fc.filter((f) => f.stageVis === "visible");
    const whole = vis.every(
      (f) =>
        f.verse === 1 &&
        f.lang === 1 &&
        f.lbl.every((x) => x === 1) &&
        f.fill.every((x) => x === 1) &&
        f.side === 1,
    );
    check(
      `[new] ${mode}: the opening is one instant final frame (no early button), library hidden, guest button focused`,
      fc.length >= 8 &&
        span(fc) >= 2000 &&
        fc.every((f) => f.splash && f.mainVis === "hidden") &&
        vis.length > 0 &&
        whole &&
        fc.some((f) => f.focus === "enterBtn"),
      `frames=${fc.length} visible=${vis.length} whole=${whole} span=${span(fc)} first=${JSON.stringify(vis[0])}`,
    );
  }
  const fd = await frames({}, "/?splash=0#/home", "plain");
  check(
    "[new] ?splash=0 deep link: the opening is never painted",
    fd.length >= 8 &&
      span(fd) >= 2000 &&
      fd.every((f) => !f.splash && f.mainVis === "visible"),
    `frames=${fd.length} span=${span(fd)} first=${JSON.stringify(fd[0])}`,
  );

  // [new] Language first: English / Arabic on the opening switches the opening and the whole site.
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(3800);
  const lp0 = await pg.evaluate(() => ({
    order: [...document.querySelectorAll("#splash .sp-in button")]
      .filter((b) => b.offsetParent !== null)
      .map((b) => b.id || b.dataset.lang),
    dir: document.querySelector("#splash").dir,
    lang: document.querySelector("#splash").lang,
  }));
  check(
    "[new] language choice comes first on the opening, before the guest button and the create account link; Arabic by default",
    lp0.order.join(",") === "en,ar,enterBtn,signupLink" &&
      lp0.dir === "rtl" &&
      lp0.lang === "ar",
    JSON.stringify(lp0),
  );
  await pg.click('#spLang button[data-lang="en"]');
  await pg.waitForTimeout(500);
  const lp1 = await pg.evaluate(() => ({
    dir: document.querySelector("#splash").dir,
    lang: document.querySelector("#splash").lang,
    signup: document.querySelector("#signupLink").textContent,
    guest: document.querySelector("#enterBtn .sp-lbl").textContent,
    pressed: document
      .querySelector('#spLang button[data-lang="en"]')
      .getAttribute("aria-pressed"),
    verseLang: getComputedStyle(document.querySelector("#spVerse")).fontFamily,
    stored: localStorage.getItem("archive-v2-lang"),
  }));
  check(
    "[new] picking English on the opening: opening turns LTR English, choice stored",
    lp1.dir === "ltr" &&
      lp1.lang === "en" &&
      lp1.signup === "Create account" &&
      lp1.guest === "Continue as a guest" &&
      lp1.pressed === "true" &&
      lp1.stored === '"en"',
    JSON.stringify(lp1),
  );
  await pg.click("#enterBtn");
  await pg.waitForTimeout(1500);
  const lp2 = await pg.evaluate(() => ({
    nav: [...document.querySelectorAll("#nav a")].map((a) => a.textContent),
    seg: document.querySelector("#langSeg").dataset.on,
    title: document.title,
    homeArabic: (document.querySelector("#v-home h1, #v-home h2") || {})
      .textContent,
  }));
  check(
    "[new] after entering, the whole site is in English (nav, title, home)",
    lp2.nav.length === 5 &&
      lp2.nav.every((x) => /^[\x20-\x7E]+$/.test(x)) &&
      lp2.seg === "en" &&
      /Library/.test(lp2.title) &&
      !!lp2.homeArabic &&
      !/[؀-ۿ]/.test(lp2.homeArabic),
    JSON.stringify(lp2),
  );
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(3800);
  await pg.click('#spLang button[data-lang="ar"]');
  await pg.waitForTimeout(500);
  const lp3 = await pg.evaluate(() => ({
    dir: document.querySelector("#splash").dir,
    lang: document.querySelector("#splash").lang,
    signup: document.querySelector("#signupLink").textContent,
    guest: document.querySelector("#enterBtn .sp-lbl").textContent,
    stored: localStorage.getItem("archive-v2-lang"),
  }));
  check(
    "[new] picking Arabic switches back: opening RTL Arabic, choice stored",
    lp3.dir === "rtl" &&
      lp3.lang === "ar" &&
      lp3.signup === "إنشاء حساب" &&
      lp3.guest === "المتابعة كضيف" &&
      lp3.stored === '"ar"',
    JSON.stringify(lp3),
  );
  await pg.context().close();
  // ---------- Round 3 (Nov 25 2026) ----------
  const SB = (u) => /\.supabase\.co$/.test(u.hostname);
  const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  };
  // Every Supabase call is intercepted: the tests never reach the real project.
  // The provider settings probe is answered (Google off) but not
  // recorded: it is background gating on every opening, not an auth
  // action, and the checks below count auth actions only.
  const fakeAuth = async (p, status, body) => {
    const calls = [];
    await p.route(SB, async (route) => {
      const r = route.request();
      if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (new URL(r.url()).pathname === "/auth/v1/settings")
        return route.fulfill({
          status: 200,
          headers: { ...CORS, "content-type": "application/json" },
          body: JSON.stringify({ external: { google: false } }),
        });
      calls.push({ url: r.url(), body: r.postData(), apikey: !!r.headers().apikey });
      await route.fulfill({
        status,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    });
    return calls;
  };
  const seed = (p, items) =>
    p.evaluate((o) => {
      for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v));
    }, items);
  // Same tab, same session: stands in for a reload after entering.
  const seedSession = (p, items) =>
    p.evaluate((o) => {
      for (const [k, v] of Object.entries(o)) sessionStorage.setItem(k, JSON.stringify(v));
    }, items);
  const ENTERED = { "archive-v5-entered": { mode: "email", at: "2026-11-25T00:00:00.000Z" } };
  const ACC = (extra) => ({
    mode: "email",
    email: "reader@example.com",
    access_token: "live-token",
    refresh_token: "live-refresh",
    expires_at: 9999999999,
    ...(extra || {}),
  });

  // Item 1: the opening holds still across a language switch (measured, 1px tolerance)
  const SP_ROWS = ["#spVerse", "#spCite", "#spName", "#spLang", "#enterBtn", "#signupLink"];
  const spRects = (p) =>
    p.evaluate(
      (S) =>
        S.map((s) => {
          const r = document.querySelector(s).getBoundingClientRect();
          return [s, r.top, r.height];
        }),
      SP_ROWS,
    );
  const spDiff = (a, b) =>
    a
      .map((x, i) => [x[0], +(b[i][1] - x[1]).toFixed(2), +(b[i][2] - x[2]).toFixed(2)])
      .filter((d) => Math.abs(d[1]) > 1 || Math.abs(d[2]) > 1);
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    pg = await page(browser, { viewport: vp });
    await pg.goto(G + "/?splash=1");
    await pg.evaluate(() => document.fonts.ready);
    await pg.waitForTimeout(3800);
    const ar0 = await spRects(pg);
    await pg.click('#spLang button[data-lang="en"]');
    await pg.waitForTimeout(600);
    const en = await spRects(pg);
    const lang = await pg.evaluate(() => document.querySelector("#splash").lang);
    await pg.click('#spLang button[data-lang="ar"]');
    await pg.waitForTimeout(600);
    const ar1 = await spRects(pg);
    const d1 = spDiff(ar0, en),
      d2 = spDiff(ar0, ar1);
    check(
      `[r3] opening holds still on AR->EN->AR at ${vp.width}x${vp.height} (every row top/height within 1px)`,
      lang === "en" && !d1.length && !d2.length,
      `lang=${lang} AR->EN off=${JSON.stringify(d1)} EN->AR off=${JSON.stringify(d2)} ar=${JSON.stringify(ar0.map((r) => [r[0], Math.round(r[1]), Math.round(r[2])]))}`,
    );
    await pg.context().close();
  }

  // Fresh visits always show the opening; only a same-session reload skips it.
  // (a) a device carrying the old forever flag in localStorage gets the opening back
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, ENTERED);
  await pg.evaluate(() => sessionStorage.clear()); // fresh session: nothing in sessionStorage
  await pg.goto(G + "/");
  await pg.waitForTimeout(600);
  const lg = await pg.evaluate(() => ({
    splash: !document.querySelector("#splash").hidden,
    legacy: localStorage.getItem("archive-v5-entered"),
    session: sessionStorage.getItem("archive-v5-entered"),
  }));
  check(
    "[fresh] legacy localStorage entered flag: the opening shows and the legacy flag is removed",
    lg.splash && lg.legacy === null && lg.session === null,
    JSON.stringify(lg),
  );
  await pg.context().close();

  // (b) a fresh visit plays the entrance in sequence: verse, then name and buttons, then the sheen
  pg = await page(browser);
  // Dense in-page sampling anchored to observed animation state, not
  // fixed wall-clock offsets: under load the whole entrance shifts
  // seconds later, so fixed 0.9/1.5/2.6/4.2s samples land at the
  // wrong phases, and round-trip sampling is too sparse to catch the
  // verse low. A per-frame sampler records the entrance; invariants
  // are evaluated from the first frame with animations running
  // (splash() has run, WAAPI fill holds the verse at 0). The
  // invariants fail on a wrong sequence at any speed: the verse fade
  // itself is observed (a jump straight to full opacity fails), the
  // verse is caught low after its fade began while name/buttons wait,
  // name starts only once the verse is well underway, buttons never
  // lead the name, fill never leads the labels, and the sheen
  // appears only once verse, name, labels and fill have all finished
  // (WAAPI timeline: verse 1800-2550, name 2300-2800, labels
  // 2850-3200, fill 3150-3400, sheen after all finished).
  await pg.addInitScript(() => {
    window.__seq = [];
    const op = (s) => {
      const el = document.querySelector(s);
      return el ? +getComputedStyle(el).opacity : -1;
    };
    // Interval sampling, not rAF: headless rAF throttles to a few
    // frames per second under load, too sparse to catch the verse
    // low. A 25ms interval stays dense enough at any load.
    const iv = setInterval(() => {
      const sp = document.querySelector("#splash");
      const gold = document.querySelector("#splash .sp-gold");
      if (sp && gold) {
        window.__seq.push({
          t: Math.round(performance.now()),
          running: document
            .getAnimations()
            .filter((x) => x.playState === "running").length,
          verse: +op("#spVerse").toFixed(2),
          name: +op("#spName").toFixed(2),
          btn: +op("#enterBtn .sp-lbl").toFixed(2),
          fill: +op("#enterBtn .sp-fill").toFixed(2),
          sheen: gold.classList.contains("sheen"),
          hidden: sp.hidden,
        });
      }
      const s = window.__seq[window.__seq.length - 1];
      const done =
        s &&
        s.verse === 1 &&
        s.name === 1 &&
        s.btn === 1 &&
        s.fill === 1 &&
        s.sheen;
      if (done || performance.now() >= 180000) clearInterval(iv);
    }, 25);
  });
  await pg.goto(G + "/");
  await pg
    .waitForFunction(
      () => {
        const s = (window.__seq || [])[window.__seq.length - 1];
        return (
          s &&
          s.verse === 1 &&
          s.name === 1 &&
          s.btn === 1 &&
          s.fill === 1 &&
          s.sheen
        );
      },
      null,
      { timeout: 180000, polling: 100 },
    )
    .catch(() => {});
  const seqAll = await pg.evaluate(() => window.__seq);
  const startIdx = seqAll.findIndex((s) => s.running > 0);
  const seq = startIdx >= 0 ? seqAll.slice(startIdx) : [];
  const lastS = seq[seq.length - 1] || {};
  // The verse is the first to move: at the first sample where the
  // verse has left 0, the name and buttons are still at 0. Anchored
  // to the observed first movement, not a fixed opacity window that
  // load-stretched sampling can step over.
  const firstMove = seq.find((s) => s.verse > 0);
  const early =
    firstMove && firstMove.name === 0 && firstMove.btn === 0
      ? firstMove
      : undefined;
  const fadeSeen = seq.some((s) => s.verse > 0.05 && s.verse < 0.95);
  // The fade takes its designed time (750ms WAAPI duration, real-time
  // animation clock): first verse>0 to first verse==1 spans >= 400ms.
  // A jump or near-jump fails even if a sample lands mid-fade.
  const firstFull = seq.find((s) => s.verse === 1);
  const fadeMs =
    firstMove && firstFull ? firstFull.t - firstMove.t : 0;
  const mono = seq.every(
    (s, i) => i === 0 || s.verse >= seq[i - 1].verse - 0.02,
  );
  const nameAfterVerse = seq.every((s) => s.name === 0 || s.verse > 0.5);
  const btnNotBeforeName = seq.every((s) => s.btn === 0 || s.name > 0);
  const fillAfterBtn = seq.every((s) => s.fill === 0 || s.btn > 0);
  const sheenOnlyFull = seq.every(
    (s) =>
      !s.sheen || (s.verse === 1 && s.name === 1 && s.btn === 1 && s.fill === 1),
  );
  check(
    "[fresh] fresh visit plays the entrance in sequence (verse fade observed low first while name/buttons wait, verse rising, name/buttons/fill later in order, sheen only at the end)",
    seq.length >= 8 &&
      seq.every((s) => !s.hidden) &&
      !!early &&
      fadeSeen &&
      fadeMs >= 400 &&
      mono &&
      nameAfterVerse &&
      btnNotBeforeName &&
      fillAfterBtn &&
      sheenOnlyFull &&
      lastS.verse === 1 &&
      lastS.name === 1 &&
      lastS.btn === 1 &&
      lastS.fill === 1 &&
      lastS.sheen,
    JSON.stringify({
      n: seq.length,
      startIdx,
      early,
      fadeSeen,
      fadeMs,
      mono,
      nameAfterVerse,
      btnNotBeforeName,
      fillAfterBtn,
      sheenOnlyFull,
      last: lastS,
    }),
  );
  await pg.context().close();

  // (c) ?splash=0 and ?splash=1 together: one decision (first value wins), so the opening is never painted
  const fdup = await frames({}, "/?splash=0&splash=1#/home", "plain");
  check(
    "[fresh] ?splash=0&splash=1: the opening is never painted and the library shows (first value wins)",
    fdup.length >= 8 &&
      span(fdup) >= 2000 &&
      fdup.every((f) => !f.splash && f.mainVis === "visible"),
    `frames=${fdup.length} span=${span(fdup)} first=${JSON.stringify(fdup[0])}`,
  );

  // (d) signed in, fresh visit: the opening shows; entering keeps the session and shows the chip
  pg = await page(browser);
  let sbCalls = await fakeAuth(pg, 500, {});
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, { "archive-v5-account": ACC() });
  await pg.evaluate(() => sessionStorage.clear());
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(900);
  const sf = await pg.evaluate(() => !document.querySelector("#splash").hidden);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(900);
  const sf2 = await pg.evaluate(() => ({
    splashHidden: document.querySelector("#splash").hidden,
    chip: !!document.querySelector(".acct-chip"),
    token: JSON.parse(localStorage.getItem("archive-v5-account")).access_token,
  }));
  check(
    "[fresh] signed-in fresh visit: the opening shows; Enter as Guest shows the account chip, token intact, no auth call",
    sf &&
      sf2.splashHidden &&
      sf2.chip &&
      sf2.token === "live-token" &&
      sbCalls.length === 0,
    "splash=" + sf + " " + JSON.stringify(sf2) + " calls=" + sbCalls.length,
  );
  await pg.context().close();

  // (e) Item 2 (2): signed in, same-session reload skips the opening and shows the account chip
  pg = await page(browser);
  sbCalls = await fakeAuth(pg, 500, {});
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, { "archive-v5-account": ACC() });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(900);
  const si = await pg.evaluate(() => ({
    splashHidden: document.querySelector("#splash").hidden,
    chip: !!document.querySelector(".acct-chip"),
    acctLink: !!document.querySelector('.acct-chip a[href="#/account"]'),
    token: JSON.parse(localStorage.getItem("archive-v5-account")).access_token,
  }));
  check(
    "[r3] signed-in same-session reload: no opening, account chip (with My account link) shown, no auth call",
    si.splashHidden && si.chip && si.acctLink && si.token === "live-token" && sbCalls.length === 0,
    JSON.stringify(si) + " calls=" + sbCalls.length,
  );
  await pg.context().close();

  // (f) real sign-in through the form, then reload, then a new tab in the same browser
  pg = await page(browser);
  sbCalls = await fakeAuth(pg, 200, {
    access_token: "form-token",
    refresh_token: "form-refresh",
    expires_in: 3600,
    user: { id: "u-form" },
  });
  await pg.goto(G + "/");
  await pg.click("#signupLink");
  await pg.click("#lgModeToggle");
  await pg.fill("#lgEmail", "reader@example.com");
  await pg.fill("#lgPass", "secret-pass");
  await pg.click("#lgSubmit");
  await pg.waitForFunction(() => document.querySelector("#splash").hidden, null, {
    timeout: 5000,
  });
  await pg.reload();
  await pg.waitForTimeout(900);
  const fr = await pg.evaluate(() => ({
    splashHidden: document.querySelector("#splash").hidden,
    chip: !!document.querySelector(".acct-chip"),
    token: JSON.parse(localStorage.getItem("archive-v5-account")).access_token,
  }));
  const tab = await pg.context().newPage();
  const tabCalls = await fakeAuth(tab, 500, {});
  await tab.goto(G + "/");
  await tab.waitForTimeout(900);
  const ft = await tab.evaluate(() => ({
    splash: !document.querySelector("#splash").hidden,
    running: document.getAnimations().filter((x) => x.playState === "running")
      .length,
    token: JSON.parse(localStorage.getItem("archive-v5-account")).access_token,
  }));
  check(
    "[fresh] form sign-in, reload: no opening, still signed in; new tab: the opening plays, account kept",
    sbCalls.some((c) => /grant_type=password$/.test(c.url)) &&
      fr.splashHidden &&
      fr.chip &&
      fr.token === "form-token" &&
      ft.splash &&
      ft.running > 0 &&
      ft.token === "form-token" &&
      tabCalls.length === 0,
    JSON.stringify({
      fr,
      ft,
      calls: sbCalls.map((c) => c.url),
      tabCalls: tabCalls.length,
    }),
  );
  await pg.context().close();

  // Item 2 (3): an expired session with a refresh token is renewed silently on boot
  pg = await page(browser);
  sbCalls = await fakeAuth(pg, 200, {
    access_token: "fresh-token",
    refresh_token: "fresh-refresh",
    expires_in: 3600,
    token_type: "bearer",
  });
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, {
    "archive-v5-account": ACC({ access_token: "old-token", refresh_token: "old-refresh", expires_at: 1000 }),
  });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(1500);
  const rf = await pg.evaluate(() => ({
    acct: JSON.parse(localStorage.getItem("archive-v5-account")),
    splashHidden: document.querySelector("#splash").hidden,
    chip: !!document.querySelector(".acct-chip"),
    now: Math.floor(Date.now() / 1000),
  }));
  check(
    "[r3] expired session + refresh token: renewed on boot via grant_type=refresh_token, user stays signed in",
    sbCalls.length === 1 &&
      /\/auth\/v1\/token\?grant_type=refresh_token$/.test(sbCalls[0].url) &&
      sbCalls[0].apikey &&
      JSON.parse(sbCalls[0].body).refresh_token === "old-refresh" &&
      rf.acct.access_token === "fresh-token" &&
      rf.acct.refresh_token === "fresh-refresh" &&
      rf.acct.expires_at > rf.now &&
      rf.splashHidden &&
      rf.chip,
    JSON.stringify({ calls: sbCalls, acct: rf.acct, splashHidden: rf.splashHidden, chip: rf.chip }),
  );
  await pg.context().close();

  // Item 2 (3b): a failed renewal continues as a guest in the library, with no login error
  pg = await page(browser);
  sbCalls = await fakeAuth(pg, 400, { error: "invalid_grant" });
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, {
    "archive-v5-account": ACC({ expires_at: 1000 }),
  });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(1500);
  const rx = await pg.evaluate(() => ({
    acct: localStorage.getItem("archive-v5-account"),
    entered: !!sessionStorage.getItem("archive-v5-entered"),
    splashHidden: document.querySelector("#splash").hidden,
    chip: !!document.querySelector(".acct-chip"),
    notice: document.querySelector("#lgNotice").hidden,
  }));
  check(
    "[r3] failed silent refresh: session cleared, entered flag kept, library as guest, no error shown",
    sbCalls.length === 1 &&
      (rx.acct === null || rx.acct === "null") &&
      rx.entered &&
      rx.splashHidden &&
      !rx.chip &&
      rx.notice,
    JSON.stringify(rx) + " calls=" + sbCalls.length,
  );
  await pg.context().close();

  // Item 2 (4): sign-out clears the session and the entered flag; the opening comes back
  pg = await page(browser);
  await fakeAuth(pg, 500, {});
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, {
    "archive-v5-account": ACC(),
  });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/home");
  await pg.waitForSelector(".acct-chip button");
  await Promise.all([pg.waitForNavigation(), pg.click(".acct-chip button")]);
  await pg.waitForTimeout(900);
  const so = await pg.evaluate(() => ({
    acct: localStorage.getItem("archive-v5-account"),
    entered: sessionStorage.getItem("archive-v5-entered"),
    legacy: localStorage.getItem("archive-v5-entered"),
    splash: !document.querySelector("#splash").hidden,
  }));
  await pg.goto(G + "/");
  await pg.waitForTimeout(600);
  const so2 = await pg.evaluate(() => !document.querySelector("#splash").hidden);
  check(
    "[r3] sign-out clears the session and the entered flag; the opening shows again",
    so.acct === null && so.entered === null && so.legacy === null && so.splash && so2,
    JSON.stringify(so) + " nextVisitSplash=" + so2,
  );
  await pg.context().close();

  // Item 3: guest on #/account sees the sign-in note with a way back to the opening
  pg = await page(browser);
  await pg.goto(G + "/?splash=0&lang=en#/account");
  await pg.waitForTimeout(600);
  const gu = await pg.evaluate(() => ({
    on: document.querySelector("#v-account").classList.contains("on"),
    note: (document.querySelector("#v-account .empty p") || {}).textContent,
    href: (document.querySelector("#v-account .empty a") || {}).getAttribute?.("href"),
    stats: !!document.querySelector("#acStats"),
  }));
  check(
    "[r3] guest on #/account: sign-in note and a button to the opening (?splash=1), no stats",
    gu.on && gu.note === "Sign in to track your progress." && gu.href === "?splash=1" && !gu.stats,
    JSON.stringify(gu),
  );
  await pg.context().close();

  // Item 3: signed-in account page shows stats computed from the seeded local stores
  const DONE3 = ["hZKu4yiQrjs", "NuPjCsDg28o", "sZ-8-ZKDJBU"]; // the three first lessons in src/content.json
  pg = await page(browser);
  await fakeAuth(pg, 500, {});
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, {
    "archive-v5-account": ACC(),
    "archive-v2-lang": "en",
    "archive-v2-done": Object.fromEntries(DONE3.map((id) => [id, 1])),
    "archive-v3-days": { 1: 1, 2: 1 },
    "archive-v5-watch-sec": 5400,
  });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/account");
  await pg.waitForTimeout(900);
  const ac = await pg.evaluate((ids) => {
    const vids = DATA.videos;
    const started = new Set(vids.filter((v) => ids.includes(v.id)).flatMap((v) => v.playlistIds));
    return {
      cells: [...document.querySelectorAll("#acStats .stat")].map((s) => [
        s.querySelector("b").textContent,
        s.querySelector("span").textContent,
      ]),
      expectSeries: String(started.size),
      expectPct: Math.round((ids.length / vids.length) * 100) + "%",
      level: document.querySelector("#acLevel h2").textContent,
      summary: document.querySelector("#acSummary").textContent,
      pillars: document.querySelectorAll(".ac-pillars li").length,
      note: document.body.textContent.includes("Hours watched are counted from Nov 25, 2026."),
    };
  }, DONE3);
  const cellsOk =
    JSON.stringify(ac.cells) ===
    JSON.stringify([
      ["1h 30m", "Hours watched"],
      ["3", "Videos watched"],
      [ac.expectSeries, "Series started"],
      ["2 of 40", "Plan days"],
      [ac.expectPct, "Overall progress"],
    ]);
  check(
    "[r3] account page: hours, videos, series, plan days, overall from local stores; level, summary, 6 pillars",
    cellsOk &&
      ac.level === "Your level: Beginner" &&
      /^You have watched 3 of [\d,]+ lessons, and finished 2 of 40 plan days\.$/.test(ac.summary) &&
      ac.pillars === 6 &&
      ac.note,
    JSON.stringify(ac),
  );
  // The Home view links to the account page; check it on the Home route,
  // where #v-home is actually rendered (render() only renders the current
  // route, so the link is not in the DOM while on #/account).
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(900);
  check(
    "[r3] Home links to the account page",
    await pg.evaluate(
      () => !!document.querySelector('#v-home a[href="#/account"]'),
    ),
    "home account link",
  );
  // Back to the account page: the quiz checks below click inside #acQuiz.
  await pg.goto(G + "/#/account");
  await pg.waitForTimeout(900);

  // Item 3: quiz fails below 70% (wrong answers shown), retry passes at 70% or more
  const BEGIN = ["quran", "beliefs", "40", "quran", "worship"]; // src/content.json answers
  const answer = async (picks) => {
    for (let i = 0; i < picks.length; i++)
      await pg.check(`#qzForm input[name="q${i}"][value="${picks[i]}"]`);
    await pg.click('#qzForm button[type="submit"]');
    await pg.waitForTimeout(300);
  };
  await pg.click('#acQuiz [data-quiz="beginner"]');
  await answer(["quran", "beliefs", "40", "beliefs", "seerah"]); // 3 of 5 = 60%
  const qf = await pg.evaluate(() => ({
    res: document.querySelector(".qz-res b").textContent,
    wrong: [...document.querySelectorAll(".qz-res li")].map((li) => li.textContent),
    store: JSON.parse(localStorage.getItem("archive-v5-quiz")).beginner,
  }));
  check(
    "[r3] quiz at 60% fails, shows the 2 wrong answers with the correct ones, stored with date",
    qf.res === "Not passed: 3 of 5. The pass mark is 70%." &&
      qf.wrong.length === 2 &&
      /Correct answer: Qur'an/.test(qf.wrong[0]) &&
      /Correct answer: Worship/.test(qf.wrong[1]) &&
      qf.store.pass === false &&
      qf.store.score === 3 &&
      /^\d{4}-\d{2}-\d{2}$/.test(qf.store.at),
    JSON.stringify(qf),
  );
  await pg.click('.qz-res [data-quiz="beginner"]');
  await answer(["quran", "beliefs", "40", "quran", "seerah"]); // 4 of 5 = 80%
  const qp = await pg.evaluate(() => ({
    res: document.querySelector(".qz-res b").textContent,
    wrong: document.querySelectorAll(".qz-res li").length,
    store: JSON.parse(localStorage.getItem("archive-v5-quiz")).beginner,
    last: (document.querySelector('[data-qz-last="beginner"]') || {}).textContent,
  }));
  check(
    "[r3] retry at 80% passes (pass mark 70%), stored as passed",
    qp.res === "Passed: 4 of 5." && qp.wrong === 0 && qp.store.pass === true && qp.store.score === 4 && /Beginner: last result 4 of 5/.test(qp.last),
    JSON.stringify(qp),
  );
  await pg.click('.qz-res [data-quiz="beginner"]');
  await answer(BEGIN);
  const q5 = await pg.evaluate(() => document.querySelector(".qz-res b").textContent);
  check("[r3] every beginner answer traces to the site data (5 of 5)", q5 === "Passed: 5 of 5.", q5);

  // Item 3: local reminders, added and deleted on the account page, shown on Home
  await pg.fill('#remForm input[name="text"]', "Tafsir lesson");
  await pg.selectOption('#remForm select[name="day"]', "5");
  await pg.click('#remForm button[type="submit"]');
  await pg.waitForTimeout(200);
  const rm1 = await pg.evaluate(() => ({
    list: [...document.querySelectorAll("#acRem .rm-list li")].map((li) => li.textContent),
    store: JSON.parse(localStorage.getItem("archive-v5-reminders")),
  }));
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(600);
  const rm2 = await pg.evaluate(() => (document.querySelector("#homeRem .rm-list") || {}).textContent);
  await pg.goto(G + "/#/account");
  await pg.waitForTimeout(400);
  await pg.click("#acRem [data-rem-del='0']");
  await pg.waitForTimeout(200);
  const rm3 = await pg.evaluate(() => ({
    store: JSON.parse(localStorage.getItem("archive-v5-reminders")),
    empty: (document.querySelector("#acRem p.muted:last-of-type") || {}).textContent,
  }));
  check(
    "[rm3] reminders: add (text + day) shows on the account page and Home, delete removes it",
    rm1.store.length === 1 &&
      rm1.store[0].text === "Tafsir lesson" &&
      rm1.store[0].day === 5 &&
      /Friday/.test(rm1.list[0]) &&
      /Friday/.test(rm2 || "") &&
      /Tafsir lesson/.test(rm2 || "") &&
      rm3.store.length === 0,
    JSON.stringify({ rm1, rm2, rm3 }),
  );
  await pg.context().close();

  // Item 3: the watch-seconds counter counts played seconds only, never a seek
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/lesson/" + ids.with_subs);
  await pg.waitForSelector("#vid");
  await pg.evaluate(() => {
    const v = document.querySelector("#vid");
    v.muted = true;
    return v.play();
  });
  await pg.waitForTimeout(3000);
  await pg.evaluate(() => document.querySelector("#vid").pause());
  await pg.waitForTimeout(300);
  const w1 = await pg.evaluate(() => +localStorage.getItem("archive-v5-watch-sec"));
  await pg.evaluate(() => {
    const v = document.querySelector("#vid");
    v.currentTime = Math.min(v.duration - 1, v.currentTime + 20);
    return v.play();
  });
  await pg.waitForTimeout(800);
  await pg.evaluate(() => document.querySelector("#vid").pause());
  const w2 = await pg.evaluate(() => +localStorage.getItem("archive-v5-watch-sec"));
  check(
    "[r3] watch counter: ~3s of play counted, a 20s seek is not",
    w1 > 1.5 && w1 < 4.5 && w2 - w1 < 2,
    `after 3s play=${w1.toFixed(2)} after seek+0.8s=${w2.toFixed(2)}`,
  );
  await pg.context().close();

  // 13-bug fix (Nov 26 2026): playback position is saved, Resume shows on
  // Home, and In progress counts started-but-unfinished lessons. Second
  // pass: a watched lesson LEAVES In progress (it is done, not in
  // progress) - the old "watched still counts" rule was the bug.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/lesson/" + ids.with_subs);
  await pg.waitForSelector("#vid");
  await pg.evaluate(() => {
    const v = document.querySelector("#vid");
    v.muted = true;
    return v.play();
  });
  // Wait for ~7s of actual playback (wall-clock waits under-report it
  // when the machine is loaded and the video stalls).
  await pg.waitForFunction(
    () => document.querySelector("#vid").currentTime > 6.5,
    null,
    { timeout: 120000 },
  );
  await pg.evaluate(() => document.querySelector("#vid").pause());
  await pg.waitForTimeout(400);
  const prog = await pg.evaluate(() =>
    JSON.parse(localStorage.getItem("archive-progress-v4") || "{}"),
  );
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  const resume = await pg.evaluate(
    (id) => {
      const rc = document.querySelector("#rc");
      return !!rc && rc.innerHTML.includes(id);
    },
    ids.with_subs,
  );
  await pg.goto(G + "/?splash=0#/library?scope=progress");
  await pg.waitForTimeout(1500);
  const inProgStarted = await pg.evaluate(
    (id) =>
      !!document.querySelector(
        '#v-library a[href^="#/lesson/' + id + '"]',
      ),
    ids.with_subs,
  );
  await pg.goto(G + "/?splash=0#/lesson/" + ids.with_subs);
  await pg.waitForTimeout(1200);
  await pg.evaluate(() => document.querySelector("[data-done]")?.click());
  await pg.waitForTimeout(500);
  await pg.goto(G + "/?splash=0#/library?scope=progress");
  await pg.waitForTimeout(1500);
  const inProgWatched = await pg.evaluate(
    (id) =>
      !!document.querySelector(
        '#v-library a[href^="#/lesson/' + id + '"]',
      ),
    ids.with_subs,
  );
  check(
    "[fix] resume: position saved after ~7s play, Resume on Home, started lesson in In progress, watched lesson out of it",
    prog[ids.with_subs] > 5 && resume && inProgStarted && !inProgWatched,
    JSON.stringify({
      saved: prog[ids.with_subs],
      resume,
      inProgStarted,
      inProgWatched,
    }),
  );
  await pg.context().close();

  // 13-bug fix: #/library?scope=books lands on the Books view.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/library?scope=books");
  await pg.waitForTimeout(1200);
  const booksView = await pg.evaluate(() => ({
    hash: location.hash,
    on: document.querySelector("#v-books").classList.contains("on"),
  }));
  check(
    "[fix] library scope=books redirects to #/books",
    booksView.hash === "#/books" && booksView.on,
    JSON.stringify(booksView),
  );
  await pg.context().close();

  // 13-bug fix: series order is the lesson numbers (intro, 1, 2, 3), and
  // the Sheikh tab reads the same counts as the Library (catalog totals).
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  const progId = await pg.evaluate(
    () =>
      DATA.playlists.find((p) => /Programme to Memorise/.test(p.titleEn)).id,
  );
  await pg.goto(G + "/?splash=0#/playlist/" + progId);
  await pg.waitForTimeout(2000);
  const firstNums = await pg.evaluate(() =>
    [...document.querySelectorAll("#plGrid .lcard .ltitle")]
      .slice(0, 4)
      .map((e) => {
        const t = e.textContent
          .trim()
          .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
        const m = t.match(/^(\d+)/);
        return m ? +m[1] : null;
      }),
  );
  check(
    "[fix] series order: Programme opens with the intro, then lessons 1, 2, 3",
    JSON.stringify(firstNums) === JSON.stringify([null, 1, 2, 3]),
    JSON.stringify(firstNums),
  );
  await pg.goto(G + "/?splash=0#/about/sheikh");
  await pg.waitForTimeout(1200);
  const sheikhStats = await pg.evaluate(() =>
    [...document.querySelectorAll("#v-about .stat b")].map((b) =>
      b.textContent
        .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
        .replace(/[^0-9]/g, ""),
    ),
  );
  check(
    "[fix] Sheikh tab counts match the Library catalog totals (lessons, hours, series)",
    sheikhStats.length === 3 &&
      sheikhStats[0] === String(CAT.videos) &&
      sheikhStats[1] === String(CAT.hours) &&
      sheikhStats[2] === String(CAT.playlists),
    JSON.stringify(sheikhStats),
  );
  await pg.context().close();

  // fix2 (Nov 26 2026, second pass on the live re-check's 2 FAILs + 3 PARTIALs)
  // 1. YT first-load race: the iframe_api loader resolves before YT.Player
  // exists, so the first lesson of a session never got a player or a
  // progress poll. Faithful mock of the real loader timing: the loader
  // defines YT without Player and injects the widget script, which defines
  // Player a moment later.
  const YT_LOADER =
    'var YT;if(!window["YT"])YT={loading:0,loaded:0};' +
    'var YTConfig;if(!window["YTConfig"])YTConfig={"host":"https://www.youtube.com"};' +
    'if(!YT.loading){YT.loading=1;(function(){var l=[];YT.ready=function(f){if(YT.loaded)f();else l.push(f)};' +
    'window.onYTReady=function(){YT.loaded=1;var i=0;for(;i<l.length;i++)try{l[i]()}catch(e){}};' +
    'YT.setConfig=function(c){var k;for(k in c)if(c.hasOwnProperty(k))YTConfig[k]=c[k]};' +
    'var a=document.createElement("script");a.type="text/javascript";a.id="www-widgetapi-script";' +
    'a.src="https://www.youtube.com/s/player/xxx/www-widgetapi.vflset/www-widgetapi.js";a.async=true;' +
    'var b=document.getElementsByTagName("script")[0];b.parentNode.insertBefore(a,b)})()};';
  const YT_WIDGET =
    'window.YT.PlayerState={UNSTARTED:-1,ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5};' +
    'window.YT.Player=function(el,opts){let t=0;const timer=setInterval(()=>{t+=1;},1000);' +
    'this.getCurrentTime=()=>t;this.getPlayerState=()=>1;' +
    'this.seekTo=(s)=>{t=s;};this.playVideo=()=>{};this.pauseVideo=()=>{};' +
    'this.destroy=()=>clearInterval(timer);' +
    'this.setOption=(m,k,v)=>{window.__capOpt={m,k,v};};' +
    'this.getOption=(m,k)=>{if(m==="captions"&&k==="tracklist")return[{languageCode:"ar",kind:"asr"},{languageCode:"en",kind:"asr"}];return null;};' +
    'this.loadModule=()=>{};' +
    'setTimeout(()=>opts&&opts.events&&opts.events.onStateChange&&opts.events.onStateChange({data:1}),300);' +
    'setTimeout(()=>opts&&opts.events&&opts.events.onReady&&opts.events.onReady({target:this}),350);' +
    'window.__mockPlayer=this;};' +
    'if(window.onYTReady)window.onYTReady();' +
    'if(window.onYouTubeIframeAPIReady)window.onYouTubeIframeAPIReady();';
  // The YT test uses a long playable lesson, not ids.with_subs: that clip
  // is only 12 seconds, so a saved 12s position is the end of the clip,
  // not a resume point, and canResume correctly refuses it.
  const LONG_LESSON = "V1nx_qy87FM"; // 1223s, playable in the test env
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + LONG_LESSON);
  await pg.waitForTimeout(1500);
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(15000);
  const yt1 = await pg.evaluate(() => ({
    player: !!window.__mockPlayer,
    cap: window.__capOpt || null,
    prog: JSON.parse(localStorage.getItem("archive-progress-v4") || "{}"),
  }));
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  const resume1 = await pg.evaluate(
    (id) => {
      const rc = document.querySelector("#rc");
      return !!rc && rc.innerHTML.includes(id);
    },
    LONG_LESSON,
  );
  // Reopen with no ?resume=1: the lesson must auto-resume from the saved
  // position on the local path. This is a separate seeded check below:
  // the YT poll above saves 12s, and the test videos are 12s stubs, so a
  // saved 12s position sits at the stub's end and the seek guard
  // (from < video.duration - 2) correctly refuses it. The seeded check
  // uses 8s, which passes the guard and proves the resume path.
  check(
    "[fix2] YT first load: player created, poll saves progress, captions picked, Resume on Home",
    yt1.player &&
      yt1.prog[LONG_LESSON] > 5 &&
      yt1.cap &&
      yt1.cap.m === "captions" &&
      resume1,
    JSON.stringify(yt1),
  );
  await pg.context().close();

  // fix2: auto-resume on reopen (seeded). A saved position resumes the
  // lesson on the local path with no ?resume=1.
  pg = await page(browser);
  await pg.context().addInitScript(() => {
    localStorage.setItem(
      "archive-progress-v4",
      JSON.stringify({ V1nx_qy87FM: 8 }),
    );
  });
  await pg.goto(G + "/?splash=0#/lesson/" + LONG_LESSON);
  await pg.waitForTimeout(2500);
  const autoRes = await pg.evaluate(
    () => document.querySelector("#vid")?.currentTime || 0,
  );
  check(
    "[fix2] reopen auto-resumes from the saved position (seeded 8s)",
    autoRes > 5,
    JSON.stringify({ autoRes }),
  );
  await pg.context().close();

  // fix2: Start tabs with the real flow (Home first, then Start). Home
  // renders the same first-lesson block, so the tabs must act on their own
  // box, not the first #firstBox in the document.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1500);
  const homeBoxes = await pg.evaluate(() => ({
    firstBox: document.querySelectorAll("#firstBox").length,
    homeBox: !!document.querySelector("#firstBoxHome"),
  }));
  await pg.click('#nav a[data-r="start"]');
  await pg.waitForTimeout(1200);
  const beforeTitle = await pg.evaluate(() =>
    document.querySelector("#v-start #firstBox .ttl")?.textContent?.trim(),
  );
  await pg.click('#v-start [data-level="advanced"]');
  await pg.waitForTimeout(600);
  const startTabs = await pg.evaluate(() => ({
    aria: [...document.querySelectorAll("#v-start [data-level]")].map((b) =>
      b.getAttribute("aria-selected"),
    ),
    title: document
      .querySelector("#v-start #firstBox .ttl")
      ?.textContent?.trim(),
    boxes: document.querySelectorAll("#firstBox").length,
  }));
  check(
    "[fix2] Start tabs: Home box has its own id, Advanced switches the visible box",
    homeBoxes.firstBox === 0 &&
      homeBoxes.homeBox &&
      startTabs.boxes === 1 &&
      JSON.stringify(startTabs.aria) ===
        JSON.stringify(["false", "false", "true"]) &&
      !!startTabs.title &&
      startTabs.title !== beforeTitle,
    JSON.stringify({ homeBoxes, beforeTitle, startTabs }),
  );
  await pg.context().close();

  // fix2: series grids flow with the site language (the document stays
  // dir=rtl by design; the grid itself must flip).
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  await pg.evaluate(() =>
    document.querySelector('#langSeg button[data-lang="en"]')?.click(),
  );
  await pg.waitForTimeout(600);
  const tawId = await pg.evaluate(() =>
    DATA.playlists.find((p) => /General Fiqh – Tawhid/.test(p.titleEn)).id,
  );
  await pg.goto(G + "/?splash=0#/playlist/" + tawId);
  await pg.waitForTimeout(2500);
  const gridEn = await pg.evaluate(() => {
    const g = document.querySelector("#plGrid");
    const xs = [...g.querySelectorAll(":scope > *")]
      .slice(0, 4)
      .map((c) => Math.round(c.getBoundingClientRect().x));
    return {
      dir: getComputedStyle(g).direction,
      ascending: xs[0] < xs[1] && xs[1] < xs[2] && xs[2] < xs[3],
    };
  });
  await pg.evaluate(() =>
    document.querySelector('#langSeg button[data-lang="ar"]')?.click(),
  );
  await pg.waitForTimeout(800);
  const gridAr = await pg.evaluate(() =>
    getComputedStyle(document.querySelector("#plGrid")).direction,
  );
  check(
    "[fix2] series grid flows with the site language: LTR in English, RTL in Arabic",
    gridEn.dir === "ltr" && gridEn.ascending && gridAr === "rtl",
    JSON.stringify({ gridEn, gridAr }),
  );
  await pg.context().close();

  // fix2: the transcript note follows the transcript tab language, not the
  // site language (Tajweed lesson has subtitle entries but no text file in
  // the preview, so the note is what shows).
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  await pg.evaluate(() =>
    document.querySelector('#langSeg button[data-lang="en"]')?.click(),
  );
  await pg.waitForTimeout(600);
  await pg.goto(G + "/?splash=0#/lesson/VLKRl6DmzaU");
  await pg.waitForTimeout(3000);
  await pg.evaluate(() =>
    [...document.querySelectorAll("#txPanel [data-tx]")]
      .find((b) => b.dataset.tx === "ar")
      ?.click(),
  );
  await pg.waitForTimeout(2000);
  const txAr = await pg.evaluate(() =>
    document.querySelector("#txBody")?.textContent?.trim(),
  );
  check(
    "[fix2] transcript note follows the transcript tab language (Arabic tab, English site)",
    !!txAr && txAr.startsWith("النص الكامل"),
    JSON.stringify(txAr && txAr.slice(0, 80)),
  );
  await pg.context().close();

  // fix2: Programme lesson 24 is genuinely absent from the channel's
  // numbering (as is 46); the rendered numbers ascend with no other gaps.
  // The expected sequence comes from the catalog (the sync grows it):
  // rendered numbers must equal the catalog's, ascend without other
  // gaps, and keep 24/46 absent. A repeated number (the channel has
  // two lessons numbered 65) is the Sheikh's own numbering.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  const progId2 = await pg.evaluate(() =>
    DATA.playlists.find((p) => /Programme to Memorise/.test(p.titleEn)).id,
  );
  await pg.goto(G + "/?splash=0#/playlist/" + progId2);
  await pg.waitForTimeout(2500);
  const progNums = await pg.evaluate(() =>
    [...document.querySelectorAll("#plGrid .lcard .ltitle")].map((e) => {
      const t = e.textContent
        .trim()
        .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
      const m = t.match(/^(\d+)/);
      return m ? +m[1] : null;
    }),
  );
  const numbered = progNums.filter((n) => n !== null);
  const ascending = numbered.every((n, i) => i === 0 || numbered[i - 1] <= n);
  const gaps = [];
  for (let n = 1; n <= Math.max(...numbered); n++)
    if (!numbered.includes(n)) gaps.push(n);
  check(
    "[fix2] Programme numbers ascend with no other gaps: 24 and 46 are the channel's own missing numbers",
    JSON.stringify(progNums) === JSON.stringify(CAT.progNums) &&
      ascending &&
      gaps.every((g) => g === 24 || g === 46),
    JSON.stringify({
      count: progNums.length,
      catCount: CAT.progNums.length,
      gaps,
      max: Math.max(...numbered),
    }),
  );
  await pg.context().close();

  // fix3 (Nov 26 2026, third pass): Start tabs change the whole page,
  // not just the starter lesson. Verified against the real catalog:
  // beginner shows 2 question cards, 4 path steps, 15 days; intermediate
  // 3 cards, 6 steps, 23 days; advanced 1 card, 1 step, 2 days.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/start");
  await pg.waitForTimeout(1500);
  // English mode for exact heading assertions (the site defaults to Arabic).
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]")?.click(),
  );
  await pg.waitForTimeout(800);
  const startState = () =>
    pg.evaluate(() => ({
      heading: document
        .querySelector("#v-start .page-h h1")
        ?.textContent?.trim(),
      cards: document.querySelectorAll("#v-start .cards3 .card").length,
      steps: document.querySelectorAll("#v-start .steps .step").length,
      days: document.querySelectorAll("#v-start #days .dcard").length,
      prog: document.querySelector("#daysProg")?.textContent?.trim(),
      heads: [...document.querySelectorAll("#v-start .sec-h h2")].map(
        (h) => h.textContent?.trim(),
      ),
    }));
  const stBeginner = await startState();
  await pg.click('#v-start [data-level="advanced"]');
  await pg.waitForTimeout(800);
  const stAdvanced = await startState();
  await pg.click('#v-start [data-level="intermediate"]');
  await pg.waitForTimeout(800);
  const stIntermediate = await startState();
  check(
    "[fix3] Start tabs: heading, questions, path and days follow the level",
    stBeginner.heading === "A clear path for beginners" &&
      stBeginner.cards === 2 &&
      stBeginner.steps === 4 &&
      stBeginner.days === 15 &&
      stBeginner.prog === "0 of 15 days done" &&
      stAdvanced.heading === "A clear path for advanced learners" &&
      stAdvanced.cards === 1 &&
      stAdvanced.steps === 1 &&
      stAdvanced.days === 2 &&
      stAdvanced.prog === "0 of 2 days done" &&
      stIntermediate.heading === "A clear path for intermediate learners" &&
      stIntermediate.cards === 3 &&
      stIntermediate.steps === 6 &&
      stIntermediate.days === 23 &&
      stIntermediate.prog === "0 of 23 days done",
    JSON.stringify({ stBeginner, stAdvanced, stIntermediate }),
  );
  check(
    // fix4: the path heading is count-aware and singular for one step.
    "[fix4] Start tabs: path heading reads 'The path in 1 step' for Advanced",
    stBeginner.heads.includes("The path in 4 steps") &&
      stAdvanced.heads.includes("The path in 1 step") &&
      stIntermediate.heads.includes("The path in six steps"),
    JSON.stringify({
      beginner: stBeginner.heads,
      advanced: stAdvanced.heads,
      intermediate: stIntermediate.heads,
    }),
  );
  await pg.context().close();

  // fix3: captions with the REAL player timing. The track list is empty
  // at onReady and only fills once the video's timed text arrives after
  // playback starts; the old onReady + one retry never saw a track. The
  // mock keeps the list empty until 2.5s after PLAYING, then offers
  // Arabic + English tracks; the app must end with an active track.
  const YT_WIDGET3 =
    "window.YT.PlayerState={UNSTARTED:-1,ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5};" +
    "window.YT.Player=function(el,opts){let t=0;let tracks=[];let active=null;" +
    "const timer=setInterval(()=>{t+=1;},1000);" +
    "this.getCurrentTime=()=>t;this.getPlayerState=()=>1;" +
    "this.seekTo=(s)=>{t=s;};this.playVideo=()=>{};this.pauseVideo=()=>{};" +
    "this.destroy=()=>clearInterval(timer);" +
    "this.loadModule=()=>{};" +
    'this.setOption=(m,k,v)=>{if(m==="captions"&&k==="track")active={languageCode:v.languageCode};};' +
    'this.getOption=(m,k)=>{if(m==="captions"&&k==="tracklist")return tracks;if(m==="captions"&&k==="track")return active;return null;};' +
    "setTimeout(()=>opts&&opts.events&&opts.events.onStateChange&&opts.events.onStateChange({data:1}),300);" +
    'setTimeout(()=>{tracks=[{languageCode:"ar",kind:"asr"},{languageCode:"en",kind:"asr"}];},2800);' +
    "setTimeout(()=>opts&&opts.events&&opts.events.onReady&&opts.events.onReady({target:this}),350);" +
    "window.__mockPlayer=this;window.__capState=()=>({active, tracks: tracks.length});};" +
    "if(window.onYTReady)window.onYTReady();" +
    "if(window.onYouTubeIframeAPIReady)window.onYouTubeIframeAPIReady();";
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET3,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + LONG_LESSON);
  await pg.waitForTimeout(1500);
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(8000);
  const capLate = await pg.evaluate(() => window.__capState?.());
  check(
    "[fix3] captions: track turns on once the list arrives after playback starts",
    // The site defaults to Arabic, so the Arabic track is picked first.
    capLate && capLate.active && capLate.active.languageCode === "ar",
    JSON.stringify(capLate),
  );
  await pg.context().close();

  // fix4: the track list alone is NOT reliable. On VLKRl6DmzaU the list
  // stayed empty through 35s of real playback even though YouTube lists
  // an Arabic auto-generated track, fix3 then showed the "no captions"
  // notice wrongly. This mock never fills the list, but setOption by
  // language code DOES activate (the real player's documented behaviour);
  // the app must end with an active track and NO notice.
  const YT_WIDGET4_DIRECT =
    "window.YT.PlayerState={UNSTARTED:-1,ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5};" +
    "window.YT.Player=function(el,opts){let t=0;let active=null;" +
    "const timer=setInterval(()=>{t+=1;},1000);" +
    "this.getCurrentTime=()=>t;this.getPlayerState=()=>1;" +
    "this.seekTo=(s)=>{t=s;};this.playVideo=()=>{};this.pauseVideo=()=>{};" +
    "this.destroy=()=>clearInterval(timer);" +
    "this.loadModule=()=>{};" +
    'this.setOption=(m,k,v)=>{if(m==="captions"&&k==="track"&&(v.languageCode==="ar"||v.languageCode==="en"))active={languageCode:v.languageCode};};' +
    'this.getOption=(m,k)=>{if(m==="captions"&&k==="tracklist")return [];if(m==="captions"&&k==="track")return active;return null;};' +
    "setTimeout(()=>opts&&opts.events&&opts.events.onStateChange&&opts.events.onStateChange({data:1}),300);" +
    "setTimeout(()=>opts&&opts.events&&opts.events.onReady&&opts.events.onReady({target:this}),350);" +
    "window.__mockPlayer=this;window.__capState=()=>({active});};" +
    "if(window.onYTReady)window.onYTReady();" +
    "if(window.onYouTubeIframeAPIReady)window.onYouTubeIframeAPIReady();";
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET4_DIRECT,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + LONG_LESSON);
  await pg.waitForTimeout(1500);
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(8000);
  const capDirect = await pg.evaluate(() => ({
    state: window.__capState?.(),
    notice: (() => {
      const n = document.querySelector("#notice");
      return n ? { hidden: n.hidden, text: n.textContent.trim().slice(0, 60) } : null;
    })(),
  }));
  check(
    "[fix4] captions: direct setOption activates a track even when the track list never fills",
    // The site defaults to Arabic, so the Arabic track is picked first.
    capDirect.state &&
      capDirect.state.active &&
      capDirect.state.active.languageCode === "ar" &&
      capDirect.notice &&
      capDirect.notice.hidden,
    JSON.stringify(capDirect),
  );
  await pg.context().close();

  // fix3: a lesson with no captions in any language must say so plainly.
  // Same mock, but the track list never fills; after playback starts the
  // page shows the "Captions are not available" notice under the player.
  const YT_WIDGET3_NONE =
    "window.YT.PlayerState={UNSTARTED:-1,ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5};" +
    "window.YT.Player=function(el,opts){let t=0;" +
    "const timer=setInterval(()=>{t+=1;},1000);" +
    "this.getCurrentTime=()=>t;this.getPlayerState=()=>1;" +
    "this.seekTo=(s)=>{t=s;};this.playVideo=()=>{};this.pauseVideo=()=>{};" +
    "this.destroy=()=>clearInterval(timer);" +
    "this.loadModule=()=>{};" +
    'this.setOption=()=>{};' +
    'this.getOption=(m,k)=>{if(m==="captions"&&(k==="tracklist"||k==="track"))return m==="captions"&&k==="tracklist"?[]:null;return null;};' +
    "setTimeout(()=>opts&&opts.events&&opts.events.onStateChange&&opts.events.onStateChange({data:1}),300);" +
    "setTimeout(()=>opts&&opts.events&&opts.events.onReady&&opts.events.onReady({target:this}),350);" +
    "window.__mockPlayer=this;};" +
    "if(window.onYTReady)window.onYTReady();" +
    "if(window.onYouTubeIframeAPIReady)window.onYouTubeIframeAPIReady();";
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET3_NONE,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + LONG_LESSON);
  await pg.waitForTimeout(1500);
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(11000);
  const capNone = await pg.evaluate(() => {
    const n = document.querySelector("#notice");
    return n
      ? { hidden: n.hidden, text: n.textContent.trim().slice(0, 80) }
      : null;
  });
  check(
    "[fix3] captions: no tracks at all shows the plain no-captions notice",
    // The site defaults to Arabic, so the notice reads in Arabic.
    capNone &&
      !capNone.hidden &&
      (capNone.text.includes("الترجمة غير متاحة") ||
        capNone.text.includes("Captions are not available")),
    JSON.stringify(capNone),
  );
  await pg.context().close();

  // fix5: the stale "no captions" notice. VLKRl6DmzaU HAS Arabic + English
  // subtitle entries in the catalog, and YouTube lists an Arabic
  // auto-generated track for it, but in real playback the track list
  // stays empty and getOption never reports an active track, so the old
  // detector concluded "none" and showed the notice while captions were
  // visibly on. Same no-track mock as the [fix3] none test, but on a
  // lesson the catalog says HAS captions: no notice must ever show, and
  // the state must stay unknown, not "none".
  const CAP_LESSON = "VLKRl6DmzaU"; // ar+en subtitle entries in the catalog
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET3_NONE,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + CAP_LESSON);
  await pg.waitForTimeout(1500);
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(11000);
  const capStale = await pg.evaluate(() => {
    const n = document.querySelector("#notice");
    return n
      ? { hidden: n.hidden, text: n.textContent.trim().slice(0, 80) }
      : null;
  });
  check(
    "[fix5] captions: lesson the catalog says has captions never shows the no-captions notice",
    capStale && capStale.hidden,
    JSON.stringify(capStale),
  );
  await pg.context().close();

  // fix5: the "Text of the lesson" note follows the caption state even
  // when the state settles after the panel opens. Same direct-activation
  // mock as [fix4], but PLAYING arrives late (3s) so the panel first
  // shows the generic note; once the track activates the note must say
  // subtitles are on in the player above.
  const YT_WIDGET5_TX =
    "window.YT.PlayerState={UNSTARTED:-1,ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3,CUED:5};" +
    "window.YT.Player=function(el,opts){let t=0;let active=null;" +
    "const timer=setInterval(()=>{t+=1;},1000);" +
    "this.getCurrentTime=()=>t;this.getPlayerState=()=>1;" +
    "this.seekTo=(s)=>{t=s;};this.playVideo=()=>{};this.pauseVideo=()=>{};" +
    "this.destroy=()=>clearInterval(timer);" +
    "this.loadModule=()=>{};" +
    'this.setOption=(m,k,v)=>{if(m==="captions"&&k==="track"&&(v.languageCode==="ar"||v.languageCode==="en"))active={languageCode:v.languageCode};};' +
    'this.getOption=(m,k)=>{if(m==="captions"&&k==="tracklist")return [];if(m==="captions"&&k==="track")return active;return null;};' +
    "setTimeout(()=>opts&&opts.events&&opts.events.onStateChange&&opts.events.onStateChange({data:1}),3000);" +
    "setTimeout(()=>opts&&opts.events&&opts.events.onReady&&opts.events.onReady({target:this}),350);" +
    "window.__mockPlayer=this;window.__capState=()=>({active});};" +
    "if(window.onYTReady)window.onYTReady();" +
    "if(window.onYouTubeIframeAPIReady)window.onYouTubeIframeAPIReady();";
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET5_TX,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + CAP_LESSON);
  await pg.waitForTimeout(3000);
  const txBefore = await pg.evaluate(() =>
    document.querySelector("#txBody")?.textContent?.trim(),
  );
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(8000);
  const txAfter = await pg.evaluate(() =>
    document.querySelector("#txBody")?.textContent?.trim(),
  );
  check(
    "[fix5] transcript note updates to subtitles-on once the track activates",
    !!txBefore &&
      txBefore.startsWith("النص الكامل") &&
      !txBefore.includes("الترجمة مفعّلة") &&
      !!txAfter &&
      txAfter.includes("الترجمة مفعّلة"),
    JSON.stringify({
      before: txBefore && txBefore.slice(0, 60),
      after: txAfter && txAfter.slice(0, 80),
    }),
  );
  await pg.context().close();

  // fix6: the "Text of the lesson" note when getOption NEVER reports a
  // track. Same no-track mock as [fix3]/[fix5] (track list always empty,
  // getOption track always null) on VLKRl6DmzaU, which the catalog says
  // HAS captions. In real playback the embed turns captions on by
  // default and Arabic captions are visibly on the frame, but the old
  // code left the state unknown forever, so the note stayed on the
  // generic "turn them on" wording. After 8s of playback the note must
  // read the subtitles-on wording.
  pg = await page(browser);
  await pg.context().route("**/iframe_api", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_LOADER,
    }),
  );
  await pg.context().route("**/www-widgetapi.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: YT_WIDGET3_NONE,
    }),
  );
  await pg.goto(G + "/?splash=0#/lesson/" + CAP_LESSON);
  await pg.waitForTimeout(3000);
  const tx6Before = await pg.evaluate(() =>
    document.querySelector("#txBody")?.textContent?.trim(),
  );
  await pg.evaluate(() =>
    document.querySelector('[data-mode="yt"]')?.click(),
  );
  await pg.waitForTimeout(11000);
  const tx6After = await pg.evaluate(() =>
    document.querySelector("#txBody")?.textContent?.trim(),
  );
  check(
    "[fix6] transcript note reads subtitles-on when captions render but getOption never reports a track",
    !!tx6Before &&
      tx6Before.startsWith("النص الكامل") &&
      !tx6Before.includes("الترجمة مفعّلة") &&
      !!tx6After &&
      tx6After.includes("الترجمة مفعّلة"),
    JSON.stringify({
      before: tx6Before && tx6Before.slice(0, 60),
      after: tx6After && tx6After.slice(0, 80),
    }),
  );
  await pg.context().close();

  // ---------- Reciter rotation (Dec 1 2026; Hassan Saleh added Dec 2) ----------
  // Ta Ha 20:114 rotates Minshawi, Abdul Basit, Husary, Mustafa,
  // Hassan Saleh across document opens. Selection advances once per
  // open (stored next index in localStorage); Enter and sign-in
  // consume it without double steps.
  const REC_FILES = [
    "Preview/assets/recitation-minshawi.mp3",
    "Preview/assets/recitation-abdulbasit.mp3",
    "Preview/assets/recitation-husary.mp3",
    "Preview/assets/recitation-mustafa.mp3",
    "Preview/assets/recitation-hassansaleh.mp3",
  ];
  const REC_DUR = [
    [18, 20],
    [21, 23],
    [29, 31],
    [15, 18],
    [22, 25],
  ];
  const recState = (p) =>
    p.evaluate(() => {
      const a = document.querySelector("#recAudio");
      return {
        src: a.getAttribute("src"),
        paused: a.paused,
        t: +a.currentTime.toFixed(2),
        dur: +(a.duration || 0).toFixed(1),
        status: document.querySelector("#recStatus").textContent,
        next: localStorage.getItem("archive-v5-reciter"),
        splashHidden: document.querySelector("#splash").hidden,
      };
    });
  const recOk = (s, i) =>
    s.src === REC_FILES[i] &&
    !s.paused &&
    s.t > 0.3 &&
    s.dur > REC_DUR[i][0] &&
    s.dur < REC_DUR[i][1];

  // Audio metadata/playback start lag under load outruns the fixed
  // sleeps below; wait for the playing state the assertions require.
  // Assertions unchanged.
  const waitRecPlaying = (p) =>
    p
      .waitForFunction(
        () => {
          const a = document.querySelector("#recAudio");
          return a && !a.paused && a.currentTime > 0.3 && a.duration > 0;
        },
        null,
        { timeout: 120000 },
      )
      .catch(() => {});

  // Five real opens in one persistent context cycle the first four;
  // the sequence below continues through Hassan Saleh and wraps.
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(2500);
  await waitRecPlaying(pg);
  const rc1 = await recState(pg);
  check(
    "[rec] first open enters with Minshawi, stored next is 1",
    recOk(rc1, 0) && rc1.next === "1" && rc1.status.includes("المنشاوي"),
    JSON.stringify(rc1),
  );
  // Replay, end, and language switches keep the selected reciter.
  await pg.click("#recReplay");
  await pg.waitForTimeout(900);
  const rc1b = await recState(pg);
  await pg.evaluate(() => {
    const a = document.querySelector("#recAudio");
    a.currentTime = a.duration - 0.3;
  });
  await pg.waitForTimeout(1500);
  const rc1c = await recState(pg);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  await pg.waitForTimeout(600);
  const rc1d = await recState(pg);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=ar]").click(),
  );
  await pg.waitForTimeout(600);
  const rc1e = await recState(pg);
  check(
    "[rec] replay and track end keep Minshawi; status names him in EN then AR",
    rc1b.src === REC_FILES[0] &&
      rc1c.src === REC_FILES[0] &&
      rc1c.paused &&
      rc1d.status.includes("Mohamed Siddiq El-Minshawi") &&
      rc1d.status.includes("Ta Ha 20:114") &&
      rc1e.status.includes("محمد صديق المنشاوي"),
    JSON.stringify({ rc1b, rc1c, rc1d, rc1e }),
  );
  // Same-session revisit (a ?splash=1 reload would replay the opening):
  // opening skipped, selection advanced, play works.
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(1200);
  const rc2pre = await recState(pg);
  await pg.click("#recPlay");
  await pg.waitForTimeout(1800);
  await waitRecPlaying(pg);
  const rc2 = await recState(pg);
  check(
    "[rec] same-session reload advances to Abdul Basit (ready status names him, play plays him)",
    rc2pre.splashHidden &&
      rc2pre.status.includes("عبد الباسط عبد الصمد") &&
      recOk(rc2, 1) &&
      rc2.next === "2",
    JSON.stringify({ rc2pre, rc2 }),
  );
  // A new tab is a fresh visit: opening shows, Enter plays Husary.
  const rtab = await pg.context().newPage();
  await rtab.goto(G + "/");
  await rtab.waitForTimeout(1200);
  await rtab.click("#enterBtn");
  await rtab.waitForTimeout(2500);
  await waitRecPlaying(rtab);
  const rc3 = await recState(rtab);
  check(
    "[rec] new tab open advances to Husary",
    recOk(rc3, 2) && rc3.next === "3" && rc3.status.includes("الحصري"),
    JSON.stringify(rc3),
  );
  await rtab.reload();
  await rtab.waitForTimeout(1200);
  await rtab.click("#recPlay");
  await rtab.waitForTimeout(1800);
  await waitRecPlaying(rtab);
  const rc4 = await recState(rtab);
  await rtab.reload();
  await rtab.waitForTimeout(1200);
  await rtab.click("#recPlay");
  await rtab.waitForTimeout(1800);
  await waitRecPlaying(rtab);
  const rc5 = await recState(rtab);
  await rtab.reload();
  await rtab.waitForTimeout(1200);
  await rtab.click("#recPlay");
  await rtab.waitForTimeout(1800);
  await waitRecPlaying(rtab);
  const rc6 = await recState(rtab);
  check(
    "[rec] rotation continues to Mustafa, then Hassan Saleh, then wraps to Minshawi",
    recOk(rc4, 3) &&
      rc4.next === "4" &&
      rc4.status.includes("مصطفى إسماعيل") &&
      recOk(rc5, 4) &&
      rc5.next === "0" &&
      rc5.status.includes("حسن صالح") &&
      recOk(rc6, 0) &&
      rc6.next === "1",
    JSON.stringify({ rc4, rc5, rc6 }),
  );
  await pg.context().close();

  // Escape enters silently and does not consume an extra step.
  pg = await page(browser);
  await pg.goto(G + "/");
  await pg.waitForTimeout(900);
  await pg.keyboard.press("Escape");
  await pg.waitForTimeout(700);
  const rcEsc = await recState(pg);
  check(
    "[rec] Escape enters silently (no playback, selection still Minshawi)",
    rcEsc.splashHidden && rcEsc.paused && rcEsc.next === "1",
    JSON.stringify(rcEsc),
  );
  await pg.context().close();

  // Sign-in consumes the open's selection once; sign-out reload advances once.
  pg = await page(browser);
  await fakeAuth(pg, 200, {
    access_token: "rec-token",
    refresh_token: "rec-refresh",
    expires_in: 3600,
    user: { id: "u-rec" },
  });
  await pg.goto(G + "/");
  await pg.click("#signupLink");
  await pg.click("#lgModeToggle");
  await pg.fill("#lgEmail", "reader@example.com");
  await pg.fill("#lgPass", "secret-pass");
  await pg.click("#lgSubmit");
  await pg.waitForFunction(() => document.querySelector("#splash").hidden, null, {
    timeout: 5000,
  });
  await pg.waitForTimeout(2000);
  await waitRecPlaying(pg);
  const rcSi = await recState(pg);
  await Promise.all([pg.waitForNavigation(), pg.click(".acct-chip button")]);
  await pg.waitForTimeout(900);
  await pg.click("#signupLink");
  await pg.click("#lgModeToggle");
  await pg.fill("#lgEmail", "reader@example.com");
  await pg.fill("#lgPass", "secret-pass");
  await pg.click("#lgSubmit");
  await pg.waitForFunction(() => document.querySelector("#splash").hidden, null, {
    timeout: 5000,
  });
  await pg.waitForTimeout(2000);
  await waitRecPlaying(pg);
  const rcSi2 = await recState(pg);
  check(
    "[rec] sign-in consumes one selection (Minshawi); sign-out + sign-in lands on Abdul Basit, no double step",
    recOk(rcSi, 0) && rcSi.next === "1" && recOk(rcSi2, 1) && rcSi2.next === "2",
    JSON.stringify({ rcSi, rcSi2 }),
  );
  await pg.context().close();

  // A failed sign-in advances nothing.
  pg = await page(browser);
  await fakeAuth(pg, 400, { error: "invalid_grant" });
  await pg.goto(G + "/");
  await pg.click("#signupLink");
  await pg.click("#lgModeToggle");
  await pg.fill("#lgEmail", "reader@example.com");
  await pg.fill("#lgPass", "wrong-pass");
  await pg.click("#lgSubmit");
  await pg.waitForTimeout(1200);
  const rcFail = await recState(pg);
  await pg.click("#lgBack");
  await pg.click("#enterBtn");
  await pg.waitForTimeout(2000);
  await waitRecPlaying(pg);
  const rcFail2 = await recState(pg);
  check(
    "[rec] failed sign-in advances nothing; guest entry still plays Minshawi",
    !rcFail.splashHidden &&
      rcFail.next === "1" &&
      recOk(rcFail2, 0),
    JSON.stringify({ rcFail, rcFail2 }),
  );
  await pg.context().close();

  // A silent token refresh advances nothing beyond the open itself.
  pg = await page(browser);
  const rcCalls = await fakeAuth(pg, 200, {
    access_token: "rec-token-2",
    refresh_token: "rec-refresh-2",
    expires_in: 3600,
    token_type: "bearer",
  });
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, {
    "archive-v5-account": ACC({ expires_at: 1000 }),
    "archive-v5-reciter": 2,
  });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/home");
  await pg.waitForTimeout(1500);
  await pg.click("#recPlay");
  await pg.waitForTimeout(1800);
  await waitRecPlaying(pg);
  const rcRef = await recState(pg);
  check(
    "[rec] silent refresh adds no step: open consumed stored 2 (Husary), stored next stays 3",
    rcCalls.some((c) => /grant_type=refresh_token$/.test(c.url)) &&
      recOk(rcRef, 2) &&
      rcRef.next === "3",
    JSON.stringify({ rcRef, calls: rcCalls.map((c) => c.url) }),
  );
  await pg.context().close();

  // Invalid stored index and denied storage both fall back to Minshawi.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, { "archive-v5-reciter": "junk" });
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(2000);
  await waitRecPlaying(pg);
  const rcInv = await recState(pg);
  check(
    "[rec] invalid stored reciter index falls back to Minshawi without crashing",
    recOk(rcInv, 0),
    JSON.stringify(rcInv),
  );
  await pg.context().close();
  pg = await page(browser);
  await pg.addInitScript(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === "archive-v5-reciter") throw new Error("denied");
      return orig.call(this, k, v);
    };
  });
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(2000);
  await waitRecPlaying(pg);
  const rcDen = await recState(pg);
  check(
    "[rec] denied reciter storage still plays Minshawi (persistence best-effort)",
    recOk(rcDen, 0),
    JSON.stringify(rcDen),
  );
  await pg.context().close();

  // A blocked play attempt shows the blocked note; the next click plays.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(900);
  await pg.evaluate(() => {
    window.__origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      return Promise.reject(new Error("blocked"));
    };
  });
  await pg.click("#recPlay");
  await pg.waitForTimeout(500);
  const rcBlk = await recState(pg);
  await pg.evaluate(() => {
    HTMLMediaElement.prototype.play = window.__origPlay;
  });
  await pg.click("#recPlay");
  await pg.waitForTimeout(1800);
  await waitRecPlaying(pg);
  const rcBlk2 = await recState(pg);
  check(
    "[rec] blocked play shows the blocked note; explicit play then plays Minshawi",
    rcBlk.paused &&
      rcBlk.status === "لم يبدأ التشغيل. اضغط تشغيل مرة أخرى." &&
      recOk(rcBlk2, 0),
    JSON.stringify({ rcBlk, rcBlk2 }),
  );
  await pg.context().close();

  // ---------- Recitation volume (Dec 1 2026) ----------
  // The recitation opens quiet at 20% so a shared link never starts
  // loud. The slider raises it and that choice persists under the v5
  // key; loud-era values under the old v2 key are ignored; a stored
  // value that is not a number in [0,1] falls back to 0.2 (assigning
  // NaN or an out-of-range number to a.volume throws). Mute persists
  // under its own untouched key.
  const volState = (p) =>
    p.evaluate(() => {
      const a = document.querySelector("#recAudio");
      return {
        vol: a.volume,
        muted: a.muted,
        paused: a.paused,
        t: +a.currentTime.toFixed(2),
        slider: document.querySelector("#recVol").value,
        stored: localStorage.getItem("archive-v5-rec-vol"),
        storedMute: localStorage.getItem("archive-v2-rec-mute"),
      };
    });
  const volOk = (s, v) =>
    Math.abs(s.vol - v) < 0.001 &&
    Math.abs(parseFloat(s.slider) - v) < 0.001 &&
    !s.paused &&
    s.t > 0.3;
  // Poll for the expected player state instead of assuming a fixed
  // wait is enough: under VM load playback can start seconds late,
  // and a single early read flakes. The assertions stay the same;
  // a state that never arrives still fails, with the last read as
  // the detail.
  const volWait = async (p, pred, ms = 20000) => {
    const t0 = Date.now();
    let s = await volState(p);
    while (!pred(s) && Date.now() - t0 < ms) {
      await p.waitForTimeout(250);
      s = await volState(p);
    }
    return s;
  };

  // A fresh open plays at 20% with the slider showing 0.2.
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  const vl1 = await volWait(pg, (s) => volOk(s, 0.2));
  check(
    "[vol] fresh open plays at 20% volume, slider at 0.2",
    volOk(vl1, 0.2) && !vl1.muted,
    JSON.stringify(vl1),
  );
  // Raising the slider stores the choice; the next open keeps it.
  // A real drag fires many input events; re-dispatch a bounded
  // number of times while polling, so a dispatch lost to a busy
  // renderer under load does not flake the check. If the app truly
  // never stored, every dispatch misses and the check still fails.
  let vl2 = null;
  for (let i = 0; i < 4 && !(vl2 && vl2.stored === "0.65"); i++) {
    await pg.evaluate(() => {
      const el = document.querySelector("#recVol");
      el.value = "0.65";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    vl2 = await volWait(
      pg,
      (s) => s.stored === "0.65" && volOk(s, 0.65),
      4000,
    );
  }
  await pg.goto(G + "/?splash=0#/home");
  await pg.waitForTimeout(1200);
  await pg.click("#recPlay");
  const vl3 = await volWait(pg, (s) => volOk(s, 0.65));
  check(
    "[vol] raising the slider to 65% sticks across opens",
    volOk(vl2, 0.65) && vl2.stored === "0.65" && volOk(vl3, 0.65),
    JSON.stringify({ vl2, vl3 }),
  );
  await pg.context().close();

  // Seed tests write storage before the first navigation (an init
  // script), modelling a returning visitor whose storage already
  // holds the value. Seeding between two gotos races the second
  // document's init under load; the init script cannot race.
  const seedFirst = (p, items) =>
    p.addInitScript((o) => {
      for (const [k, v] of Object.entries(o))
        localStorage.setItem(k, JSON.stringify(v));
    }, items);

  // A loud-era volume under the old v2 key no longer applies.
  pg = await page(browser);
  await seedFirst(pg, { "archive-v2-rec-vol": 0.9 });
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  const vl4 = await volWait(pg, (s) => volOk(s, 0.2));
  check(
    "[vol] loud-era stored volume (old key 0.9) is ignored; opens at 20%",
    volOk(vl4, 0.2),
    JSON.stringify(vl4),
  );
  await pg.context().close();

  // Invalid stored volumes fall back to 20% without breaking playback.
  pg = await page(browser);
  await seedFirst(pg, { "archive-v5-rec-vol": "junk" });
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  const vl5 = await volWait(pg, (s) => volOk(s, 0.2));
  check(
    "[vol] junk stored volume falls back to 20% and still plays",
    volOk(vl5, 0.2),
    JSON.stringify(vl5),
  );
  await pg.context().close();
  pg = await page(browser);
  await seedFirst(pg, { "archive-v5-rec-vol": 2 });
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  const vl6 = await volWait(pg, (s) => volOk(s, 0.2));
  check(
    "[vol] out-of-range stored volume (2) falls back to 20%, not full volume",
    volOk(vl6, 0.2),
    JSON.stringify(vl6),
  );
  await pg.context().close();

  // A stored mute still applies, over the quiet 20% level.
  pg = await page(browser);
  await seedFirst(pg, { "archive-v2-rec-mute": true });
  await pg.goto(G + "/?splash=1");
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  const vl7 = await volWait(pg, (s) => s.muted && volOk(s, 0.2));
  await pg.click("#recMute");
  const vl8 = await volWait(
    pg,
    (s) => !s.muted && s.storedMute === "false" && volOk(s, 0.2),
  );
  check(
    "[vol] stored mute still applies at 20%; unmute keeps 20% and stores false",
    volOk(vl7, 0.2) && vl7.muted && volOk(vl8, 0.2) && !vl8.muted &&
      vl8.storedMute === "false",
    JSON.stringify({ vl7, vl8 }),
  );
  await pg.context().close();

  // ---------- Share: series, lessons, books (Dec 2 2026) ----------
  // Every series and lesson can be shared to anything: the device
  // share sheet where the browser offers one, a dialog with direct
  // app links plus a copyable URL everywhere else. Shared links are
  // clean deep links that land on the exact series or lesson.
  const CATD = (() => {
    const t = fs.readFileSync(
      path.join(__dirname, "..", "audit", "catalog-reconciled.js"),
      "utf8",
    );
    const d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    return { ...d, byId: Object.fromEntries(d.videos.map((v) => [v.id, v])) };
  })();
  const shPl = CATD.playlists.find((p) => p.titleEn && p.items.length >= 3);
  const shLesson = CATD.byId[shPl.items[1].id];
  const shLoose = CATD.videos.find((v) => !v.playlistIds.length);
  const shMulti = CATD.videos.find((v) => v.playlistIds.length > 1);
  const shBooksText = fs.readFileSync(
    path.join(__dirname, "..", "books", "books-data.js"),
    "utf8",
  );
  const shBookRaw = (shBooksText.match(/"id":\s*"(book-[^"]+)"/) || [])[1];
  // The build maps books-data ids book-01 to the route id b01
  // (build.py books_literal), so the test must use the route id.
  const shBookId = "b" + shBookRaw.slice(5);
  const shBook = JSON.parse(
    shBooksText.slice(shBooksText.indexOf("{"), shBooksText.lastIndexOf("}") + 1),
  ).books.find((b) => b.id === shBookRaw);
  // Every video carries an English title today; the one held
  // (untranslated) title in the catalog is a series.
  const shHeldPl = CATD.playlists.find((p) => !p.titleEn);
  const stubShare = (p) =>
    p.evaluate(() => {
      window.__shared = [];
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: (d) => {
          window.__shared.push(d);
          return Promise.resolve();
        },
      });
      Object.defineProperty(navigator, "canShare", {
        configurable: true,
        value: () => true,
      });
    });
  const readShared = (p) => p.evaluate(() => window.__shared || []);
  // A page served through a custom route, for the checks that need
  // the document itself changed: opts.html rewrites the served
  // archive.html (catalog injection), opts.strip rewrites request
  // paths (nested deployment). Everything else relays to the test
  // server exactly like page() above.
  const shareRawPage = async (opts) => {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const p = wrapGoto(await ctx.newPage());
    ctx.on("page", wrapGoto);
    p.setDefaultNavigationTimeout(240000);
    p.setDefaultTimeout(240000);
    await p.route("**/*", async (route) => {
      const r = route.request(),
        u = new URL(r.url());
      if (u.origin !== G) return route.abort();
      const path =
        opts && opts.strip
          ? u.pathname.replace(opts.strip, "") || "/"
          : u.pathname;
      const res = await fetch(RELAY + path + u.search, {
        method: r.method(),
        headers: r.headers().range ? { range: r.headers().range } : {},
      });
      let body =
        r.method() === "HEAD" ? "" : Buffer.from(await res.arrayBuffer());
      const headers = Object.fromEntries(res.headers);
      if (opts && opts.html && path === "/" && body) {
        body = Buffer.from(opts.html(body.toString("utf8")), "utf8");
        delete headers["content-length"];
      }
      await route.fulfill({ status: res.status, headers, body });
    });
    return p;
  };
  const plHash = "#/playlist/" + encodeURIComponent(shPl.id);
  const lsHash =
    "#/lesson/" +
    encodeURIComponent(shLesson.id) +
    "?pl=" +
    encodeURIComponent(shPl.id);

  // Series page, Arabic: the labeled button shares the series deep
  // link with the Arabic title through the device share sheet.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  const shBtnAr = await pg.evaluate(() => {
    const b = document.querySelector('#v-playlist [data-share="series"]');
    return b ? b.textContent.trim() : "";
  });
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  const sh1 = await readShared(pg);
  check(
    "[share] series page (AR) shares its deep link with the Arabic title",
    shBtnAr.includes("مشاركة") &&
      sh1.length === 1 &&
      sh1[0].url.endsWith(plHash) &&
      sh1[0].title === shPl.title &&
      sh1[0].text.includes(shPl.title),
    JSON.stringify({ shBtnAr, sh1 }),
  );

  // Lesson page, English after a language switch: the payload follows
  // the site language, keeps the series context, and carries no
  // resume/caption params.
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(900);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  await pg.waitForTimeout(600);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const sh2 = await readShared(pg);
  check(
    "[share] lesson page (EN) shares lesson+series deep link with the English title, no extra params",
    sh2.length === 1 &&
      sh2[0].url.endsWith(lsHash) &&
      sh2[0].title === shLesson.titleEn &&
      !/resume|tx=|cc=/.test(sh2[0].url),
    JSON.stringify(sh2),
  );

  // A lesson in several series shares the context it was opened in; a
  // loose lesson shares without any series param.
  const multiCtx = shMulti.playlistIds[1];
  await pg.goto(
    G +
      "/?splash=0#/lesson/" +
      encodeURIComponent(shMulti.id) +
      "?pl=" +
      encodeURIComponent(multiCtx),
  );
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const sh3 = await readShared(pg);
  await pg.goto(G + "/?splash=0#/lesson/" + encodeURIComponent(shLoose.id));
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const sh4 = await readShared(pg);
  check(
    "[share] multi-series lesson keeps its opened context; loose lesson shares with no series param",
    sh3.length === 1 &&
      sh3[0].url.endsWith(
        "#/lesson/" +
          encodeURIComponent(shMulti.id) +
          "?pl=" +
          encodeURIComponent(multiCtx),
      ) &&
      sh4.length === 1 &&
      sh4[0].url.endsWith("#/lesson/" + encodeURIComponent(shLoose.id)) &&
      !sh4[0].url.includes("?pl="),
    JSON.stringify({ sh3, sh4 }),
  );

  // Dismissing the share sheet is silent; any other share failure
  // opens the fallback dialog.
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () =>
        Promise.reject(new DOMException("dismissed", "AbortError")),
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const shAbort = await pg.evaluate(() => document.querySelector("#dlg").open);
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () => Promise.reject(new Error("boom")),
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const shErr = await pg.evaluate(() => document.querySelector("#dlg").open);
  check(
    "[share] dismissed sheet stays silent; a share failure opens the fallback dialog",
    shAbort === false && shErr === true,
    JSON.stringify({ shAbort, shErr }),
  );
  await pg.evaluate(() => document.querySelector("#dlg").close());

  // Fallback dialog: WhatsApp link carries the encoded URL, Copy puts
  // the exact URL on the clipboard, and a denied clipboard falls back
  // to the selected input with an honest toast either way.
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    window.__clip = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (t) => {
          window.__clip = t;
          return Promise.resolve();
        },
      },
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const shDlg = await pg.evaluate(() => {
    const dlg = document.querySelector("#dlg");
    const wa = dlg.querySelector('a[href^="https://wa.me/"]');
    const input = dlg.querySelector("#shareUrl");
    return {
      open: dlg.open,
      title: dlg.querySelector("#dlgTitle").textContent,
      wa: wa ? wa.getAttribute("href") : "",
      url: input ? input.value : "",
    };
  });
  await pg.click("#shareCopy");
  await pg.waitForTimeout(300);
  const shCopy = await pg.evaluate(() => ({
    clip: window.__clip,
    toast: document.querySelector("#toast").textContent,
  }));
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
    document.execCommand = () => false;
  });
  await pg.click("#shareCopy");
  await pg.waitForTimeout(300);
  const shCopyFail = await pg.evaluate(() => ({
    toast: document.querySelector("#toast").textContent,
    selected:
      document.querySelector("#shareUrl").selectionEnd -
      document.querySelector("#shareUrl").selectionStart,
    urlLen: document.querySelector("#shareUrl").value.length,
  }));
  check(
    "[share] fallback dialog: WhatsApp link carries the URL, copy works, denied clipboard leaves the URL selected",
    shDlg.open &&
      shDlg.title === "Share" &&
      shDlg.url.endsWith("#/lesson/" + encodeURIComponent(shLoose.id)) &&
      shDlg.wa.includes(encodeURIComponent(shDlg.url)) &&
      shCopy.clip === shDlg.url &&
      shCopy.toast === "Link copied" &&
      shCopyFail.toast === "Copy the link shown" &&
      shCopyFail.selected === shCopyFail.urlLen,
    JSON.stringify({ shDlg, shCopy, shCopyFail }),
  );

  // The other fallback destinations carry the exact encoded title,
  // text and URL, and the dialog is labelled, focused and in the
  // site language. The loose lesson may have no English title, in
  // which case its Arabic title keeps Arabic lang/dir in the dialog.
  const shDlg2 = await pg.evaluate(() => {
    const dlg = document.querySelector("#dlg");
    const q = (s) => dlg.querySelector(s);
    const wa = q('a[href^="https://wa.me/"]');
    const tg = q('a[href^="https://t.me/"]');
    const mail = q('a[href^="mailto:"]');
    const sms = q('a[href^="sms:"]');
    const input = q("#shareUrl");
    const tp = q("#dlgBody p");
    return {
      wa: wa ? wa.getAttribute("href") : "",
      waT: wa ? wa.getAttribute("target") + "/" + wa.getAttribute("rel") : "",
      tg: tg ? tg.getAttribute("href") : "",
      tgT: tg ? tg.getAttribute("target") + "/" + tg.getAttribute("rel") : "",
      mail: mail ? mail.getAttribute("href") : "",
      sms: sms ? sms.getAttribute("href") : "",
      url: input ? input.value : "",
      readonly: input ? input.readOnly : false,
      labelledby: dlg.getAttribute("aria-labelledby"),
      closeLabel: q("#dlgClose").getAttribute("aria-label"),
      bodyLang: q("#dlgBody").getAttribute("lang"),
      bodyDir: q("#dlgBody").getAttribute("dir"),
      focusId: document.activeElement ? document.activeElement.id : "",
      titleLang: tp ? tp.getAttribute("lang") : "",
      titleDir: tp ? tp.getAttribute("dir") : "",
      titleText: tp ? tp.textContent : "",
    };
  });
  const shLooseTitle = shLoose.titleEn || shLoose.title;
  const shLooseText = "Listen to this lesson: " + shLooseTitle;
  check(
    "[share] fallback Telegram, email and SMS links carry the encoded title, text and URL; dialog is labelled and focused",
    shDlg2.wa ===
      "https://wa.me/?text=" +
        encodeURIComponent(shLooseText + " " + shDlg2.url) &&
      shDlg2.waT === "_blank/noopener" &&
      shDlg2.tg ===
        "https://t.me/share/url?url=" +
          encodeURIComponent(shDlg2.url) +
          "&text=" +
          encodeURIComponent(shLooseText) &&
      shDlg2.tgT === "_blank/noopener" &&
      shDlg2.mail ===
        "mailto:?subject=" +
          encodeURIComponent(shLooseTitle) +
          "&body=" +
          encodeURIComponent(shLooseText + " " + shDlg2.url) &&
      shDlg2.sms ===
        "sms:?&body=" + encodeURIComponent(shLooseText + " " + shDlg2.url) &&
      shDlg2.readonly &&
      shDlg2.labelledby === "dlgTitle" &&
      shDlg2.closeLabel === "Close" &&
      shDlg2.bodyLang === "en" &&
      shDlg2.bodyDir === "ltr" &&
      shDlg2.titleText === shLooseTitle &&
      shDlg2.titleLang === (shLoose.titleEn ? "en" : "ar") &&
      shDlg2.titleDir === (shLoose.titleEn ? "ltr" : "rtl") &&
      !/resume|tx=|cc=/.test(shDlg2.url + shDlg2.tg + shDlg2.mail),
    JSON.stringify(shDlg2),
  );

  // A denied clipboard still copies through the selected input when
  // the manual copy succeeds.
  await pg.evaluate(() => {
    document.execCommand = () => true;
  });
  await pg.click("#shareCopy");
  await pg.waitForTimeout(300);
  const shManual = await pg.evaluate(() => ({
    toast: document.querySelector("#toast").textContent,
    focusId: document.activeElement ? document.activeElement.id : "",
  }));
  check(
    "[share] denied clipboard copies through the selected input when manual copy succeeds",
    shManual.toast === "Link copied" && shManual.focusId === "shareUrl",
    JSON.stringify(shManual),
  );
  await pg.evaluate(() => document.querySelector("#dlg").close());

  // canShare refusing, canShare throwing, and share itself throwing
  // all open the fallback dialog instead of failing silently.
  const shCan = {};
  await pg.evaluate(() => {
    window.__shared = [];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (d) => {
        window.__shared.push(d);
        return Promise.resolve();
      },
    });
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => false,
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  shCan.falseDlg = await pg.evaluate(() => document.querySelector("#dlg").open);
  shCan.falseShared = (await readShared(pg)).length;
  await pg.evaluate(() => document.querySelector("#dlg").close());
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => {
        throw new Error("canShare boom");
      },
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  shCan.throwDlg = await pg.evaluate(() => document.querySelector("#dlg").open);
  await pg.evaluate(() => document.querySelector("#dlg").close());
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () => {
        throw new Error("share boom");
      },
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  shCan.syncDlg = await pg.evaluate(() => document.querySelector("#dlg").open);
  check(
    "[share] canShare refusal, canShare throw and share throw all open the fallback dialog",
    shCan.falseDlg && shCan.falseShared === 0 && shCan.throwDlg && shCan.syncDlg,
    JSON.stringify(shCan),
  );
  await pg.evaluate(() => document.querySelector("#dlg").close());

  // Reopening the dialog replaces its content and never stacks copy
  // handlers: one click copies exactly once, every time.
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    window.__clipN = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => {
          window.__clipN++;
          return Promise.resolve();
        },
      },
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const shReopenA = await pg.evaluate(() => ({
    url: document.querySelector("#shareUrl").value,
    title: document.querySelector("#dlgBody p").textContent,
  }));
  await pg.evaluate(() => document.querySelector("#dlg").close());
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(900);
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  const shReopenB = await pg.evaluate(() => ({
    url: document.querySelector("#shareUrl").value,
    title: document.querySelector("#dlgBody p").textContent,
    copies: document.querySelectorAll("#shareCopy").length,
    inputs: document.querySelectorAll("#shareUrl").length,
    focusId: document.activeElement ? document.activeElement.id : "",
  }));
  await pg.click("#shareCopy");
  await pg.waitForTimeout(300);
  await pg.evaluate(() => document.querySelector("#dlg").close());
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  await pg.click("#shareCopy");
  await pg.waitForTimeout(300);
  const shClipN = await pg.evaluate(() => window.__clipN);
  check(
    "[share] reopening the dialog replaces its content and copy handlers never accumulate",
    shReopenA.url.endsWith("#/lesson/" + encodeURIComponent(shLoose.id)) &&
      shReopenB.url.endsWith(plHash) &&
      shReopenB.title === (shPl.titleEn || shPl.title) &&
      shReopenB.title !== shReopenA.title &&
      shReopenB.copies === 1 &&
      shReopenB.inputs === 1 &&
      shReopenB.focusId === "shareCopy" &&
      shClipN === 2,
    JSON.stringify({ shReopenA, shReopenB, shClipN }),
  );
  await pg.evaluate(() => document.querySelector("#dlg").close());

  // A share button for a missing object does nothing harmful, an
  // unknown context is dropped, and a valid context is honoured.
  await stubShare(pg);
  const shFabric = await pg.evaluate(
    (ids) => {
      const mk = (kind, id, ctx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.share = kind;
        b.dataset.shareId = id;
        b.dataset.shareCtx = ctx;
        document.body.appendChild(b);
        b.click();
        b.remove();
      };
      mk("lesson", "missing-lesson-id", "");
      mk("bogus", ids.lesson, "");
      mk("lesson", ids.multi, "not-a-series");
      mk("lesson", ids.multi, ids.ctx);
      return {
        dlgOpen: document.querySelector("#dlg").open,
        shared: window.__shared || [],
      };
    },
    { lesson: shLesson.id, multi: shMulti.id, ctx: shMulti.playlistIds[0] },
  );
  await pg.waitForTimeout(300);
  check(
    "[share] missing object shares nothing; unknown context drops, valid context is honoured",
    !shFabric.dlgOpen &&
      shFabric.shared.length === 2 &&
      shFabric.shared[0].url.endsWith(
        "#/lesson/" + encodeURIComponent(shMulti.id),
      ) &&
      !shFabric.shared[0].url.includes("?pl=") &&
      shFabric.shared[1].url.endsWith(
        "#/lesson/" +
          encodeURIComponent(shMulti.id) +
          "?pl=" +
          encodeURIComponent(shMulti.playlistIds[0]),
      ),
    JSON.stringify(shFabric),
  );

  // Cards share too: a series card and a lesson card carry icon share
  // buttons that produce the right links.
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(1200);
  await stubShare(pg);
  const shCard = await pg.evaluate(() => {
    const b = document.querySelector('.scard [data-share="series"]');
    return b
      ? { id: b.dataset.shareId, label: b.getAttribute("aria-label") }
      : null;
  });
  await pg.click('.scard [data-share="series"]');
  await pg.waitForTimeout(300);
  const sh5 = await readShared(pg);
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(1200);
  await stubShare(pg);
  // Capture the exact card about to be clicked (the first lesson
  // card's share button), so the payload must name that lesson,
  // not just any lesson in the series.
  const shCardLesson = await pg.evaluate(() => {
    const b = document.querySelector('#plGrid [data-share="lesson"]');
    const card = b ? b.closest(".lcard") : null;
    return b
      ? {
          id: b.dataset.shareId,
          ctx: b.dataset.shareCtx,
          cardK: card ? card.dataset.k : "",
        }
      : null;
  });
  await pg.click('#plGrid [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const sh6 = await readShared(pg);
  check(
    "[share] series and lesson cards share the right deep links",
    !!shCard &&
      shCard.label === "Share this series" &&
      sh5.length === 1 &&
      sh5[0].url.endsWith("#/playlist/" + encodeURIComponent(shCard.id)) &&
      !!shCardLesson &&
      shCardLesson.id === shCardLesson.cardK &&
      shCardLesson.ctx === shPl.id &&
      sh6.length === 1 &&
      sh6[0].url.endsWith(
        "#/lesson/" +
          encodeURIComponent(shCardLesson.id) +
          "?pl=" +
          encodeURIComponent(shPl.id),
      ),
    JSON.stringify({ shCard, sh5, shCardLesson, sh6 }),
  );

  // Books ride the same helper: the book page shares its deep link
  // with the shown book title in the payload.
  await pg.goto(G + "/?splash=0#/book/" + shBookId);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-book [data-share="book"]');
  await pg.waitForTimeout(300);
  const sh7 = await readShared(pg);
  const shBookTitle = shBook.title_en || shBook.title_ar;
  check(
    "[share] book page shares its deep link with the shown title",
    sh7.length === 1 &&
      sh7[0].url.endsWith("#/book/" + shBookId) &&
      sh7[0].title === shBookTitle &&
      sh7[0].text.includes(shBookTitle),
    JSON.stringify({ sh7, shBookTitle }),
  );

  // Arabic labels: card share buttons name what they share in
  // Arabic, and the English lesson-card label follows the switch.
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=ar]").click(),
  );
  await pg.waitForTimeout(600);
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(1200);
  const shLabelsAr = await pg.evaluate(() => {
    const s = document.querySelector('.scard [data-share="series"]');
    return { series: s ? s.getAttribute("aria-label") : "" };
  });
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(1200);
  const shLessonLabelAr = await pg.evaluate(() => {
    const b = document.querySelector('#plGrid [data-share="lesson"]');
    return b ? b.getAttribute("aria-label") : "";
  });
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  await pg.waitForTimeout(600);
  const shLessonLabelEn = await pg.evaluate(() => {
    const b = document.querySelector('#plGrid [data-share="lesson"]');
    return b ? b.getAttribute("aria-label") : "";
  });
  check(
    "[share] card share buttons carry Arabic labels in Arabic and English labels after the switch",
    shLabelsAr.series === "شارك هذه السلسلة" &&
      shLessonLabelAr === "شارك هذا الدرس" &&
      shLessonLabelEn === "Share this lesson",
    JSON.stringify({ shLabelsAr, shLessonLabelAr, shLessonLabelEn }),
  );

  // A series with no English title keeps its Arabic title, with
  // Arabic lang/dir, in the English fallback dialog.
  await pg.goto(
    G + "/?splash=0#/playlist/" + encodeURIComponent(shHeldPl.id),
  );
  await pg.waitForTimeout(900);
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  const shHeldDlg = await pg.evaluate(() => {
    const tp = document.querySelector("#dlgBody p");
    return {
      text: tp ? tp.textContent : "",
      lang: tp ? tp.getAttribute("lang") : "",
      dir: tp ? tp.getAttribute("dir") : "",
    };
  });
  check(
    "[share] untranslated series title stays Arabic with Arabic lang and dir in the English dialog",
    shHeldDlg.text === shHeldPl.title &&
      shHeldDlg.lang === "ar" &&
      shHeldDlg.dir === "rtl",
    JSON.stringify(shHeldDlg),
  );
  await pg.evaluate(() => document.querySelector("#dlg").close());
  await pg.context().close();

  // A cold shared link, taken from a real share payload: the payload
  // keeps the deployment path with no test query params, and a fresh
  // visitor opening it sees the opening first, then lands on the
  // exact lesson with its series context after guest entry.
  pg = await page(browser);
  await pg.goto(G + "/" + lsHash);
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(1500);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const shPayload = await readShared(pg);
  await pg.context().close();
  pg = await page(browser);
  await pg.goto(shPayload.length ? shPayload[0].url : G + "/" + lsHash);
  await pg.waitForTimeout(1200);
  const shColdPre = await pg.evaluate(
    () => !document.querySelector("#splash").hidden,
  );
  await pg.click("#enterBtn");
  await pg.waitForTimeout(1500);
  const shCold = await pg.evaluate(() => ({
    h1: document.querySelector("#v-lesson h1")
      ? document.querySelector("#v-lesson h1").textContent
      : "",
    cur: !!document.querySelector("#lsSide .cur"),
    hash: location.hash,
  }));
  check(
    "[share] cold shared lesson link lands on that lesson with its series context after guest entry",
    shPayload.length === 1 &&
      shPayload[0].url === G + "/" + lsHash &&
      shColdPre &&
      shCold.h1 === shLesson.title &&
      shCold.cur &&
      shCold.hash === lsHash,
    JSON.stringify({ shPayload, shColdPre, shCold }),
  );
  await pg.context().close();

  // Synchronous AbortError: a share() that throws AbortError
  // synchronously instead of rejecting is still a dismissal and
  // must stay silent, exactly like a rejected AbortError.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(900);
  await pg.evaluate(() => {
    window.__shareCalls = 0;
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () => {
        window.__shareCalls++;
        throw new DOMException("dismissed", "AbortError");
      },
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const shSyncAbort = await pg.evaluate(() => ({
    calls: window.__shareCalls,
    dlgOpen: document.querySelector("#dlg").open,
  }));
  check(
    "[share] synchronous AbortError stays silent (no fallback dialog)",
    shSyncAbort.calls === 1 && shSyncAbort.dlgOpen === false,
    JSON.stringify(shSyncAbort),
  );
  await pg.context().close();

  // Unusual IDs and titles (spaces, &, /, ?, both quotes, <, >)
  // through the rendered DOM: a synthetic series and lesson are
  // injected into the catalog before the app boots, so the real
  // render path builds their header, card and lesson buttons. The
  // buttons must round-trip the raw IDs through HTML attributes,
  // the payload URLs must be percent-encoded, and the dialog must
  // show the title as text, never as markup.
  const nastyPlId = 's &/"<>?x';
  const nastyId = "a b&c/d?e\"f'g<h>";
  const nastyTitle = "T <b>&\"q\" 'x'</b> &amp; end";
  const nastyPlTitle = "S <i>&\"p\"</i> end";
  const nastyPl = {
    id: nastyPlId,
    title: nastyPlTitle,
    titleEn: nastyPlTitle,
    cover: "",
    count: 1,
    items: [{ id: nastyId }],
  };
  const nastyLesson = {
    id: nastyId,
    title: nastyTitle,
    titleEn: nastyTitle,
    media: "videos/none.mp4",
    thumbnail: "",
    subtitles: [],
    playlistIds: [nastyPlId],
    categories: ["videos"],
    uploadDate: "2020-01-01",
    duration: 60,
  };
  pg = await shareRawPage({
    html: (h) =>
      h.replace(
        "</script>\n<script>const BOOKS = [",
        "</script><script>DATA.playlists.push(" +
          JSON.stringify(nastyPl) +
          ");DATA.videos.push(" +
          JSON.stringify(nastyLesson) +
          ");</script>\n<script>const BOOKS = [",
      ),
  });
  await pg.goto(G + "/?splash=0#/playlist/" + encodeURIComponent(nastyPlId));
  await pg.waitForSelector('#plGrid [data-share="lesson"]', {
    timeout: 10000,
  });
  const nastyPlDom = await pg.evaluate(
    (ids) => {
      const b = document.querySelector('#v-playlist [data-share="series"]');
      const card = document.querySelector('#plGrid [data-share="lesson"]');
      const h1 = document.querySelector("#v-playlist h1");
      return {
        injected:
          typeof DATA !== "undefined" &&
          DATA.videos.some((v) => v.id === ids.lesson) &&
          DATA.playlists.some((p) => p.id === ids.pl),
        btnId: b ? b.dataset.shareId : null,
        h1: h1 ? h1.textContent : "",
        h1Kids: h1 ? h1.childElementCount : -1,
        cardId: card ? card.dataset.shareId : null,
        cardCtx: card ? card.dataset.shareCtx : null,
      };
    },
    { lesson: nastyId, pl: nastyPlId },
  );
  await stubShare(pg);
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  await pg.click('#plGrid [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const nastyCardShares = await readShared(pg);
  await pg.goto(
    G +
      "/?splash=0#/lesson/" +
      encodeURIComponent(nastyId) +
      "?pl=" +
      encodeURIComponent(nastyPlId),
  );
  await pg.waitForSelector('#v-lesson [data-share="lesson"]', {
    timeout: 10000,
  });
  await pg.waitForTimeout(600);
  const nastyLsDom = await pg.evaluate(() => {
    const b = document.querySelector('#v-lesson [data-share="lesson"]');
    const h1 = document.querySelector("#v-lesson h1");
    return {
      btnId: b ? b.dataset.shareId : null,
      btnCtx: b ? b.dataset.shareCtx : null,
      h1: h1 ? h1.textContent : "",
      h1Kids: h1 ? h1.childElementCount : -1,
    };
  });
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const nastyLsShare = await readShared(pg);
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const nastyDlg = await pg.evaluate(() => {
    const dlg = document.querySelector("#dlg");
    const tp = dlg.querySelector("#dlgBody p");
    const input = dlg.querySelector("#shareUrl");
    const wa = dlg.querySelector('a[href^="https://wa.me/"]');
    return {
      open: dlg.open,
      title: tp ? tp.textContent : "",
      titleKids: tp ? tp.childElementCount : -1,
      injectedTags: dlg.querySelectorAll("#dlgBody b, #dlgBody i").length,
      rawMarkup: dlg.querySelector("#dlgBody").innerHTML.includes("<b>"),
      url: input ? input.value : "",
      wa: wa ? wa.getAttribute("href") : "",
    };
  });
  const nastyLsHash =
    "#/lesson/" +
    encodeURIComponent(nastyId) +
    "?pl=" +
    encodeURIComponent(nastyPlId);
  const nastyLsText = "استمع إلى هذا الدرس: " + nastyTitle;
  check(
    "[share] unusual ids/titles: rendered buttons round-trip, payload URLs percent-encoded, dialog shows title as text",
    nastyPlDom.injected &&
      nastyPlDom.btnId === nastyPlId &&
      nastyPlDom.h1 === nastyPlTitle &&
      nastyPlDom.h1Kids === 0 &&
      nastyPlDom.cardId === nastyId &&
      nastyPlDom.cardCtx === nastyPlId &&
      nastyCardShares.length === 2 &&
      nastyCardShares[0].url.endsWith(
        "#/playlist/" + encodeURIComponent(nastyPlId),
      ) &&
      nastyCardShares[0].title === nastyPlTitle &&
      nastyCardShares[0].text ===
        "استمع إلى هذه السلسلة: " + nastyPlTitle &&
      nastyCardShares[1].url.endsWith(nastyLsHash) &&
      nastyCardShares[1].title === nastyTitle &&
      nastyCardShares[1].text === nastyLsText &&
      nastyLsDom.btnId === nastyId &&
      nastyLsDom.btnCtx === nastyPlId &&
      nastyLsDom.h1 === nastyTitle &&
      nastyLsDom.h1Kids === 0 &&
      nastyLsShare.length === 1 &&
      nastyLsShare[0].url.endsWith(nastyLsHash) &&
      !nastyLsShare[0].url.includes(" ") &&
      !nastyLsShare[0].url.includes(nastyId) &&
      nastyLsShare[0].url.includes("%20") &&
      nastyLsShare[0].url.includes("%26") &&
      nastyLsShare[0].url.includes("%2F") &&
      nastyLsShare[0].url.includes("%3F") &&
      nastyLsShare[0].title === nastyTitle &&
      nastyLsShare[0].text === nastyLsText &&
      nastyDlg.open &&
      nastyDlg.title === nastyTitle &&
      nastyDlg.titleKids === 0 &&
      nastyDlg.injectedTags === 0 &&
      !nastyDlg.rawMarkup &&
      nastyDlg.url.endsWith(nastyLsHash) &&
      nastyDlg.wa ===
        "https://wa.me/?text=" +
          encodeURIComponent(nastyLsText + " " + nastyDlg.url),
    JSON.stringify({
      nastyPlDom,
      nastyCardShares,
      nastyLsDom,
      nastyLsShare,
      nastyDlg,
    }),
  );
  await pg.context().close();

  // Nested deployment path: the app is loaded under /nested/app/
  // (the harness strips that prefix before relaying to the test
  // server, so relative assets resolve under the subpath exactly
  // as they would behind a subpath deployment). The shared URL
  // must keep the full deployment path.
  pg = await shareRawPage({ strip: /^\/nested\/app/ });
  await pg.goto(G + "/nested/app/" + lsHash);
  await pg.waitForTimeout(1200);
  await pg.click("#enterBtn");
  await pg.waitForTimeout(1500);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const nestedShare = await readShared(pg);
  const nestedH1 = await pg.evaluate(() => {
    const h = document.querySelector("#v-lesson h1");
    return h ? h.textContent : "";
  });
  check(
    "[share] nested deployment path is retained in the shared URL",
    nestedH1 === shLesson.title &&
      nestedShare.length === 1 &&
      nestedShare[0].url === G + "/nested/app/" + lsHash,
    JSON.stringify({ nestedH1, nestedShare }),
  );
  await pg.context().close();

  // Incoming playback params are stripped: a lesson opened with
  // resume/tx/cc/t riding in its hash shares the clean deep link
  // (lesson + series context only).
  pg = await page(browser);
  const dirtyHash =
    "#/lesson/" +
    encodeURIComponent(shLesson.id) +
    "?pl=" +
    encodeURIComponent(shPl.id) +
    "&resume=1&tx=en&cc=en&t=123";
  await pg.goto(G + "/?splash=0" + dirtyHash);
  await pg.waitForSelector('#v-lesson [data-share="lesson"]', {
    timeout: 10000,
  });
  await pg.waitForTimeout(600);
  const dirtyIn = await pg.evaluate(() => location.hash);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const cleanShare = await readShared(pg);
  check(
    "[share] incoming resume/tx/cc/t params are stripped from the shared URL",
    dirtyIn.includes("resume=1") &&
      dirtyIn.includes("tx=en") &&
      dirtyIn.includes("cc=en") &&
      dirtyIn.includes("t=123") &&
      cleanShare.length === 1 &&
      cleanShare[0].url.endsWith(lsHash) &&
      !/resume=|tx=|cc=|[?&]t=/.test(cleanShare[0].url.split("#")[1] || ""),
    JSON.stringify({ dirtyIn, cleanShare }),
  );
  await pg.context().close();

  // Payload localization follows the language switch exactly: a
  // series and a lesson shared in Arabic, then in English after
  // switching, then in Arabic again after switching back, each
  // carry that language's exact title and share text.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  const locPlAr = await readShared(pg);
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const locLsAr = await readShared(pg);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  await pg.waitForTimeout(600);
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-playlist [data-share="series"]');
  await pg.waitForTimeout(300);
  const locPlEn = await readShared(pg);
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const locLsEn = await readShared(pg);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=ar]").click(),
  );
  await pg.waitForTimeout(600);
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(900);
  await stubShare(pg);
  await pg.click('#v-lesson [data-share="lesson"]');
  await pg.waitForTimeout(300);
  const locLsAr2 = await readShared(pg);
  check(
    "[share] payload title and text follow the language switch exactly (AR, EN, back to AR)",
    locPlAr.length === 1 &&
      locPlAr[0].title === shPl.title &&
      locPlAr[0].text === "استمع إلى هذه السلسلة: " + shPl.title &&
      locLsAr.length === 1 &&
      locLsAr[0].title === shLesson.title &&
      locLsAr[0].text === "استمع إلى هذا الدرس: " + shLesson.title &&
      locPlEn.length === 1 &&
      locPlEn[0].title === shPl.titleEn &&
      locPlEn[0].text === "Listen to this series: " + shPl.titleEn &&
      locLsEn.length === 1 &&
      locLsEn[0].title === shLesson.titleEn &&
      locLsEn[0].text === "Listen to this lesson: " + shLesson.titleEn &&
      locLsAr2.length === 1 &&
      locLsAr2[0].title === shLesson.title &&
      locLsAr2[0].text === "استمع إلى هذا الدرس: " + shLesson.title,
    JSON.stringify({ locPlAr, locLsAr, locPlEn, locLsEn, locLsAr2 }),
  );
  await pg.context().close();

  // Keyboard: Enter on the focused share button opens the dialog
  // with focus inside it; Escape closes it and focus returns to
  // the share button that opened it.
  pg = await page(browser);
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(900);
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  await pg.focus('#v-lesson [data-share="lesson"]');
  await pg.keyboard.press("Enter");
  await pg.waitForTimeout(300);
  const kbOpen = await pg.evaluate(() => ({
    open: document.querySelector("#dlg").open,
    focusId: document.activeElement ? document.activeElement.id : "",
  }));
  await pg.keyboard.press("Escape");
  await pg.waitForTimeout(300);
  const kbClosed = await pg.evaluate(() => {
    const a = document.activeElement;
    return {
      open: document.querySelector("#dlg").open,
      share: a && a.dataset ? a.dataset.share : "",
      shareId: a && a.dataset ? a.dataset.shareId : "",
    };
  });
  check(
    "[share] keyboard: Enter opens the dialog, Escape closes it and focus returns to the share button",
    kbOpen.open &&
      kbOpen.focusId === "shareCopy" &&
      !kbClosed.open &&
      kbClosed.share === "lesson" &&
      kbClosed.shareId === shLesson.id,
    JSON.stringify({ kbOpen, kbClosed }),
  );
  await pg.context().close();

  // Phone width, Arabic: share controls keep 44px targets, card
  // rows fit their cards, the share icon never overlaps the
  // language icon beside it, and nothing overflows sideways.
  pg = await page(browser, { viewport: { width: 390, height: 844 } });
  await pg.goto(G + "/?splash=0" + plHash);
  await pg.waitForTimeout(1200);
  const shMob = await pg.evaluate(() => {
    const b = document.querySelector('#v-playlist [data-share="series"]');
    const ic = document.querySelector('#plGrid [data-share="lesson"]');
    const r1 = b ? b.getBoundingClientRect() : null;
    const r2 = ic ? ic.getBoundingClientRect() : null;
    const card = [...document.querySelectorAll("#plGrid .lcard")].find(
      (c) => c.querySelector("[data-langs]") && c.querySelector("[data-share]"),
    );
    let overlap = -1;
    let rowFit = false;
    if (card) {
      const sh = card.querySelector("[data-share]").getBoundingClientRect();
      const lg = card.querySelector("[data-langs]").getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      const ox = Math.max(
        0,
        Math.min(sh.right, lg.right) - Math.max(sh.left, lg.left),
      );
      const oy = Math.max(
        0,
        Math.min(sh.bottom, lg.bottom) - Math.max(sh.top, lg.top),
      );
      overlap = ox * oy;
      rowFit = sh.left >= cr.left - 1 && sh.right <= cr.right + 1;
    }
    return {
      btnH: r1 ? Math.round(r1.height) : 0,
      btnRight: r1 ? Math.round(r1.right) : 9999,
      icW: r2 ? Math.round(r2.width) : 0,
      icH: r2 ? Math.round(r2.height) : 0,
      overlap,
      rowFit,
      overflow: document.documentElement.scrollWidth,
    };
  });
  await pg.goto(G + "/?splash=0#/library");
  await pg.waitForTimeout(1200);
  const shMobLib = await pg.evaluate(() => {
    const ic = document.querySelector('.scard [data-share="series"]');
    const r = ic ? ic.getBoundingClientRect() : null;
    return {
      icW: r ? Math.round(r.width) : 0,
      icH: r ? Math.round(r.height) : 0,
      icRight: r ? Math.round(r.right) : 9999,
      overflow: document.documentElement.scrollWidth,
    };
  });
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(1200);
  const shMobLessonAr = await pg.evaluate(() => {
    const b = document.querySelector('#v-lesson [data-share="lesson"]');
    const r = b ? b.getBoundingClientRect() : null;
    return {
      h: r ? Math.round(r.height) : 0,
      right: r ? Math.round(r.right) : 9999,
      overflow: document.documentElement.scrollWidth,
    };
  });
  check(
    "[share] 390px Arabic: share targets are 44px, rows fit, no overlap, no sideways overflow",
    shMob.btnH >= 44 &&
      shMob.btnRight <= 390 &&
      shMob.icW >= 44 &&
      shMob.icH >= 44 &&
      shMob.overlap === 0 &&
      shMob.rowFit &&
      shMob.overflow <= 391 &&
      shMobLib.icW >= 44 &&
      shMobLib.icH >= 44 &&
      shMobLib.icRight <= 390 &&
      shMobLib.overflow <= 391 &&
      shMobLessonAr.h >= 44 &&
      shMobLessonAr.right <= 390 &&
      shMobLessonAr.overflow <= 391,
    JSON.stringify({ shMob, shMobLib, shMobLessonAr }),
  );

  // Phone width, English: the lesson action row wraps without
  // clipping the share button, and the share dialog fits the
  // screen with 44px controls and a border-box URL input.
  await pg.goto(G + "/?splash=0" + lsHash);
  await pg.waitForTimeout(1200);
  await pg.evaluate(() =>
    document.querySelector("#langSeg button[data-lang=en]").click(),
  );
  await pg.waitForTimeout(600);
  await pg.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  const shMobLs = await pg.evaluate(() => {
    const b = document.querySelector('#v-lesson [data-share="lesson"]');
    const r = b ? b.getBoundingClientRect() : null;
    return {
      h: r ? Math.round(r.height) : 0,
      left: r ? Math.round(r.left) : -1,
      right: r ? Math.round(r.right) : 9999,
      overflowBefore: document.documentElement.scrollWidth,
    };
  });
  await pg.click('#v-lesson [data-share="lesson"]');
  // Wait for the dialog's opening motion to settle before measuring
  // control heights (a mid-animation rect reads short); the 44px
  // assertion below is unchanged.
  await pg
    .waitForFunction(
      () => {
        const dlg = document.querySelector("#dlg");
        if (!dlg || !dlg.open) return false;
        const btns = [...dlg.querySelectorAll(".share-opts .btn")].map((x) => x.getBoundingClientRect().height);
        const input = dlg.querySelector("#shareUrl");
        return btns.length > 0 && Math.min(...btns) >= 44 && input && input.getBoundingClientRect().height >= 44;
      },
      null,
      { timeout: 60000 },
    )
    .catch(() => {});
  const shMobDlg = await pg.evaluate(() => {
    const dlg = document.querySelector("#dlg");
    const dr = dlg.getBoundingClientRect();
    const btns = [...dlg.querySelectorAll(".share-opts .btn")].map((x) =>
      Math.round(x.getBoundingClientRect().height),
    );
    const input = dlg.querySelector("#shareUrl");
    const ir = input.getBoundingClientRect();
    const cs = getComputedStyle(input);
    return {
      left: Math.round(dr.left),
      right: Math.round(dr.right),
      minBtnH: btns.length ? Math.min(...btns) : 0,
      inputH: Math.round(ir.height),
      inputRight: Math.round(ir.right),
      boxSizing: cs.boxSizing,
      overflow: document.documentElement.scrollWidth,
    };
  });
  check(
    "[share] 390px English: lesson share button fits, dialog fits with 44px controls and a border-box input",
    shMobLs.h >= 44 &&
      shMobLs.left >= 0 &&
      shMobLs.right <= 390 &&
      shMobDlg.left >= 0 &&
      shMobDlg.right <= 390 &&
      shMobDlg.minBtnH >= 44 &&
      shMobDlg.inputH >= 44 &&
      shMobDlg.inputRight <= shMobDlg.right &&
      shMobDlg.boxSizing === "border-box" &&
      shMobLs.overflowBefore <= 391 &&
      shMobDlg.overflow <= 391,
    JSON.stringify({ shMobLs, shMobDlg }),
  );
  await pg.context().close();

  // ---------- Opening: guest first + Google sign-in (Dec 3 2026) ----------
  // Continue as a guest is the one main action; a small Create
  // account link opens the panel in sign-up mode, and the panel
  // switch is the sign-in path. Google is offered only when the
  // Supabase settings probe says the provider is on. Every Supabase
  // call below is stubbed per path; the tests never reach the real
  // project and never leave the test origin (the authorize
  // navigation is recorded and answered with 204, which keeps the
  // test document alive).
  const OAUTH_HASH =
    "#access_token=g-access&refresh_token=g-refresh&expires_in=3600&expires_at=9999999999&token_type=bearer";
  const oauthCtx = (hash, mode, ageMs) => ({
    "archive-v5-oauth-return": {
      hash,
      mode,
      at: new Date(Date.now() - (ageMs || 0)).toISOString(),
    },
  });
  // One-shot seed: init scripts also run in the lesson view's
  // same-origin about:blank player frame, which would re-seed the
  // OAuth context after the app consumed it. The guard key makes
  // every later frame a no-op.
  const seedSessionFirst = (p, items) =>
    p.addInitScript((o) => {
      try {
        if (sessionStorage.getItem("archive-v5-test-seeded")) return;
        sessionStorage.setItem("archive-v5-test-seeded", "1");
        for (const [k, v] of Object.entries(o))
          sessionStorage.setItem(k, JSON.stringify(v));
      } catch (_) {}
    }, items);
  const fakeGoogle = async (p, opts) => {
    const state = {
      google: true,
      settingsFail: false,
      userFail: false,
      userDelay: 0,
      // holdUser parks the /auth/v1/user response until releaseUser()
      // is called, so a check can observe the page deterministically
      // while Google completion is still pending (no timer races).
      holdUser: false,
      profileStatus: 201,
      ...(opts || {}),
    };
    const calls = [];
    const navs = [];
    let settingsCalls = 0;
    let releaseHold = null;
    const userHold = state.holdUser
      ? new Promise((res) => {
          releaseHold = res;
        })
      : null;
    let markUserHeld = null;
    const userHeldP = new Promise((res) => {
      markUserHeld = res;
    });
    let userHeldFlag = false;
    await p.route(SB, async (route) => {
      const r = route.request();
      const u = new URL(r.url());
      if (r.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: CORS });
      const json = (status, body) =>
        route.fulfill({
          status,
          headers: { ...CORS, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      if (u.pathname === "/auth/v1/settings") {
        settingsCalls++;
        if (state.settingsFail) return route.abort();
        return json(200, { external: { google: state.google } });
      }
      if (u.pathname === "/auth/v1/authorize") {
        navs.push(r.url());
        // 204 keeps the current document: the navigation target is
        // recorded, the test page (and its saved return context)
        // stays alive for the assertions. An abort would commit a
        // browser error page and destroy the document.
        return route.fulfill({ status: 204, headers: CORS, body: "" });
      }
      calls.push({
        url: r.url(),
        method: r.method(),
        body: r.postData(),
        apikey: !!r.headers().apikey,
        auth: r.headers().authorization || "",
      });
      if (u.pathname === "/auth/v1/user") {
        userHeldFlag = true;
        markUserHeld();
        if (userHold) await userHold;
        else if (state.userDelay)
          await new Promise((res) => setTimeout(res, state.userDelay));
        if (state.userFail) return json(500, {});
        return json(200, { id: "u-google", email: "reader@example.com" });
      }
      if (u.pathname === "/rest/v1/profiles")
        return json(state.profileStatus, {});
      if (u.pathname === "/auth/v1/token")
        return json(200, {
          access_token: "g-fresh",
          refresh_token: "g-fresh-refresh",
          expires_in: 3600,
          token_type: "bearer",
        });
      if (u.pathname === "/auth/v1/signup")
        return json(200, {
          access_token: "su-token",
          refresh_token: "su-refresh",
          expires_in: 3600,
          user: { id: "u-su" },
        });
      return json(500, {});
    });
    return {
      calls,
      navs,
      state,
      settings: () => settingsCalls,
      // Resolves once the user request has arrived (and is parked
      // when holdUser is set); releaseUser() lets it complete.
      waitUserHeld: () => userHeldP,
      userHeld: () => userHeldFlag,
      releaseUser: () => {
        if (releaseHold) releaseHold();
      },
    };
  };
  const panelState = (p) =>
    p.evaluate(() => ({
      splashHidden: document.querySelector("#splash").hidden,
      lgOpen: document.querySelector("#splash").classList.contains("lg-open"),
      formHidden: document.querySelector("#lgForm").hidden,
      resetHidden: document.querySelector("#lgResetForm").hidden,
      title: document.querySelector("#lgTitle").textContent,
      confirmHidden: document.querySelector("#lgConfirm").hidden,
      forgotHidden: document.querySelector("#lgForgot").hidden,
      submit: document.querySelector("#lgSubmit .sp-lbl").textContent,
      toggle: document.querySelector("#lgModeToggle").textContent,
      googleHidden: document.querySelector("#lgGoogle").hidden,
      orHidden: document.querySelector("#lgOr").hidden,
      googleDisabled: document.querySelector("#lgGoogle").disabled,
      notice: document.querySelector("#lgNotice").textContent,
      noticeHidden: document.querySelector("#lgNotice").hidden,
      resetNotice: document.querySelector("#lgResetNotice").textContent,
      focus: document.activeElement && document.activeElement.id,
      guestHidden: document.querySelector("#enterBtn").hidden,
      linkHidden: document.querySelector("#signupLink").hidden,
      hash: location.hash,
      acct: JSON.parse(localStorage.getItem("archive-v5-account") || "null"),
      entered: JSON.parse(sessionStorage.getItem("archive-v5-entered") || "null"),
      oauthCtx: (() => {
        try {
          return sessionStorage.getItem("archive-v5-oauth-return");
        } catch (_) {
          return "denied";
        }
      })(),
      chip: !!document.querySelector(".acct-chip"),
      homeOn: document.querySelector("#v-home").classList.contains("on"),
      lessonOn: document.querySelector("#v-lesson").classList.contains("on"),
    }));
  const waitGuestFocus = (p) =>
    p.waitForFunction(
      () => document.activeElement && document.activeElement.id === "enterBtn",
      null,
      { timeout: 60000 },
    );
  const waitSplashHidden = (p) =>
    p.waitForFunction(() => document.querySelector("#splash").hidden, null, {
      timeout: 12000,
    });
  const waitGoogleShown = (p) =>
    p.waitForFunction(() => !document.querySelector("#lgGoogle").hidden, null, {
      timeout: 12000,
    });
  const recPoll = async (p, i) => {
    const t0 = Date.now();
    let s = await recState(p);
    while (!recOk(s, i) && Date.now() - t0 < 15000) {
      await p.waitForTimeout(250);
      s = await recState(p);
    }
    return s;
  };

  // Guest is the main action: primary size, focused after the
  // entrance, entry plays the recitation and sets the guest flag.
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  const og1 = await pg.evaluate(() => {
    const g = document.querySelector("#enterBtn").getBoundingClientRect();
    const l = document.querySelector("#signupLink").getBoundingClientRect();
    return {
      guestLabel: document.querySelector("#enterBtn .sp-lbl").textContent,
      linkLabel: document.querySelector("#signupLink").textContent,
      guestH: Math.round(g.height),
      guestW: Math.round(g.width),
      linkH: Math.round(l.height),
      linkW: Math.round(l.width),
      oldButtons:
        !!document.querySelector("#signinBtn") ||
        !!document.querySelector("#signupBtn"),
      focus: document.activeElement.id,
      formHidden: document.querySelector("#lgForm").hidden,
    };
  });
  await pg.click("#enterBtn");
  await waitSplashHidden(pg);
  const og1r = await recPoll(pg, 0);
  const og1e = await panelState(pg);
  check(
    "[opening] guest is the main action (primary size, focused after the entrance, no old buttons); guest entry plays the recitation and sets the guest flag",
    og1.guestLabel === "المتابعة كضيف" &&
      og1.linkLabel === "إنشاء حساب" &&
      og1.guestH >= 56 &&
      og1.guestW > og1.linkW &&
      og1.linkH >= 44 &&
      !og1.oldButtons &&
      og1.focus === "enterBtn" &&
      og1.formHidden &&
      og1e.entered &&
      og1e.entered.mode === "guest" &&
      recOk(og1r, 0),
    JSON.stringify({ og1, og1e, og1r }),
  );
  await pg.context().close();

  // The create account link opens the panel in sign-up mode; the
  // switch flips to sign-in and back; Back returns focus to the link.
  pg = await page(browser);
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await pg.waitForTimeout(400);
  const og2 = await panelState(pg);
  await pg.click("#lgModeToggle");
  await pg.waitForTimeout(300);
  const og2b = await panelState(pg);
  await pg.click("#lgModeToggle");
  await pg.waitForTimeout(300);
  const og2c = await panelState(pg);
  await pg.click("#lgBack");
  await pg.waitForTimeout(300);
  const og2d = await panelState(pg);
  check(
    "[opening] create account link opens sign-up mode (confirm shown, email focused); the switch flips to sign-in and back; Back restores the choices and focuses the link",
    !og2.formHidden &&
      og2.lgOpen &&
      og2.title === "إنشاء حساب جديد" &&
      !og2.confirmHidden &&
      og2.forgotHidden &&
      og2.submit === "إنشاء الحساب" &&
      og2.toggle === "لديك حساب؟ سجّل الدخول" &&
      og2.focus === "lgEmail" &&
      og2.guestHidden &&
      og2.linkHidden &&
      og2.googleHidden &&
      og2.orHidden &&
      og2b.title === "تسجيل الدخول" &&
      og2b.confirmHidden &&
      !og2b.forgotHidden &&
      og2b.submit === "تسجيل الدخول" &&
      og2b.toggle === "ليس لديك حساب؟ أنشئ حسابًا" &&
      og2c.title === "إنشاء حساب جديد" &&
      !og2c.confirmHidden &&
      og2d.formHidden &&
      !og2d.lgOpen &&
      !og2d.guestHidden &&
      !og2d.linkHidden &&
      og2d.focus === "signupLink",
    JSON.stringify({ og2, og2b, og2c, og2d }),
  );
  await pg.context().close();

  // Google stays hidden when the settings probe says off, and when
  // the probe itself fails. Email stays usable either way.
  pg = await page(browser);
  await fakeGoogle(pg, { google: false });
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await pg.waitForTimeout(1200);
  const og3 = await panelState(pg);
  await pg.fill("#lgEmail", "reader@example.com");
  const og3b = await pg.evaluate(
    () => document.querySelector("#lgEmail").value,
  );
  check(
    "[opening] Google button and divider stay hidden when settings report google=false; email fields stay usable",
    og3.googleHidden && og3.orHidden && og3b === "reader@example.com",
    JSON.stringify({ og3, og3b }),
  );
  await pg.context().close();
  pg = await page(browser);
  await fakeGoogle(pg, { settingsFail: true });
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await pg.waitForTimeout(1200);
  const og4 = await panelState(pg);
  check(
    "[opening] Google button stays hidden when the settings probe fails",
    og4.googleHidden && og4.orHidden && !og4.formHidden,
    JSON.stringify(og4),
  );
  await pg.context().close();

  // Google shown when on: the click saves the return context and
  // builds the authorize URL with account choice and a clean
  // redirect target. The navigation itself is aborted by the stub.
  pg = await page(browser);
  const og5f = await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/?splash=1" + lsHash);
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await waitGoogleShown(pg);
  await pg.check("#lgTerms");
  await pg.click("#lgGoogle");
  await pg.waitForFunction(
    () => sessionStorage.getItem("archive-v5-oauth-return") !== null,
    null,
    { timeout: 8000 },
  );
  await pg.waitForTimeout(600);
  const og5 = await panelState(pg);
  const og5ctx = JSON.parse(og5.oauthCtx || "null");
  const og5nav = og5f.navs[0] || "";
  check(
    "[opening] Google shown when settings report true; the click saves the lesson route and builds the authorize URL (provider, account choice, clean redirect)",
    og5f.navs.length === 1 &&
      og5nav.includes("/auth/v1/authorize?provider=google") &&
      og5nav.includes("prompt=select_account") &&
      og5nav.includes(
        "redirect_to=" + encodeURIComponent("http://archive.test/"),
      ) &&
      og5ctx &&
      og5ctx.hash === lsHash &&
      og5ctx.mode === "signup" &&
      og5.googleDisabled &&
      og5.notice === "جارٍ فتح الدخول باستخدام Google...",
    JSON.stringify({ og5, og5ctx, og5nav }),
  );
  await pg.context().close();

  // The provider flips off between panel open and click: no
  // navigation, the button hides, the plain off message shows.
  pg = await page(browser);
  const og6f = await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await waitGoogleShown(pg);
  og6f.state.google = false;
  await pg.check("#lgTerms");
  await pg.click("#lgGoogle");
  await pg.waitForTimeout(1500);
  const og6 = await panelState(pg);
  check(
    "[opening] provider flips off mid-click: no navigation, button hides, off message shows, panel stays",
    og6f.navs.length === 0 &&
      og6.googleHidden &&
      og6.orHidden &&
      !og6.formHidden &&
      og6.notice ===
        "الدخول باستخدام Google غير متاح الآن. استخدم بريدك الإلكتروني، أو تابع كضيف.",
    JSON.stringify({ og6, navs: og6f.navs }),
  );
  await pg.context().close();

  // Settings cache: one probe per five minutes across panel opens;
  // the Google click always re-probes fresh.
  pg = await page(browser);
  const og7f = await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await waitGoogleShown(pg);
  await pg.click("#lgBack");
  await pg.waitForTimeout(300);
  await pg.click("#signupLink");
  await waitGoogleShown(pg);
  const og7a = og7f.settings();
  await pg.check("#lgTerms");
  await pg.click("#lgGoogle");
  await pg.waitForTimeout(800);
  check(
    "[opening] settings probe is cached across panel opens and re-probed fresh on the Google click",
    og7a === 1 && og7f.settings() === 2 && og7f.navs.length === 1,
    `settingsAtSecondOpen=${og7a} settingsAfterClick=${og7f.settings()} navs=${og7f.navs.length}`,
  );
  await pg.context().close();

  // OAuth return success: session in the email shape plus provider,
  // profile written, tokens removed from the URL and the saved
  // OAuth context consumed, chip shown, verse plays. (URL/context
  // cleanup only; no analytics-isolation claim is made or tested.)
  pg = await page(browser);
  const og8f = await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx("", "signin"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og8 = await panelState(pg);
  const og8r = await recPoll(pg, 0);
  const og8p = og8f.calls.find((c) => c.url.includes("/rest/v1/profiles"));
  const og8u = og8f.calls.find((c) => c.url.includes("/auth/v1/user"));
  check(
    "[opening] OAuth return signs in (email shape + provider google), writes the profile, removes the tokens from the URL and consumes the saved OAuth context, shows the chip, plays the verse",
    og8.acct &&
      og8.acct.mode === "email" &&
      og8.acct.provider === "google" &&
      og8.acct.email === "reader@example.com" &&
      og8.acct.access_token === "g-access" &&
      og8.acct.refresh_token === "g-refresh" &&
      og8.entered &&
      og8.entered.mode === "email" &&
      og8.chip &&
      og8.hash === "" &&
      og8.oauthCtx === null &&
      og8u &&
      og8u.auth === "Bearer g-access" &&
      og8p &&
      og8p.method === "POST" &&
      JSON.parse(og8p.body).id === "u-google" &&
      JSON.parse(og8p.body).email === "reader@example.com" &&
      recOk(og8r, 0) &&
      og8r.next === "1",
    JSON.stringify({ og8, og8r, calls: og8f.calls.map((c) => c.url) }),
  );
  await pg.context().close();

  // OAuth return with ?splash=0 and a saved context still signs in.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx("", "signin"));
  await pg.goto(G + "/?splash=0" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og9 = await panelState(pg);
  check(
    "[opening] OAuth return with splash=0 still signs in and lands signed in",
    og9.acct &&
      og9.acct.provider === "google" &&
      og9.chip &&
      og9.homeOn &&
      og9.hash === "",
    JSON.stringify(og9),
  );
  await pg.context().close();

  // The saved lesson route, query included, is the landing view.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx(lsHash, "signup"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og10 = await panelState(pg);
  check(
    "[opening] OAuth return restores the saved lesson route with its query and lands on that lesson signed in",
    og10.acct &&
      og10.chip &&
      og10.lessonOn &&
      og10.hash === lsHash &&
      og10.oauthCtx === null &&
      !og10.hash.includes("access_token"),
    JSON.stringify(og10),
  );
  await pg.context().close();

  // A return opened without a saved context (new tab) still signs
  // in and lands home; a stale context restores nothing.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og11 = await panelState(pg);
  check(
    "[opening] OAuth return with no saved context (new tab) still signs in and lands home with a clean URL",
    og11.acct &&
      og11.acct.provider === "google" &&
      og11.chip &&
      og11.homeOn &&
      og11.hash === "",
    JSON.stringify(og11),
  );
  await pg.context().close();
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx(lsHash, "signup", 60 * 60 * 1000));
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og12 = await panelState(pg);
  check(
    "[opening] stale saved context restores no route: sign-in completes and lands home",
    og12.acct && og12.chip && og12.homeOn && !og12.lessonOn && og12.hash === "",
    JSON.stringify(og12),
  );
  await pg.context().close();

  // A saved route with a query but no argument segment (a library
  // link with context) is still a route on re-validation and is
  // restored, query included.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx("#/library?from=share", "signin"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og12b = await panelState(pg);
  const og12bLib = await pg.evaluate(() =>
    document.querySelector("#v-library").classList.contains("on"),
  );
  check(
    "[opening] OAuth return restores a saved query route with no argument segment",
    og12b.acct &&
      og12b.chip &&
      og12bLib &&
      og12b.hash === "#/library?from=share",
    JSON.stringify({ og12b, og12bLib }),
  );
  await pg.context().close();

  // splash=0 with no saved context: the pre-paint script hides the
  // opening, splash() still completes the return, and a failed user
  // read brings the opening back with the panel and the fail
  // message instead of leaving the visitor on a silent library.
  pg = await page(browser);
  await fakeGoogle(pg, { userFail: true });
  await pg.goto(G + "/?splash=0" + OAUTH_HASH);
  await pg.waitForFunction(
    () =>
      !document.querySelector("#splash").hidden &&
      !document.querySelector("#lgForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og12c = await panelState(pg);
  check(
    "[opening] splash=0 return with no saved context and a failed user read reopens the opening with the fail message",
    !og12c.splashHidden &&
      !og12c.formHidden &&
      !og12c.acct &&
      og12c.notice ===
        "لم ينجح الدخول باستخدام Google. تحقق من اتصالك وحاول مرة أخرى، أو استخدم بريدك الإلكتروني." &&
      og12c.hash === "",
    JSON.stringify(og12c),
  );
  await pg.context().close();

  // Cancel and other error returns reopen the panel in the saved
  // mode with plain words; nothing is stored.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx(lsHash, "signup"));
  await pg.goto(G + "/#error=access_denied&error_description=User+cancelled");
  await pg.waitForFunction(
    () => !document.querySelector("#lgForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og13 = await panelState(pg);
  check(
    "[opening] cancelled Google sign-in reopens sign-up mode with the cancel message, stores nothing, keeps the lesson route",
    og13.title === "إنشاء حساب جديد" &&
      og13.notice ===
        "أُلغي الدخول باستخدام Google. يمكنك المحاولة مرة أخرى، أو استخدام بريدك الإلكتروني." &&
      !og13.acct &&
      !og13.entered &&
      !og13.splashHidden &&
      og13.hash === lsHash &&
      og13.oauthCtx === null,
    JSON.stringify(og13),
  );
  await pg.context().close();
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx("", "signin"));
  await pg.goto(G + "/#error=server_error&error_description=Boom");
  await pg.waitForFunction(
    () => !document.querySelector("#lgForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og14 = await panelState(pg);
  check(
    "[opening] failed Google sign-in reopens sign-in mode with the fail message and stores nothing",
    og14.title === "تسجيل الدخول" &&
      og14.notice ===
        "لم ينجح الدخول باستخدام Google. تحقق من اتصالك وحاول مرة أخرى، أو استخدم بريدك الإلكتروني." &&
      !og14.acct &&
      !og14.splashHidden &&
      og14.hash === "",
    JSON.stringify(og14),
  );
  await pg.context().close();

  // A stray error hash with no saved context is ignored; a
  // malformed token hash stores nothing. Guest entry works after both.
  pg = await page(browser);
  await pg.goto(G + "/#error=access_denied");
  await pg.waitForTimeout(1800);
  const og15 = await panelState(pg);
  await pg.click("#enterBtn");
  await waitSplashHidden(pg);
  const og15b = await panelState(pg);
  check(
    "[opening] stray error hash without a saved context is ignored; guest entry still works",
    og15.formHidden &&
      og15.noticeHidden &&
      !og15.splashHidden &&
      !og15.acct &&
      og15b.entered &&
      og15b.entered.mode === "guest",
    JSON.stringify({ og15, og15b }),
  );
  await pg.context().close();
  pg = await page(browser);
  await pg.goto(G + "/#access_token=only-one-token");
  await pg.waitForTimeout(1800);
  const og16 = await panelState(pg);
  await pg.click("#enterBtn");
  await waitSplashHidden(pg);
  const og16b = await panelState(pg);
  check(
    "[opening] malformed token hash (no refresh token) stores nothing; guest entry and routing still work",
    !og16.acct &&
      og16.formHidden &&
      !og16.splashHidden &&
      og16b.entered &&
      og16b.entered.mode === "guest" &&
      og16b.homeOn,
    JSON.stringify({ og16, og16b }),
  );
  await pg.context().close();

  // The user read fails after the callback: no half session, the
  // panel reopens with the fail message, guest entry still works.
  pg = await page(browser);
  await fakeGoogle(pg, { userFail: true });
  await seedSessionFirst(pg, oauthCtx("", "signup"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await pg.waitForFunction(
    () => !document.querySelector("#lgForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og17 = await panelState(pg);
  await pg.click("#lgBack");
  await pg.click("#enterBtn");
  await waitSplashHidden(pg);
  const og17b = await panelState(pg);
  check(
    "[opening] user read failure after the callback stores no session, shows the fail message in the saved mode, guest entry still works",
    !og17.acct &&
      !og17.entered &&
      og17.title === "إنشاء حساب جديد" &&
      og17.notice ===
        "لم ينجح الدخول باستخدام Google. تحقق من اتصالك وحاول مرة أخرى، أو استخدم بريدك الإلكتروني." &&
      og17.hash === "" &&
      og17b.entered &&
      og17b.entered.mode === "guest",
    JSON.stringify({ og17, og17b }),
  );
  await pg.context().close();

  // Scope: one rejected profile write (403, modeling the
  // insert-only policy rejecting a duplicate row). This proves a
  // rejected profile write is non-blocking; it does not model a
  // repeated login against a real existing profiles row.
  pg = await page(browser);
  const og18f = await fakeGoogle(pg, { profileStatus: 403 });
  await seedSessionFirst(pg, oauthCtx("", "signin"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og18 = await panelState(pg);
  check(
    "[opening] a rejected profile write (403, modeling a duplicate-row policy rejection) is non-blocking: Google sign-in completes",
    og18.acct &&
      og18.acct.provider === "google" &&
      og18.chip &&
      og18f.calls.some((c) => c.url.includes("/rest/v1/profiles")),
    JSON.stringify({ og18, calls: og18f.calls.map((c) => c.url) }),
  );
  await pg.context().close();

  // Scope: storage denial limited to the OAuth/provider keys
  // (archive-v5-oauth-return, archive-v5-providers) only; the
  // account and entered keys stay writable in this check. The
  // callback still signs in and falls back home, with no crash.
  pg = await page(browser);
  await pg.addInitScript(() => {
    const denied = (k) =>
      k === "archive-v5-oauth-return" || k === "archive-v5-providers";
    const gi = Storage.prototype.getItem;
    const si = Storage.prototype.setItem;
    const ri = Storage.prototype.removeItem;
    Storage.prototype.getItem = function (k) {
      if (denied(k)) throw new Error("denied");
      return gi.call(this, k);
    };
    Storage.prototype.setItem = function (k, v) {
      if (denied(k)) throw new Error("denied");
      return si.call(this, k, v);
    };
    Storage.prototype.removeItem = function (k) {
      if (denied(k)) throw new Error("denied");
      return ri.call(this, k);
    };
  });
  await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  const og19 = await panelState(pg);
  check(
    "[opening] storage denial limited to the OAuth/provider keys still signs in and lands home (account/entered keys remain writable here)",
    og19.acct &&
      og19.acct.provider === "google" &&
      og19.chip &&
      og19.homeOn &&
      og19.hash === "",
    JSON.stringify(og19),
  );
  await pg.context().close();

  // Escape during the user lookup: guest entry happens first, then
  // the completion lands as a signed-in entry with the verse. The
  // user response is held (not timed), so the guest-first state is
  // asserted while completion is provably still pending, then the
  // response is released and completion is asserted.
  pg = await page(browser);
  const og20f = await fakeGoogle(pg, { holdUser: true });
  await seedSessionFirst(pg, oauthCtx("", "signin"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await og20f.waitUserHeld();
  await pg.keyboard.press("Escape");
  await waitSplashHidden(pg);
  // While the user response is still held: Escape entered as a
  // guest (guest flag set, splash gone) and no account or chip
  // exists yet, because the sign-in has not completed.
  const og20mid = await panelState(pg);
  og20f.releaseUser();
  await pg.waitForFunction(() => !!document.querySelector(".acct-chip"), null, {
    timeout: 120000,
  });
  const og20 = await panelState(pg);
  const og20r = await recPoll(pg, 0);
  check(
    "[opening] Escape during Google completion enters as guest first (guest flag, no account/chip while the user response is held), then the released sign-in lands (chip, email flag, verse)",
    og20f.userHeld() &&
      og20mid.splashHidden &&
      og20mid.entered &&
      og20mid.entered.mode === "guest" &&
      !og20mid.acct &&
      !og20mid.chip &&
      og20.acct &&
      og20.acct.provider === "google" &&
      og20.entered &&
      og20.entered.mode === "email" &&
      og20.chip &&
      recOk(og20r, 0),
    JSON.stringify({ og20mid, og20, og20r }),
  );
  await pg.context().close();

  // Panel open and Back during the user lookup: Back restores the
  // choices while completion is still pending, then the released
  // completion still signs in and enters. The user response is
  // held (not timed), so Back is always exercised against a live
  // opening; the restored-choices state is asserted before the
  // response is released, and the check fails if Back never ran.
  pg = await page(browser);
  const og21f = await fakeGoogle(pg, { holdUser: true });
  await seedSessionFirst(pg, oauthCtx("", "signup"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await og21f.waitUserHeld();
  await pg.click("#signupLink");
  await pg.waitForFunction(
    () => !document.querySelector("#lgForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og21open = await panelState(pg);
  await pg.waitForFunction(
    () => {
      const b = document.querySelector("#lgBack");
      return b && b.offsetParent !== null;
    },
    null,
    { timeout: 12000 },
  );
  await pg.click("#lgBack");
  // Before releasing the held response: Back closed the panel,
  // restored the choices, and focused the link, with the opening
  // still up and no session stored yet.
  const og21back = await panelState(pg);
  og21f.releaseUser();
  await waitSplashHidden(pg);
  const og21 = await panelState(pg);
  check(
    "[opening] Back during Google completion restores the choices and focuses the link while the user response is held, then the released sign-in lands",
    og21f.userHeld() &&
      !og21open.formHidden &&
      og21open.lgOpen &&
      og21open.guestHidden &&
      og21open.linkHidden &&
      og21open.focus === "lgEmail" &&
      !og21open.acct &&
      og21back.formHidden &&
      !og21back.lgOpen &&
      !og21back.guestHidden &&
      !og21back.linkHidden &&
      og21back.focus === "signupLink" &&
      !og21back.splashHidden &&
      !og21back.acct &&
      !og21back.chip &&
      !og21back.entered &&
      og21.acct &&
      og21.acct.provider === "google" &&
      og21.chip &&
      og21.entered &&
      og21.entered.mode === "email",
    JSON.stringify({ og21open, og21back, og21 }),
  );
  await pg.context().close();

  // An expired Google session renews silently and keeps its
  // provider mark.
  pg = await page(browser);
  const og22f = await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/?splash=0#/home");
  await seed(pg, {
    "archive-v5-account": {
      mode: "email",
      provider: "google",
      email: "reader@example.com",
      access_token: "g-old",
      refresh_token: "g-refresh",
      expires_at: 1000,
    },
  });
  await seedSession(pg, ENTERED);
  await pg.goto(G + "/#/home");
  await pg.waitForFunction(() => !!document.querySelector(".acct-chip"), null, {
    timeout: 12000,
  });
  const og22 = await panelState(pg);
  check(
    "[opening] expired Google session renews silently on reload and keeps the provider mark",
    og22.splashHidden &&
      og22.acct &&
      og22.acct.access_token === "g-fresh" &&
      og22.acct.provider === "google" &&
      og22f.calls.some((c) => /grant_type=refresh_token$/.test(c.url)),
    JSON.stringify({ og22, calls: og22f.calls.map((c) => c.url) }),
  );
  await pg.context().close();

  // A fresh shared-link visitor keeps the lesson through the panel
  // and guest entry.
  pg = await page(browser);
  await pg.goto(G + "/" + lsHash);
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await pg.waitForTimeout(400);
  await pg.click("#lgBack");
  await pg.click("#enterBtn");
  await waitSplashHidden(pg);
  const og23 = await panelState(pg);
  check(
    "[opening] fresh shared-link visitor keeps the lesson through the panel and guest entry",
    og23.lessonOn && og23.hash === lsHash && og23.entered.mode === "guest",
    JSON.stringify(og23),
  );
  await pg.context().close();

  // Sign-out after a Google sign-in returns to the opening and
  // clears the account and the entered flag.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await seedSessionFirst(pg, oauthCtx("", "signin"));
  await pg.goto(G + "/" + OAUTH_HASH);
  await waitSplashHidden(pg);
  await Promise.all([pg.waitForNavigation(), pg.click(".acct-chip button")]);
  await pg.waitForTimeout(1200);
  const og24 = await panelState(pg);
  check(
    "[opening] sign-out after Google sign-in returns to the opening with the account and entered flag cleared",
    !og24.splashHidden && !og24.acct && !og24.entered && !og24.guestHidden,
    JSON.stringify(og24),
  );
  await pg.context().close();

  // The password-reset landing still owns its hash, end to end.
  pg = await page(browser);
  await fakeGoogle(pg, { google: true });
  await pg.goto(G + "/#access_token=rec-tok&type=recovery");
  await pg.waitForFunction(
    () => !document.querySelector("#lgResetForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og25 = await panelState(pg);
  await pg.fill("#lgNewPass", "new-secret");
  await pg.fill("#lgNewConfirm", "new-secret");
  await pg.click("#lgResetSubmit");
  await pg.waitForFunction(
    () => !document.querySelector("#lgForm").hidden,
    null,
    { timeout: 12000 },
  );
  const og25b = await panelState(pg);
  check(
    "[opening] password-reset link still opens the reset form (OAuth path does not consume it) and the new password returns to sign-in",
    !og25.resetHidden &&
      og25.formHidden &&
      !og25.acct &&
      og25.hash === "" &&
      !og25b.formHidden &&
      og25b.resetHidden &&
      og25b.title === "تسجيل الدخول" &&
      og25b.notice === "تم تحديث كلمة المرور. يمكنك الآن تسجيل الدخول.",
    JSON.stringify({ og25, og25b }),
  );
  await pg.context().close();

  // Email sign-up through the new panel still signs straight in.
  pg = await page(browser);
  await fakeGoogle(pg, { google: false });
  await pg.goto(G + "/?splash=1");
  await waitGuestFocus(pg);
  await pg.click("#signupLink");
  await pg.fill("#lgEmail", "reader@example.com");
  await pg.fill("#lgPass", "secret-pass");
  await pg.fill("#lgConfirm", "secret-pass");
  await pg.check("#lgTerms");
  await pg.click("#lgSubmit");
  await waitSplashHidden(pg);
  const og26 = await panelState(pg);
  check(
    "[opening] email sign-up through the new panel signs straight in",
    og26.acct &&
      og26.acct.access_token === "su-token" &&
      og26.acct.mode === "email" &&
      og26.chip &&
      og26.entered.mode === "email",
    JSON.stringify(og26),
  );
  await pg.context().close();

  // Layout: 390px and short landscape, Arabic and English, panel
  // open with Google on. The verse never clips, nothing overflows
  // sideways, and the panel scrolls its own fields into reach.
  const layoutState = (p) =>
    p.evaluate(() => {
      const verse = document.querySelector("#spVerse");
      const vr = verse.getBoundingClientRect();
      const form = document.querySelector("#lgForm");
      const gb = document.querySelector("#lgGoogle");
      const guest = document.querySelector("#enterBtn");
      const gl = guest.querySelector(".sp-lbl").getBoundingClientRect();
      return {
        docOverflow: document.documentElement.scrollWidth,
        innerW: innerWidth,
        verseLeft: Math.round(vr.left),
        verseRight: Math.round(vr.right),
        verseTop: Math.round(vr.top),
        verseSW: verse.scrollWidth,
        verseCW: verse.clientWidth,
        formSH: form.scrollHeight,
        formCH: form.clientHeight,
        gSW: gb.scrollWidth,
        gCW: gb.clientWidth,
        gH: Math.round(gb.getBoundingClientRect().height),
        gLabel: gb.querySelector("span").textContent,
        guestSW: guest.scrollWidth,
        guestCW: guest.clientWidth,
        guestLabelH: Math.round(gl.height),
        guestLabel: guest.querySelector(".sp-lbl").textContent,
        guestBottom: Math.round(guest.getBoundingClientRect().bottom),
        linkBottom: Math.round(
          document.querySelector("#signupLink").getBoundingClientRect().bottom,
        ),
        sideAlign: getComputedStyle(document.querySelector(".sp-side"))
          .textAlign,
        linkH: Math.round(
          document.querySelector("#signupLink").getBoundingClientRect().height,
        ),
      };
    });
  const backReachable = async (p) => {
    await p.evaluate(() => {
      const f = document.querySelector("#lgForm");
      f.scrollTop = f.scrollHeight;
    });
    await p.waitForTimeout(300);
    const r = await p.evaluate(() => {
      const b = document.querySelector("#lgBack").getBoundingClientRect();
      return {
        top: Math.round(b.top),
        bottom: Math.round(b.bottom),
        innerH: innerHeight,
      };
    });
    await p.click("#lgBack");
    await p.waitForTimeout(300);
    const s = await panelState(p);
    return { r, backWorked: s.formHidden && !s.guestHidden };
  };
  for (const [tag, vp, url, gLabel, guestLabel] of [
    ["390px Arabic", { width: 390, height: 844 }, "/?splash=1", "المتابعة باستخدام Google", "المتابعة كضيف"],
    ["390px English", { width: 390, height: 844 }, "/?splash=1&lang=en", "Continue with Google", "Continue as a guest"],
    ["short landscape Arabic", { width: 844, height: 390 }, "/?splash=1", "المتابعة باستخدام Google", "المتابعة كضيف"],
    ["short landscape English", { width: 844, height: 390 }, "/?splash=1&lang=en", "Continue with Google", "Continue as a guest"],
  ]) {
    pg = await page(browser, { viewport: vp });
    await fakeGoogle(pg, { google: true });
    await pg.goto(G + url);
    await waitGuestFocus(pg);
    const ogL0 = await layoutState(pg);
    await pg.click("#signupLink");
    await waitGoogleShown(pg);
    await pg.waitForTimeout(400);
    const ogL = await layoutState(pg);
    const ogB = await backReachable(pg);
    check(
      `[opening] ${tag}: verse unclipped, no sideways overflow, guest button and link inside the viewport, Google and guest labels fit, panel scrolls to Back`,
      ogL0.docOverflow <= vp.width + 1 &&
        ogL0.guestBottom <= vp.height &&
        ogL0.linkBottom <= vp.height &&
        ogL.docOverflow <= vp.width + 1 &&
        ogL.verseLeft >= 0 &&
        ogL.verseRight <= vp.width &&
        ogL.verseTop >= 0 &&
        ogL.verseSW <= ogL.verseCW + 1 &&
        ogL.gLabel === gLabel &&
        ogL.gSW <= ogL.gCW + 1 &&
        ogL.gH >= 48 &&
        ogL0.guestLabel === guestLabel &&
        ogL0.guestSW <= ogL0.guestCW + 1 &&
        ogL0.guestLabelH < 40 &&
        ogL0.linkH >= 44 &&
        (vp.width > 600 || ogL.sideAlign === "center") &&
        ogB.r.top >= 0 &&
        ogB.r.bottom <= ogB.r.innerH &&
        ogB.backWorked,
      JSON.stringify({ ogL0, ogL, ogB }),
    );
    await pg.context().close();
  }

  // Desktop: the create account link sits at the inline-end side
  // of the guest button row (right in English, left in Arabic).
  const sidePos = async (url) => {
    const p = await page(browser, { viewport: { width: 1280, height: 800 } });
    await p.goto(G + url);
    await waitGuestFocus(p);
    const r = await p.evaluate(() => {
      const g = document.querySelector("#enterBtn").getBoundingClientRect();
      const l = document.querySelector("#signupLink").getBoundingClientRect();
      return {
        guestLeft: Math.round(g.left),
        guestRight: Math.round(g.right),
        guestCenter: Math.round(g.left + g.width / 2),
        linkLeft: Math.round(l.left),
        linkRight: Math.round(l.right),
      };
    });
    await p.context().close();
    return r;
  };
  const ogEn = await sidePos("/?splash=1&lang=en");
  const ogAr = await sidePos("/?splash=1");
  check(
    "[opening] desktop create account link sits at the inline-end side (right in English, left in Arabic)",
    ogEn.linkRight > ogEn.guestCenter &&
      ogEn.linkRight <= ogEn.guestRight + 1 &&
      ogAr.linkLeft < ogAr.guestCenter &&
      ogAr.linkLeft >= ogAr.guestLeft - 1,
    JSON.stringify({ ogEn, ogAr }),
  );

  await browser.close();
  console.log("FAILURES:", fails);
  process.exit(fails ? 1 : 0);
})();
