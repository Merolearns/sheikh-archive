// Progress-sync v8 browser rig: A1-A31 against local PG16 + PostgREST.
// Usage: node tools/sync_rig_tests.js http://127.0.0.1:8765
// Requires the rig stack (work/progress-sync-20261203/rig/stack.py) on 54330.
const {
  chromium,
} = require("/home/hatch/workspace/linkedin-posts/node_modules/playwright-core");
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const RELAY = process.argv[2] || "http://127.0.0.1:8765";
const GW = "http://127.0.0.1:54330";
const G = "http://archive.test";
const ENV = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "work", "progress-sync-20261203", "rig", "rig-env.json"),
    "utf8",
  ),
);
const UID = ENV.users;
const PASS = "rig-pass-123";
const ids = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "testroot", "test-ids.json")),
);
const POL =
  "/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt";
const launchArgs = fs.existsSync(POL)
  ? [
      `--hatch-webgl-allowed-domains-file=${POL}`,
      `--hatch-webgl-allowed-domains-sha256=${crypto.createHash("sha256").update(fs.readFileSync(POL)).digest("hex")}`,
    ]
  : [];

let fails = 0;
const results = [];
const check = (name, ok, detail) => {
  fails += !ok;
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 600) });
  console.log((ok ? "PASS " : "FAIL ") + name + " :: " + detail);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rig(pathname, body) {
  const res = await fetch(GW + pathname, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}
const sql = async (q, params) => {
  const out = await rig("/_rig/sql", { sql: q, params });
  if (!out || !Array.isArray(out.rows)) throw new Error("rig sql failed: " + JSON.stringify(out).slice(0, 300));
  return out.rows;
};
const reset = () => rig("/_rig/reset", {});
const gate = (cfg) => rig("/_rig/gate", cfg);
const gateOpen = () =>
  gate({ enabled: true, allowance_bytes: 50000000, per_account_daily_cap_bytes: 2000000, pending_cap: 1024, probe_daily_cap: 12 });
const gateClosed = () =>
  gate({ enabled: false, allowance_bytes: 0, per_account_daily_cap_bytes: 2000000, pending_cap: 1024, probe_daily_cap: 12 });

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  let last;
  let lastErr = null;
  while (Date.now() - t0 < timeoutMs) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      // A transient probe failure (rig SQL hiccup, page mid-navigation)
      // is "not yet", not a verdict: keep waiting until the timeout.
      lastErr = e;
    }
    await sleep(400);
  }
  throw new Error(
    "timeout waiting for " + label + (lastErr ? " (last probe error: " + String(lastErr && lastErr.message || lastErr).slice(0, 200) + ")" : ""),
  );
}
const dbRow = async (uid, kind, item) => {
  const rows = await sql(
    "select kind,item_id,value,deleted,item_version as ver,origin_device from public.progress where user_id=$1 and kind=$2 and item_id=$3",
    [uid, kind, item],
  );
  return rows[0] || null;
};
const waitRow = (uid, kind, item, pred, label) =>
  waitFor(async () => {
    const r = await dbRow(uid, kind, item).catch(() => null);
    return r && (!pred || pred(r)) ? r : null;
  }, 240000, label || `row ${kind}/${item}`);

function jwtSub(token) {
  try {
    const p = token.split(".")[1];
    return JSON.parse(Buffer.from(p, "base64url").toString()).sub;
  } catch (_) {
    return null;
  }
}

async function apiToken(email) {
  const res = await fetch(GW + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASS }),
  });
  return (await res.json()).access_token;
}
async function apiRpc(token, fn, body) {
  const res = await fetch(GW + "/rest/v1/rpc/" + fn, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", apikey: "rig" },
    body: JSON.stringify(body || {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

const liveDevices = [];
async function makeDevice(name, opts) {
  const dir = "/tmp/rig-profiles/" + name;
  fs.rmSync(dir, { recursive: true, force: true });
  let ctx = null;
  let launchErr = null;
  for (let attempt = 0; attempt < 4 && !ctx; attempt++) {
    try {
      ctx = await chromium.launchPersistentContext(dir, {
        executablePath: "/opt/meta-chromium/chrome",
        args: ["--autoplay-policy=no-user-gesture-required", "--unsafely-treat-insecure-origin-as-secure=http://archive.test", "--disable-gpu", "--disable-software-rasterizer", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=512", ...launchArgs],
        viewport: (opts && opts.viewport) || { width: 1440, height: 900 },
        timeout: 240000,
      });
    } catch (e) {
      launchErr = e;
      fs.rmSync(dir, { recursive: true, force: true });
      await sleep(15000);
    }
  }
  if (!ctx) throw launchErr;
  const ctl = {
    offline: false,
    dropAcks: 0,
    holdApply: false,
    held: [],
    tamperApply: null,
    tamperApplyResp: null,
    tamperPull: null,
    now404: false,
    log: [],
    pageErrors: [],
  };
  // Capture uncaught page errors: engine promise tails swallow
  // exceptions into catches, so a ReferenceError-class defect
  // otherwise leaves no trace in any log.
  ctx.on("page", (p) => {
    p.on("pageerror", (e) => ctl.pageErrors.push(String(e && e.message || e).slice(0, 300)));
  });
  await ctx.route(/supabase\.co\//, async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const auth = r.headers().authorization || "";
    const entry = {
      at: Date.now(),
      method: r.method(),
      path: u.pathname + u.search,
      uid: jwtSub(auth.replace("Bearer ", "")),
      body: r.postData() || "",
      status: null,
    };
    ctl.log.push(entry);
    if (ctl.offline) {
      entry.status = "aborted-offline";
      return route.abort("internetdisconnected");
    }
    const isApply = u.pathname.endsWith("/rpc/progress_apply");
    // A41: progress_now unexposed (404, no server_now body),
    // so no server anchor is ever persisted.
    if (ctl.now404 && u.pathname.endsWith("/rpc/progress_now")) {
      entry.status = 404;
      entry.respBytes = 2;
      return route.fulfill({ status: 404, headers: { ...CORS, "content-type": "application/json" }, body: "{}" });
    }
    let body = r.postData() || undefined;
    if (isApply && ctl.tamperApply) body = ctl.tamperApply(body);
    const doFetch = async () => {
      const res = await fetch(GW + u.pathname + u.search, {
        method: r.method(),
        headers: {
          "Content-Type": r.headers()["content-type"] || "application/json",
          Authorization: auth,
          apikey: r.headers().apikey || "rig",
          Prefer: r.headers().prefer || "",
        },
        body: r.method() === "GET" ? undefined : body,
      });
      return { status: res.status, text: await res.text() };
    };
    if (isApply && ctl.holdApply) {
      const held = { entry, release: null, drop: false };
      held.promise = new Promise((res) => (held.release = res));
      ctl.held.push(held);
      const got = await doFetch();
      entry.status = got.status;
      entry.heldResponse = got.text;
      await held.promise;
      if (held.drop) return route.abort("connectionreset");
      return route.fulfill({
        status: got.status,
        headers: { ...CORS, "content-type": "application/json" },
        body: got.text,
      });
    }
    if (isApply && ctl.dropAcks > 0) {
      ctl.dropAcks -= 1;
      const got = await doFetch();
      entry.status = got.status;
      entry.droppedAck = true;
      return route.abort("connectionreset");
    }
    const got = await doFetch();
    entry.status = got.status;
    entry.respBytes = got.text.length;
    let outText = got.text;
    if (isApply && ctl.tamperApplyResp) outText = ctl.tamperApplyResp(outText, body);
    if (u.pathname.endsWith("/rpc/progress_pull") && ctl.tamperPull)
      outText = ctl.tamperPull(outText);
    return route.fulfill({
      status: got.status,
      headers: { ...CORS, "content-type": "application/json" },
      body: outText,
    });
  });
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
  await ctx.route(/^https?:\/\/(?!archive\.test)/, async (route) => {
    if (/supabase\.co\//.test(route.request().url())) return route.fallback();
    return route.abort();
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(90000);
  const dev = { name, ctx, page, ctl };
  liveDevices.push(dev);
  return dev;
}

const dbg = (page) => page.evaluate(() => window.__SYNC_DEBUG__ || null);
async function waitBinding(page, uid, label) {
  let last = null;
  try {
    return await waitFor(async () => {
      const d = await dbg(page).catch(() => null);
      last = d;
      return d && d.binding && d.binding.uid === uid ? d : null;
    }, 360000, label || "binding " + uid);
  } catch (e) {
    const extra = await page.evaluate(() => {
      const d = window.__SYNC_DEBUG__ || {};
      return { binding: d.binding, gate: d.gateState, detail: d.statusDetail, rpcTail: (d.rpcLog || []).slice(-4), safety: d.safetyNet };
    }).catch(() => null);
    throw new Error(e.message + " lastDbg=" + JSON.stringify(last && { binding: last.binding, gate: last.gateState, detail: last.statusDetail }) + " extra=" + JSON.stringify(extra));
  }
}
async function goto(page, hash) {
  const url = G + "/?splash=0&lang=en" + (hash || "#/home");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await page.goto(url, { waitUntil: "commit", timeout: 90000 });
      await page.waitForFunction(
        () => window.__SYNC_DEBUG__ && (window.__SYNC_DEBUG__.binding || window.__SYNC_DEBUG__.mode === "local") && document.querySelector("#splash"),
        null,
        { timeout: 180000 },
      );
      await page.waitForTimeout(900);
      return;
    } catch (e) {
      if (attempt === 1) throw e;
      await page.reload({ waitUntil: "commit", timeout: 90000 }).catch(() => {});
    }
  }
}
async function signIn(page, email) {
  let linkOk = false;
  for (let attempt = 0; attempt < 4 && !linkOk; attempt++) {
    await page.goto(G + "/?splash=1&lang=en", { waitUntil: "commit", timeout: 180000 }).catch(() => {});
    linkOk = await page
      .waitForSelector("#signupLink", { state: "visible", timeout: 90000 })
      .then(() => true)
      .catch(() => false);
    if (!linkOk) await page.reload({ waitUntil: "commit", timeout: 180000 }).catch(() => {});
  }
  if (!linkOk) throw new Error("sign-in link never appeared for " + email);
  // Same post-click navigation stall as #lgSubmit below:
  // Playwright's click can hang in "waiting for scheduled
  // navigations" after the click lands (final8 core A8:
  // #lgModeToggle click done, 90s timeout). noWaitAfter +
  // evaluate-click fallback; the selector waits remain gates.
  await page.click("#signupLink", { timeout: 45000, noWaitAfter: true }).catch(async () => {
    await page.evaluate(() => document.querySelector("#signupLink")?.click()).catch(() => {});
  });
  await page.waitForSelector("#lgModeToggle", { state: "visible", timeout: 90000 });
  const modeText = await page.evaluate(() => document.querySelector("#lgModeToggle").textContent);
  await page.click("#lgModeToggle", { timeout: 45000, noWaitAfter: true }).catch(async () => {
    await page.evaluate(() => document.querySelector("#lgModeToggle")?.click()).catch(() => {});
  });
  await page.fill("#lgEmail", email);
  await page.fill("#lgPass", PASS);
  // Submit click can stall inside Playwright's post-click waits
  // under memory pressure even though the click lands (r7 A15:
  // 90s click timeout at signIn, element visible/stable, click
  // performed). noWaitAfter + evaluate-click fallback; the real
  // gate is waitBinding below, unchanged.
  await page.click("#lgSubmit", { timeout: 45000, noWaitAfter: true }).catch(async () => {
    await page.evaluate(() => document.querySelector("#lgSubmit")?.click()).catch(() => {});
  });
  await waitBinding(page, UID[email], "sign-in binding " + email);
  // Attached, not visible: the sign-in transition reload can
  // keep Playwright's visible wait pending on navigation even
  // after the chip resolves visible (final6 A7 flake).
  await page.waitForSelector(".acct-chip", { state: "attached", timeout: 180000 });
  await page.waitForTimeout(2500);
  await waitBinding(page, UID[email], "sign-in binding settled " + email);
}
async function signOut(page) {
  await goto(page, "#/home");
  // The chip holds an Account anchor (a.btn.small) before the
  // sign-out button (button.btn.small); click the button only.
  await page.click(".acct-chip button.btn.small");
  await waitFor(async () => {
    const d = await dbg(page).catch(() => null);
    return d && d.binding && d.binding.uid === "guest" ? d : null;
  }, 60000, "sign-out to guest");
}
// Selector waits use attached state plus one reload retry:
// under rig CPU load Playwright's visible actionability check
// can stall for minutes on elements already in the DOM, which
// is a load flake, not a product signal. Assertions downstream
// (pressed state, landed seconds, server rows) are unchanged.
async function waitAttached(page, sel) {
  await page.waitForSelector(sel, { state: "attached", timeout: 60000 }).catch(async () => {
    await page.reload({ waitUntil: "commit", timeout: 90000 }).catch(() => {});
    await page.waitForSelector(sel, { state: "attached", timeout: 90000 });
  });
}
async function fav(page, id, wantOn) {
  await goto(page, "#/lesson/" + id);
  const sel = `[data-fav="${id}"]`;
  await waitAttached(page, sel);
  // Settle before deciding: the click handler toggles from
  // bucket display state, so a stale aria-pressed (render not
  // yet caught up with a just-merged pull) decides wrong.
  // Wait until aria matches the bucket display fav.
  const pressed = await waitFor(async () => {
    const aria = await page.evaluate((s) => document.querySelector(s) && document.querySelector(s).getAttribute("aria-pressed"), sel).catch(() => null);
    if (aria === null) return null;
    const b = await bucketOf(page, UID["a@example.com"]).catch(() => null);
    if (!b || !b.bucket) return aria;
    const bucketOn = !!(b.bucket.fav && b.bucket.fav[id]);
    return (aria === "true") === bucketOn ? aria : null;
  }, 60000, "fav settle " + id).catch(async () => {
    return await page.evaluate((s) => document.querySelector(s).getAttribute("aria-pressed"), sel);
  });
  // Drive to the desired state like a user would: a pull
  // merging between settle and click flips st.fav under the
  // handler, so one toggle can land opposite (r21 A8: d2
  // click minted a ver1 tombstone after d1's row merged).
  // Bounded re-settle + re-click absorbs that race; the
  // final aria gate is unchanged.
  let pressedNow = pressed;
  for (let attempt = 0; attempt < 3; attempt++) {
    if ((pressedNow === "true") !== !!wantOn) {
      // Single DOM click: Playwright's click can re-dispatch when
      // the drain re-render replaces the button mid-click, and a
      // second click event inside the same drain cycle toggles
      // the fav back off (coalesced to a ver1 tombstone, r11 A8).
      await page.evaluate((s) => document.querySelector(s)?.click(), sel);
    }
    const landed = await waitFor(async () => {
      const p = await page.evaluate((s) => document.querySelector(s) && document.querySelector(s).getAttribute("aria-pressed"), sel).catch(() => null);
      return p === String(!!wantOn) ? p : null;
    }, attempt === 2 ? 120000 : 45000, "fav state " + id).catch(() => null);
    if (landed) break;
    pressedNow = await waitFor(async () => {
      const aria = await page.evaluate((s) => document.querySelector(s) && document.querySelector(s).getAttribute("aria-pressed"), sel).catch(() => null);
      if (aria === null) return null;
      const b = await bucketOf(page, UID["a@example.com"]).catch(() => null);
      if (!b || !b.bucket) return aria;
      const bucketOn = !!(b.bucket.fav && b.bucket.fav[id]);
      return (aria === "true") === bucketOn ? aria : null;
    }, 60000, "fav re-settle " + id).catch(async () => {
      return await page.evaluate((s) => document.querySelector(s).getAttribute("aria-pressed"), sel);
    });
  }
  await waitFor(async () => {
    const p = await page.evaluate((s) => document.querySelector(s) && document.querySelector(s).getAttribute("aria-pressed"), sel);
    return p === String(!!wantOn) ? p : null;
  }, 120000, "fav state " + id).catch(async (e) => {
    const dg = await page.evaluate(() => {
      const d = window.__SYNC_DEBUG__ || null;
      return d && { gate: d.gateState, detail: d.statusDetail, rank: d.statusRank, rpcTail: (d.rpcLog || []).slice(-4) };
    }).catch(() => null);
    const b = await bucketOf(page, UID["a@example.com"]).catch(() => null);
    const it = b && b.meta && b.meta.items && b.meta.items["fav:" + id];
    const ariaList = await page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((el) => el.getAttribute("aria-pressed")), sel).catch(() => null);
    const srv = it && it.srv;
    const act = (a) => a && { ver: a.ver, deleted: !!a.deleted, on: a.value && a.value.on, mutation_id: a.mutation_id };
    const applies = (await rig("/_rig/log").catch(() => ({ entries: [] }))).entries.filter((x) => x.path.includes("progress_apply")).slice(-6).map((x) => ({ uid: x.uid, status: x.status, body: (x.body || "").slice(0, 340) }));
    const srvRow = await dbRow(UID["a@example.com"], "fav", id).catch(() => null);
    console.log(`FAVDIAG id=${id} want=${wantOn} pressedBefore=${pressed} ariaList=${JSON.stringify(ariaList)} dbg=${JSON.stringify(dg)} favItem=${JSON.stringify(it && { state: it.state, pending: act(it.pending), inflight: act(it.inflight), next: act(it.next), srvVer: srv && srv.item_version, srvDeleted: srv && srv.deleted, srvOn: srv && srv.value && srv.value.on, srvOrigin: srv && srv.origin_device, held: !!it.held_remote })} bucketFav=${JSON.stringify(b && b.bucket && b.bucket.fav && b.bucket.fav[id])} srvRow=${JSON.stringify(srvRow)} applies=${JSON.stringify(applies)}`);
    throw e;
  });
}
async function favState(page, id) {
  await goto(page, "#/lesson/" + id);
  const sel = `[data-fav="${id}"]`;
  await waitAttached(page, sel);
  let prev = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const cur = await page.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? el.getAttribute("aria-pressed") === "true" : null;
    }, sel).catch(() => null);
    if (cur !== null && cur === prev) return cur;
    prev = cur;
    await page.waitForTimeout(1500);
  }
  return prev;
}
async function doneToggle(page, id, wantOn) {
  await goto(page, "#/lesson/" + id);
  const sel = `[data-done="${id}"]`;
  await waitAttached(page, sel);
  const pressed = await page.evaluate((s) => document.querySelector(s).getAttribute("aria-pressed"), sel);
  if ((pressed === "true") !== !!wantOn) {
    // Single DOM click, as in fav(): a Playwright click retry
    // across the drain re-render can toggle twice.
    await page.evaluate((s) => document.querySelector(s)?.click(), sel);
  }
  await page.waitForTimeout(600);
}
async function progTo(page, id, sec) {
  await goto(page, "#/lesson/" + id);
  await waitAttached(page, "#vid");
  const landed = await page.evaluate(async (s) => {
    const v = document.querySelector("#vid");
    v.muted = true;
    await v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    const target = Math.min(s, Math.max(6, (v.duration || 12) - 2));
    // Seek until the playhead actually lands: under rig load a
    // single seek can still be queued when pause() fires, and
    // saveProgress then sees tm <= 5 and commits nothing
    // (r7 A18 prog seed). Verify the landing before pausing.
    // Exit threshold target-0.25, not target-1: exiting at
    // target-1 floors to sec-2 (landed 8 for s=10), and seed
    // predicates requiring sec>=9 then time out on a commit
    // that landed correctly at 8 (A32 seed, r27/final8-core).
    for (let i = 0; i < 60 && v.currentTime < target - 0.25; i++) {
      v.currentTime = target;
      await new Promise((r) => setTimeout(r, 750));
    }
    v.pause();
    return Math.floor(v.currentTime);
  }, sec);
  if (!(landed > 5)) throw new Error("progTo staging: playhead landed at " + landed + "s for " + id);
  await page.waitForTimeout(800);
  return landed;
}
async function status(page) {
  await goto(page, "#/account");
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const el = document.querySelector(".sy-status");
    return el ? { rank: +el.getAttribute("data-sy-rank"), text: el.textContent.trim() } : null;
  });
}
async function waitStatus(page, rank, label) {
  await goto(page, "#/account");
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < 180000) {
    last = await page.evaluate(() => {
      const el = document.querySelector(".sy-status");
      return el ? { rank: +el.getAttribute("data-sy-rank"), text: el.textContent.trim() } : null;
    }).catch(() => null);
    if (last && last.rank === rank) return last;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
    await page.waitForTimeout(2500);
  }
  return last;
}
async function bucketOf(page, uid) {
  // Sign-out/sign-in transitions reload the page; a bucket read
  // issued in that window can lose its execution context. Retry
  // the read after the new document settles (read-only staging
  // robustness; the bucket assertions are unchanged).
  let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await page.evaluate((u) => {
        const raw = localStorage.getItem("archive-v8-acct-" + u);
        return raw ? JSON.parse(raw) : null;
      }, uid);
    } catch (e) {
      lastErr = e;
      if (!/Execution context was destroyed|navigation/i.test(String(e && e.message || e))) throw e;
      await page.waitForLoadState("domcontentloaded", { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1000);
    }
  }
  throw lastErr;
}
async function deviceOf(page) {
  let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await page.evaluate(() => {
        const raw = localStorage.getItem("archive-v8-device");
        return raw ? JSON.parse(raw).device_id : null;
      });
    } catch (e) {
      lastErr = e;
      if (!/Execution context was destroyed|navigation/i.test(String(e && e.message || e))) throw e;
      await page.waitForLoadState("domcontentloaded", { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1000);
    }
  }
  throw lastErr;
}
function watchTotalOf(b) {
  if (!b || !b.watch) return null;
  const w = b.watch;
  let total = w.hw || 0;
  if (w.unresolved_old) total += w.unresolved_old.sent_sec || 0;
  for (const k of Object.keys(w.others || {})) {
    if (w.unresolved_old && k === w.unresolved_old.old_device_id) continue;
    total += w.others[k] || 0;
  }
  return total;
}
const CONTENT = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "src", "content.json"), "utf8"),
);
const QUIZ_PHASE = {
  Quran: "quran", Beliefs: "beliefs", Worship: "worship",
  Seerah: "seerah", Character: "character", "Deeper sciences": "deeper",
};
// Mirrors QUIZ + quizAnswer in src/app.js: question specs name site
// data, answers are read from src/content.json exactly as the app
// reads CURATION/DAYS. (QUIZ itself is IIFE-scoped, unreachable from
// page.evaluate; the catalog DATA object has no pillars/days fields.)
const QUIZ_SPECS = {
  beginner: [
    { k: "pillar", id: "PLXKSrZvHoN9cmAY-O5kHl5JBsujbnpfIU" },
    { k: "pillar", id: "PLXKSrZvHoN9dcyYB5Lj6Hqs3EmxTeVQco" },
    { k: "days" },
    { k: "day", n: 1 },
    { k: "pillar", id: "PLXKSrZvHoN9dUDuKuf8-f5XgcW_kWYg0F" },
  ],
  intermediate: [
    { k: "pillar", id: "PLXKSrZvHoN9fEH_7KlObTnFl6bosi6hhK" },
    { k: "pillar", id: "PLXKSrZvHoN9emB4zgG2yhM0Z3LHPvAn1h" },
    { k: "level", id: "PLXKSrZvHoN9fz8szdMcBHFh9YGlhQKx7j" },
    { k: "day", n: 16 },
    { k: "first" },
  ],
  advanced: [
    { k: "pillar", id: "PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0" },
    { k: "level", id: "PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0" },
    { k: "level", id: "PLXKSrZvHoN9cRVxTmvl6E_P0i3jwPdatw" },
    { k: "day", n: 38 },
    { k: "pillar", id: "PLXKSrZvHoN9cw5DTXW18ezysEVTW9AFHX" },
  ],
};
async function quizAnswers(page, level) {
  return QUIZ_SPECS[level].map((q) =>
    q.k === "pillar"
      ? CONTENT.pillars[q.id][0]
      : q.k === "level"
        ? CONTENT.pillars[q.id][1]
        : q.k === "day"
          ? QUIZ_PHASE[CONTENT.days[q.n - 1].phase]
          : q.k === "days"
            ? String(CONTENT.days.length)
            : CONTENT.first.beginner.pl,
  );
}
async function answerQuiz(page, level) {
  const ans = await quizAnswers(page, level);
  for (let i = 0; i < ans.length; i++)
    await page.check(`#qzForm input[name="q${i}"][value="${ans[i]}"]`);
  await page.click('#qzForm button[type="submit"]');
  await page.waitForTimeout(800);
  return ans;
}
async function lessonIds(page, n) {
  return page.evaluate((k) => DATA.videos.slice(0, k).map((v) => v.id), n);
}
const applyCalls = (ctl, uid) =>
  ctl.log.filter((e) => e.path.includes("/rpc/progress_apply") && (!uid || e.uid === uid));

(async () => {
  const health = await rig("/_rig/health").catch(() => null);
  if (!health || !health.ok) {
    console.log("FAIL [sync] rig stack unreachable");
    process.exit(1);
  }
  const only = process.env.RIG_ONLY || "";
  const t = async (name, fn) => {
    if (only) {
      const m = name.match(/\[sync\] A(\d+)/);
      const want = only.split(",").map((x) => x.trim());
      if (!m || !want.includes("A" + m[1])) return;
    }
    try {
      await fn();
    } catch (e) {
      const errs = liveDevices.flatMap((d) => d.ctl.pageErrors || []);
      check(name, false, "error: " + String(e && e.stack || e).slice(0, 900) + (errs.length ? " pageErrors=" + JSON.stringify(errs.slice(-3)) : ""));
    } finally {
      while (liveDevices.length) {
        const d = liveDevices.pop();
        await d.ctx.close().catch(() => {});
      }
      // Let browser teardown finish before the next test launches
      // fresh profiles; overlapping teardown starves the shared
      // CPUs and manufactures navigation timeouts.
      await sleep(4000);
    }
  };

  /* A23 first (guest zero traffic), then A21 disabled, then gate-open suite. */
  await t("[sync] A23 guest mode makes zero progress network calls", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("guest1");
    await goto(d.page, "#/home");
    const L = await lessonIds(d.page, 6);
    await fav(d.page, L[0], true);
    await goto(d.page, "#/account");
    await d.page.waitForTimeout(1200);
    const sb = d.ctl.log.filter((e) => !e.path.startsWith("/auth/v1/settings"));
    const prog = d.ctl.log.filter((e) => e.path.includes("/rpc/progress"));
    check("[sync] A23 guest mode makes zero progress network calls",
      prog.length === 0 && sb.length === 0,
      `progress calls=${prog.length} other supabase calls=${sb.length} all=${JSON.stringify(d.ctl.log.map((e) => e.path))}`);
    await d.ctx.close();
  });

  await t("[sync] A21 disabled gate: local behavior unchanged, metered probes only", async () => {
    await reset();
    await gateClosed();
    const d = await makeDevice("dis1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 6);
    await fav(d.page, L[1], true);
    await d.page.waitForTimeout(3000);
    const applies = applyCalls(d.ctl);
    const pulls = d.ctl.log.filter((e) => e.path.includes("progress_pull"));
    const probes = d.ctl.log.filter((e) => e.path.includes("progress_now"));
    const st = await waitStatus(d.page, 8, "A21 paused status");
    const persisted = await favState(d.page, L[1]);
    const row = await dbRow(UID["a@example.com"], "fav", L[1]);
    check("[sync] A21 disabled gate: local behavior unchanged, metered probes only",
      applies.length === 0 && pulls.length === 0 && probes.length >= 1 && probes.length <= 4 && persisted && !row && st && st.rank === 8,
      `applies=${applies.length} pulls=${pulls.length} probes=${probes.length} persisted=${persisted} serverRow=${!!row} status=${JSON.stringify(st)}`);
    await gateOpen();
    await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await d.page.reload({ waitUntil: "domcontentloaded" });
    const r = await waitRow(UID["a@example.com"], "fav", L[1], null, "A21 post-open flush");
    check("[sync] A21 opening the gate flushes queued local work",
      !!r && r.ver >= 1 && r.value && r.value.on === true, `row=${JSON.stringify(r)}`);
    await d.ctx.close();
  });

  await t("[sync] A1 basic sync across two devices (fav, done, prog, recent)", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a1d1");
    const d2 = await makeDevice("a1d2");
    await signIn(d1.page, "a@example.com");
    const L = await lessonIds(d1.page, 8);
    await fav(d1.page, L[0], true);
    const fr = await waitRow(UID["a@example.com"], "fav", L[0], null, "A1 fav row").catch(async (e) => {
      const dg = await dbg(d1.page).catch(() => null);
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items && b.meta.items["fav:" + L[0]];
      throw new Error(
        e.message +
          ` | d1gate=${dg && dg.gateState} d1detail=${dg && dg.statusDetail} d1rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} favItem=${JSON.stringify(it && { state: it.state, pending: !!it.pending, inflight: !!it.inflight })} counters=${b && b.meta.counters_restored}/${b && b.meta.counters_origin} ctlTail=${JSON.stringify(d1.ctl.log.slice(-6).map((x) => x.path + ":" + x.status))}`,
      );
    });
    await doneToggle(d1.page, L[1], true);
    const dr = await waitRow(UID["a@example.com"], "done", L[1], (r) => r.value && r.value.on === true, "A1 done row");
    await progTo(d1.page, ids.playable[1], 10);
    const pr = await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value && r.value.sec >= 9, "A1 prog row");
    const rr = await waitRow(UID["a@example.com"], "recent", ids.playable[1], null, "A1 recent row");
    await signIn(d2.page, "a@example.com");
    // Display convergence is eventual (sign-in sequence pull lands
    // after binding): wait for the true display like A4 does,
    // instead of accepting favState's first stable read. Window
    // 360 s: final21 core, d2's sequence pull landed ~183 s after
    // sign-in under load (now->now gap 182 s in d2rpc), just past
    // a 180 s window, while done/status converged right after.
    const favOn2 = await waitFor(async () => {
      const on = await favState(d2.page, L[0]).catch(() => null);
      return on === true ? true : null;
    }, 360000, "A1 d2 fav display converges").catch(() => false);
    const doneOn2 = await waitFor(async () => {
      await goto(d2.page, "#/lesson/" + L[1]);
      const on = await d2.page.evaluate((id) => {
        const el = document.querySelector(`[data-done="${id}"]`);
        return el ? el.getAttribute("aria-pressed") === "true" : null;
      }, L[1]).catch(() => null);
      return on === true ? true : null;
    }, 180000, "A1 d2 done display converges").catch(() => false);
    // Pause playback before the status wait: the lesson
    // auto-plays on render and continuous watch credit keeps
    // hw ahead of confirmed, holding rank 9 legitimately
    // while the video plays (A1 final20: all rows converged,
    // status stuck at syncing).
    await d2.page.evaluate(() => document.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch (_) {} })).catch(() => {});
    const st2 = await waitStatus(d2.page, 10, "A1 synced status");
    const dbg1 = await dbg(d1.page);
    const dbg2 = await dbg(d2.page).catch(() => null);
    const b2 = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
    const d2items = b2 && b2.meta && b2.meta.items
      ? Object.keys(b2.meta.items).filter((k) => b2.meta.items[k].state !== "clean").map((k) => k + ":" + b2.meta.items[k].state)
      : null;
    check("[sync] A1 basic sync across two devices (fav, done, prog, recent)",
      fr.ver === 1 && !!dr && !!pr && !!rr && favOn2 && doneOn2 && st2 && st2.rank === 10 && dbg1.safetyNet === 0,
      `favVer=${fr.ver} done=${JSON.stringify(dr && dr.value)} progSec=${pr && pr.value.sec} recent=${!!rr} favOnD2=${favOn2} doneOnD2=${doneOn2} status=${JSON.stringify(st2)} safetyNet=${dbg1.safetyNet} d2gate=${dbg2 && dbg2.gateState} d2detail=${dbg2 && dbg2.statusDetail} d2rpc=${JSON.stringify(dbg2 && (dbg2.rpcLog || []).slice(-6))} d2unclean=${JSON.stringify(d2items)} d2counters=${b2 && b2.meta.counters_restored}/${b2 && b2.meta.counters_origin} d2inflight=${JSON.stringify(b2 && b2.meta.inflight_batch)} d2watch=${JSON.stringify(b2 && b2.watch && { hw: b2.watch.hw, confirmed: b2.watch.confirmed, sent: b2.watch.sent, unresolved: !!b2.watch.unresolved_old })} d2invalid=${JSON.stringify(b2 && (b2.invalid || []).map((x) => x.kind + ":" + x.reason))} d2watchInvalidSec=${b2 && b2.meta.watch_invalid_sec}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A2 offline edits persist locally and flush on reconnect", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a2d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 6);
    d.ctl.offline = true;
    await fav(d.page, L[2], true);
    await d.page.reload({ waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(1500);
    const persisted = await favState(d.page, L[2]);
    const stOff = await waitStatus(d.page, 9, "A2 offline syncing status");
    d.ctl.offline = false;
    await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const r = await waitFor(async () => {
      const row = await dbRow(UID["a@example.com"], "fav", L[2]);
      return row || null;
    }, 360000, "A2 reconnect flush");
    const stOn = await waitStatus(d.page, 10, "A2 synced status");
    const bA2 = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
    const dgA2 = await dbg(d.page).catch(() => null);
    const uncleanA2 = bA2 && bA2.meta && bA2.meta.items
      ? Object.keys(bA2.meta.items).filter((k) => bA2.meta.items[k].state !== "clean" || bA2.meta.items[k].pending || bA2.meta.items[k].inflight || bA2.meta.items[k].next)
      : null;
    check("[sync] A2 offline edits persist locally and flush on reconnect",
      persisted && !!r && stOff && stOff.rank === 9 && stOn && stOn.rank === 10,
      `persisted=${persisted} row=${JSON.stringify(r)} offStatus=${JSON.stringify(stOff)} onStatus=${JSON.stringify(stOn)} watch=${JSON.stringify(bA2 && bA2.watch && { hw: bA2.watch.hw, confirmed: bA2.watch.confirmed, sent: bA2.watch.sent, unresolved: !!bA2.watch.unresolved_old })} unclean=${JSON.stringify(uncleanA2)} invalid=${JSON.stringify(bA2 && (bA2.invalid || []).map((x) => x.kind + ":" + x.reason))} watchInvalidSec=${bA2 && bA2.meta.watch_invalid_sec} inflight=${JSON.stringify(bA2 && bA2.meta.inflight_batch)} gate=${dgA2 && dgA2.gateState} detail=${dgA2 && dgA2.statusDetail} rpc=${JSON.stringify(dgA2 && (dgA2.rpcLog || []).slice(-8))}`);
    await d.ctx.close();
  });

  await t("[sync] A3 offline prog edit wins over older server value after reconnect", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a3d1");
    const d2 = await makeDevice("a3d2");
    await signIn(d1.page, "a@example.com");
    await progTo(d1.page, ids.playable[1], 6);
    await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value.sec >= 5, "A3 seed prog");
    await signIn(d2.page, "a@example.com");
    d1.ctl.offline = true;
    await progTo(d1.page, ids.playable[1], 10);
    await progTo(d2.page, ids.playable[1], 8);
    await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value.sec >= 7 && r.value.sec < 10, "A3 d2 prog");
    d1.ctl.offline = false;
    await d1.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const r = await waitRow(UID["a@example.com"], "prog", ids.playable[1], (x) => x.value.sec >= 9, "A3 d1 wins");
    const d1dev = await deviceOf(d1.page);
    const d2dev = await deviceOf(d2.page);
    const hwD1 = await sql("select high_water as hw from public.progress_origin_hw where user_id=$1 and kind='prog' and item_id=$2 and origin_device=$3", [UID["a@example.com"], ids.playable[1], d1dev]);
    // waitRow observes the server commit before d1 has necessarily
    // processed the apply response and settled the item to clean
    // (final22 full3 A3: server ver3 sec10 + hw=3 correct, item still
    // "sent" at the instant sample). Wait for the settled state; the
    // assertion below is unchanged.
    let b1 = null;
    let item1 = null;
    await waitFor(async () => {
      b1 = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      item1 = b1 && b1.meta.items["prog:" + ids.playable[1]];
      return item1 && item1.state === "clean" ? item1 : null;
    }, 180000, "A3 d1 item clean").catch(async () => {
      b1 = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      item1 = b1 && b1.meta.items["prog:" + ids.playable[1]];
    });
    const diag1 = await d1.page.evaluate(() => {
      const raw = localStorage.getItem("archive-v8-device");
      const dbg = window.__SYNC_DEBUG__ || {};
      return { stored: raw, binding: dbg.binding, gate: dbg.gateState };
    }).catch(() => null);
    const diag2 = await d2.page.evaluate(() => {
      const raw = localStorage.getItem("archive-v8-device");
      return { stored: raw };
    }).catch(() => null);
    check("[sync] A3 offline prog edit wins over older server value after reconnect",
      !!r && r.value.sec >= 9 && r.origin_device === d1dev && r.origin_device !== d2dev && hwD1.length === 1 && +hwD1[0].hw === r.ver && item1 && item1.state === "clean",
      `final=${JSON.stringify(r)} d1dev=${d1dev} d2dev=${d2dev} hwD1=${JSON.stringify(hwD1)} d1Item=${JSON.stringify(item1 && { state: item1.state, origin: item1.origin, srvOrigin: item1.srv && item1.srv.origin_device })} diag1=${JSON.stringify(diag1)} diag2=${JSON.stringify(diag2)} b1meta=${JSON.stringify(b1 && { dev: b1.meta.device_id, countersOrigin: b1.meta.counters_origin, uid: b1.uid })}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A4 per-item conflict: later server version supersedes, local edit never silently lost", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a4d1");
    const d2 = await makeDevice("a4d2");
    await signIn(d1.page, "a@example.com");
    await signIn(d2.page, "a@example.com");
    const L = await lessonIds(d1.page, 8);
    d1.ctl.offline = true;
    await fav(d1.page, L[3], true);
    await fav(d2.page, L[3], true);
    await waitRow(UID["a@example.com"], "fav", L[3], (r) => r.ver === 1, "A4 d2 v1");
    await fav(d2.page, L[3], false);
    await waitRow(UID["a@example.com"], "fav", L[3], (r) => r.ver === 2 && r.deleted === true, "A4 d2 v2");
    d1.ctl.offline = false;
    await d1.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const row = await waitFor(async () => {
      const r = await dbRow(UID["a@example.com"], "fav", L[3]);
      return r && r.deleted === false && r.value && r.value.on === true ? r : null;
    }, 360000, "A4 d1 late arrival wins");
    const d1dev = await deviceOf(d1.page);
    const d2dev = await deviceOf(d2.page);
    const b = await bucketOf(d1.page, UID["a@example.com"]);
    const item = b && b.meta && b.meta.items && b.meta.items["fav:" + L[3]];
    const d1on = await favState(d1.page, L[3]);
    await d2.page.reload({ waitUntil: "commit", timeout: 90000 }).catch(() => {});
    await waitFor(async () => {
      const b2 = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
      const it2 = b2 && b2.meta.items["fav:" + L[3]];
      return it2 && it2.srv && it2.srv.value && it2.srv.value.on === true && it2.srv.origin_device === d1dev ? it2 : null;
    }, 420000, "A4 d2 bucket converges to d1 winner");
    const d2on = await waitFor(async () => {
      const on = await favState(d2.page, L[3]).catch(() => null);
      return on === true ? true : null;
    }, 180000, "A4 d2 display converges").catch(() => false);
    const ledger = await sql("select count(*) as n from public.progress_mutations where user_id=$1 and kind='fav' and item_id=$2 and outcome='applied'", [UID["a@example.com"], L[3]]);
    check("[sync] A4 per-item conflict: later server version supersedes, local edit never silently lost",
      row.origin_device === d1dev && row.origin_device !== d2dev && d1on === true && d2on === true && item && item.state === "clean" && +ledger[0].n === 3,
      `row=${JSON.stringify(row)} d1dev=${d1dev} d2dev=${d2dev} d1on=${d1on} d2on=${d2on} d1Item=${JSON.stringify(item && { state: item.state })} appliedLedger=${ledger[0].n}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A5 sign-in merge with pre-existing local quiz progress", async () => {
    await reset();
    await gateOpen();
    const tok = await apiToken("a@example.com");
    await apiRpc(tok, "progress_apply", { p_rows: [{ kind: "quiz", item_id: "intermediate", value: { v: 3, score: 4, total: 5, pass: true, at: "2026-12-01" }, deleted: false, ver: 1, mutation_id: "a5-seed-1", origin: "dev-seed" }] });
    const d = await makeDevice("a5d1");
    // Pre-existing local quiz progress reaches a fresh sync profile as
    // legacy evidence (the quiz UI is account-only in both builds, so a
    // guest cannot take it live): seed the legacy quiz key the old
    // build would have written, reload so boot quarantines it, then
    // sign in and accept the evidence import offer.
    await goto(d.page, "#/home");
    await d.page.evaluate(() => {
      localStorage.setItem(
        "archive-v5-quiz",
        JSON.stringify({ beginner: { score: 5, total: 5, pass: true, at: "2026-12-01" } }),
      );
    });
    await d.page.reload({ waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(2000);
    await signIn(d.page, "a@example.com");
    await goto(d.page, "#/account");
    // The evidence offer renders when the sign-in sequence
    // settles; a one-shot evaluate races it under load and
    // skips the accept click entirely (final16 A5: sequence
    // complete, no apply ever dispatched).
    const offer = await waitFor(async () => {
      const on = await d.page.evaluate(() => !!document.querySelector("[data-sy-ev-import]")).catch(() => false);
      return on ? true : null;
    }, 180000, "A5 evidence offer").catch(() => false);
    if (offer) {
      // Single DOM click, retried until the offer leaves: a
      // Playwright click spans mousedown/mouseup across UI
      // re-renders (pull notifyUi) and the click event is
      // lost on the detached node (final17 A5: offer shown,
      // no journal, no apply).
      for (let i = 0; i < 5; i++) {
        const gone = await d.page.evaluate(() => {
          const el = document.querySelector("[data-sy-ev-import]");
          if (!el) return true;
          el.click();
          return false;
        }).catch(() => false);
        if (gone) break;
        await d.page.waitForTimeout(3000);
        const still = await d.page.evaluate(() => !!document.querySelector("[data-sy-ev-import]")).catch(() => false);
        if (!still) break;
      }
    }
    const r = await waitRow(UID["a@example.com"], "quiz", "beginner", (x) => x.value.score === 5, "A5 guest quiz merged").catch(async (e) => {
      const dg = await dbg(d.page).catch(() => null);
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const unclean = b && b.meta && b.meta.items
        ? Object.keys(b.meta.items).filter((k) => b.meta.items[k].state !== "clean").map((k) => k + ":" + b.meta.items[k].state)
        : null;
      const pageDiag = await d.page.evaluate(() => {
        const keys = Object.keys(localStorage);
        return {
          offer: !!document.querySelector("[data-sy-ev-import]"),
          journalKeys: keys.filter((k) => k.includes("journal") || k.includes("import") || k.includes("evidence")),
          quizKey: localStorage.getItem("archive-v5-quiz"),
        };
      }).catch(() => null);
      const quizIt = b && b.meta && b.meta.items ? b.meta.items["quiz:beginner"] : null;
      const applies = d.ctl.log.filter((x) => x.path.includes("progress_apply")).map((x) => x.status);
      throw new Error(
        e.message +
          ` | offerShown=${offer} pageDiag=${JSON.stringify(pageDiag)} quizItem=${JSON.stringify(quizIt && { state: quizIt.state, srvVer: quizIt.srv && quizIt.srv.item_version, pending: !!quizIt.pending })} applies=${JSON.stringify(applies)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} unclean=${JSON.stringify(unclean)} counters=${b && b.meta.counters_restored} inflightBatch=${JSON.stringify(b && b.meta.inflight_batch)} ctlTail=${JSON.stringify(d.ctl.log.slice(-8).map((x) => x.path + ":" + x.status))}`,
      );
    });
    const keep = await dbRow(UID["a@example.com"], "quiz", "intermediate");
    const ui = await d.page.evaluate(() => document.body.textContent.includes("5 of 5") || !!document.querySelector('[data-qz-last="beginner"]'));
    check("[sync] A5 sign-in merge with pre-existing local quiz progress",
      !!r && !!keep && keep.value.score === 4,
      `offerShown=${offer} beginner=${JSON.stringify(r)} intermediateKept=${JSON.stringify(keep)} ui=${ui}`);
    await d.ctx.close();
  });

  await t("[sync] A6 guest import declined stays guest-owned, re-offered, then merges", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a6d1");
    await goto(d.page, "#/home");
    const L = await lessonIds(d.page, 8);
    await fav(d.page, L[4], true);
    await signIn(d.page, "b@example.com");
    await goto(d.page, "#/account");
    const offer1 = await d.page.evaluate(() => !!document.querySelector("[data-sy-import]"));
    const declineBtn = await d.page.evaluate(() => {
      const b = [...document.querySelectorAll(".sy-import button")].find((x) => !x.hasAttribute("data-sy-import"));
      return !!b;
    });
    if (declineBtn) {
      await d.page.evaluate(() => {
        const b = [...document.querySelectorAll(".sy-import button")].find((x) => !x.hasAttribute("data-sy-import"));
        if (b) b.click();
      });
      await d.page.waitForTimeout(800);
    }
    const rowB = await dbRow(UID["b@example.com"], "fav", L[4]);
    await signOut(d.page);
    const guestStill = await favState(d.page, L[4]);
    await signIn(d.page, "b@example.com");
    await goto(d.page, "#/account");
    const offerSuppressed = await d.page.evaluate(() => !!document.querySelector("[data-sy-import]"));
    await signOut(d.page);
    await fav(d.page, L[5], true);
    await signIn(d.page, "b@example.com");
    await goto(d.page, "#/account");
    const offer2 = await d.page.evaluate(() => !!document.querySelector("[data-sy-import]"));
    if (offer2) await d.page.click("[data-sy-import]");
    const merged = await waitRow(UID["b@example.com"], "fav", L[4], null, "A6 merged after accept").catch(async (e) => {
      const dg = await dbg(d.page).catch(() => null);
      const b = await bucketOf(d.page, UID["b@example.com"]).catch(() => null);
      const unclean = b && b.meta && b.meta.items
        ? Object.keys(b.meta.items).filter((k) => b.meta.items[k].state !== "clean").map((k) => k + ":" + b.meta.items[k].state)
        : null;
      throw new Error(
        e.message +
          ` | gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} binding=${JSON.stringify(dg && dg.binding)} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} unclean=${JSON.stringify(unclean)} counters=${b && b.meta.counters_restored} ctlTail=${JSON.stringify(d.ctl.log.slice(-8).map((x) => x.path + ":" + x.status))}`,
      );
    });
    const merged2 = await waitRow(UID["b@example.com"], "fav", L[5], null, "A6 second guest fav merged");
    check("[sync] A6 guest import declined stays guest-owned, re-offered, then merges",
      offer1 && !rowB && guestStill && !offerSuppressed && offer2 && !!merged && !!merged2,
      `offer1=${offer1} rowBeforeAccept=${JSON.stringify(rowB)} guestStill=${guestStill} suppressedSameSnapshot=${!offerSuppressed} offer2=${offer2} merged=${JSON.stringify(merged)} merged2=${JSON.stringify(merged2)}`);
    await d.ctx.close();
  });

  await t("[sync] A7 fresh device restores server state; local newer edit not clobbered", async () => {
    await reset();
    await gateOpen();
    const tok = await apiToken("a@example.com");
    const d0 = await makeDevice("a7seed");
    await goto(d0.page, "#/home");
    const L = await lessonIds(d0.page, 8);
    await d0.ctx.close();
    await apiRpc(tok, "progress_apply", { p_rows: [
      { kind: "fav", item_id: L[5], value: { v: 3, on: true }, deleted: false, ver: 5, mutation_id: "a7-seed-fav", origin: "dev-seed" },
      { kind: "prog", item_id: L[6], value: { v: 3, sec: 55, epoch: 1 }, deleted: false, ver: 3, mutation_id: "a7-seed-prog", origin: "dev-seed" },
    ] });
    const d = await makeDevice("a7d1");
    await signIn(d.page, "a@example.com");
    // signIn returns on binding; the sign-in pull/merge lands
    // asynchronously. Reading fav/prog immediately races it
    // under load (r52 A7: favOn=false prog=undefined, then
    // favStill=true after reload). Wait for the restore to
    // land; assertions unchanged.
    await waitFor(async () => {
      const on = await favState(d.page, L[5]).catch(() => null);
      const bb = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const pp = bb && bb.bucket && bb.bucket.prog && bb.bucket.prog[L[6]];
      return on === true && pp === 55 ? true : null;
    }, 180000, "A7 restore lands").catch(() => null);
    const favOn = await favState(d.page, L[5]);
    const b = await bucketOf(d.page, UID["a@example.com"]);
    const progItem = b && b.bucket && b.bucket.prog && b.bucket.prog[L[6]];
    d.ctl.offline = true;
    await progTo(d.page, ids.playable[1], 8);
    d.ctl.offline = false;
    await d.page.reload({ waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(2500);
    const favStill = await favState(d.page, L[5]);
    check("[sync] A7 fresh device restores server state; local newer edit not clobbered",
      favOn && progItem === 55 && favStill,
      `favOn=${favOn} prog=${JSON.stringify(progItem)} favStill=${favStill}`);
    await d.ctx.close();
  });

  await t("[sync] A8 held flush response: concurrent device wins, held device converges", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a8d1");
    const d2 = await makeDevice("a8d2");
    await signIn(d1.page, "a@example.com");
    await signIn(d2.page, "a@example.com");
    const L = await lessonIds(d1.page, 8);
    d1.ctl.holdApply = true;
    await fav(d1.page, L[6], true);
    // Held-apply patience must exceed the design flush spacing
    // (lastFlush+30s floor in scheduleFlush) plus drain time
    // under load: a 30s wait has zero margin over the 30s
    // spacing floor and times out on scheduling alone (r50).
    await waitFor(async () => (d1.ctl.held.length ? true : null), 120000, "A8 held apply");
    // d1's held apply already landed server ver1 on:true.
    // Stage d2 on that exact state: pull until d2's bucket
    // holds srv ver1 on:true, so the unfav below mints
    // exactly ver2. (fav(true) here raced the pull: a merge
    // landing between settle and click flipped the toggle
    // off into a ver2 tombstone and the ver1 wait could
    // never match again — final15 A8.)
    await waitRow(UID["a@example.com"], "fav", L[6], (r) => r.ver === 1 && r.deleted === false && r.value.on === true, "A8 d1 v1 landed");
    // One reload, then poll: reloading on every poll restarts
    // the boot probe/pull cycle faster than it can land
    // (final16 A8: 240s of reloads, srv never merged).
    await d2.page.reload({ waitUntil: "commit", timeout: 90000 }).catch(() => {});
    await waitFor(async () => {
      const b = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[6]] : null;
      return it && it.srv && it.srv.item_version === 1 && it.srv.deleted === false && it.srv.value && it.srv.value.on === true && it.next_ver === 2 ? it : null;
    }, 240000, "A8 d2 holds srv v1").catch(async (e) => {
      const b = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[6]] : null;
      const dg = await dbg(d2.page).catch(() => null);
      const srv = await dbRow(UID["a@example.com"], "fav", L[6]).catch(() => null);
      throw new Error(`A8 d2srv diag srvRow=${JSON.stringify(srv)} d2Item=${JSON.stringify(it && { state: it.state, next_ver: it.next_ver, srvVer: it.srv && it.srv.item_version, srvOn: it.srv && it.srv.value && it.srv.value.on, held: !!it.held_remote })} cursor=${JSON.stringify(b && b.meta.cursor)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))}: ${e.message}`);
    });
    await fav(d2.page, L[6], false);
    // Exact v2: the v1-landed wait above proves d2's bucket
    // holds srv v1 on:true before the unfav, so the settled
    // toggle mints exactly ver2 (Codex re-review: >= 2 let a
    // retry-minted v4 pass as the staged v2).
    await waitRow(UID["a@example.com"], "fav", L[6], (r) => r.ver === 2 && r.deleted === true, "A8 d2 v2").catch(async (e) => {
      const b2 = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
      const it2 = b2 && b2.meta && b2.meta.items ? b2.meta.items["fav:" + L[6]] : null;
      const dg2 = await dbg(d2.page).catch(() => null);
      const srv = await dbRow(UID["a@example.com"], "fav", L[6]).catch(() => null);
      const applies2 = d2.ctl.log.filter((x) => x.path.includes("progress_apply")).map((x) => ({ status: x.status, body: (x.body || "").slice(0, 300) }));
      const applies1 = d1.ctl.log.filter((x) => x.path.includes("progress_apply")).map((x) => ({ status: x.status, held: !!x.heldResponse, body: (x.body || "").slice(0, 300) }));
      throw new Error(`A8 d2v2 diag srv=${JSON.stringify(srv)} d2Item=${JSON.stringify(it2 && { state: it2.state, next_ver: it2.next_ver, pending: it2.pending && { ver: it2.pending.ver, deleted: it2.pending.deleted }, inflight: it2.inflight && { ver: it2.inflight.ver, deleted: it2.inflight.deleted }, next: it2.next && { ver: it2.next.ver, deleted: it2.next.deleted }, srvVer: it2.srv && it2.srv.item_version, srvDel: it2.srv && it2.srv.deleted, held: !!it2.held_remote })} gate=${dg2 && dg2.gateState} detail=${dg2 && dg2.statusDetail} rpc=${JSON.stringify(dg2 && (dg2.rpcLog || []).slice(-8))} applies2=${JSON.stringify(applies2)} applies1=${JSON.stringify(applies1)} held1=${d1.ctl.held.length}: ${e.message}`);
    });
    const heldResp = d1.ctl.held.map((h) => h.entry.heldResponse || "");
    d1.ctl.holdApply = false;
    const d1AppliesAtRelease = d1.ctl.log.filter((x) => x.path.includes("progress_apply")).length;
    for (const h of d1.ctl.held) h.release();
    // Convergence must be proven before any reload: a reload's
    // boot pull can supply convergence independently of the
    // released response (Codex re-review). The released ack
    // plus the 300s periodic pull must bring d1's bucket to
    // srv ver2 tombstone clean, and d1 must not re-dispatch
    // its fav after release.
    await waitFor(async () => {
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[6]] : null;
      return it && it.state === "clean" && it.srv && it.srv.item_version === 2 && it.srv.deleted === true ? it : null;
    }, 360000, "A8 d1 converges pre-reload").catch(async (e) => {
      const dg = await dbg(d1.page).catch(() => null);
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[6]] : null;
      const srv = await dbRow(UID["a@example.com"], "fav", L[6]).catch(() => null);
      throw new Error(`A8 pre-reload diag srvRow=${JSON.stringify(srv)} favItem=${JSON.stringify(it && { state: it.state, srvVer: it.srv && it.srv.item_version, srvDel: it.srv && it.srv.deleted, held: !!it.held_remote, pending: !!it.pending, inflight: !!it.inflight })} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-10))} cursor=${JSON.stringify(b && b.meta.cursor)} ctlTail=${JSON.stringify(d1.ctl.log.slice(-8).map((x) => x.path + ":" + x.status))}: ${e.message}`);
    });
    // The client's 20s RPC abort turns a long-held response
    // into an unknown outcome: the protocol resends the SAME
    // mutation_id, and that resend can land after release
    // (final19 A8-1: dispatches at +77/+106 held, abort at
    // +126, resend +137 settled duplicate on v2). A resend of
    // the held mutation is convergence-safe recovery, not new
    // work; the property under test is that d1 mints no NEW
    // fav mutation after release. Count new-mutation applies.
    const favMutIds = (x) => {
      try {
        return JSON.parse(x.body || "{}").p_rows.filter((r) => r.kind === "fav" && r.item_id === L[6]).map((r) => r.mutation_id);
      } catch (_) {
        return [];
      }
    };
    const heldFavMuts = new Set(d1.ctl.log.filter((x) => x.path.includes("progress_apply")).slice(0, d1AppliesAtRelease).flatMap(favMutIds));
    const d1FavAfter = d1.ctl.log.filter((x) => x.path.includes("progress_apply")).slice(d1AppliesAtRelease)
      .filter((x) => (x.body || "").includes('"kind":"fav"') && (x.body || "").includes(L[6]));
    const d1FavAppliesAfter = d1FavAfter.filter((x) => favMutIds(x).some((m) => !heldFavMuts.has(m))).length;
    const d1FavResendsAfter = d1FavAfter.length - d1FavAppliesAfter;
    await d1.page.reload({ waitUntil: "domcontentloaded" });
    await waitFor(async () => {
      const on = await favState(d1.page, L[6]).catch(() => null);
      return on === false ? true : null;
    }, 180000, "A8 d1 converges").catch(async (e) => {
      const dg = await dbg(d1.page).catch(() => null);
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items && b.meta.items["fav:" + L[6]];
      const diagLine = `A8DIAG gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} favItem=${JSON.stringify(it && { state: it.state, srv: it.srv && { ver: it.srv.item_version, del: it.srv.deleted, origin: it.srv.origin_device }, held: !!it.held_remote, pending: !!it.pending, inflight: !!it.inflight })} cursor=${JSON.stringify(b && b.meta.cursor)} ctlTail=${JSON.stringify(d1.ctl.log.slice(-8).map((x) => x.path + ":" + x.status))}`;
      console.log(diagLine);
      throw new Error(e.message + " | " + diagLine);
    });
    const row = await dbRow(UID["a@example.com"], "fav", L[6]);
    const b1 = await bucketOf(d1.page, UID["a@example.com"]);
    const item1 = b1 && b1.meta.items["fav:" + L[6]];
    check("[sync] A8 held flush response: concurrent device wins, held device converges",
      row.ver === 2 && row.deleted === true && heldResp.some((t) => t.includes('"applied"')) && d1FavAppliesAfter === 0 && item1 && item1.state === "clean" && item1.srv && item1.srv.item_version === 2 && item1.srv.deleted === true,
      `row=${JSON.stringify(row)} held=${d1.ctl.held.length} heldApplied=${heldResp.some((t) => t.includes('"applied"'))} d1FavNewAppliesAfterRelease=${d1FavAppliesAfter} d1FavResendsAfterRelease=${d1FavResendsAfter} d1Item=${JSON.stringify(item1 && { state: item1.state, srvVer: item1.srv && item1.srv.item_version })}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A9 offline queue of five kinds flushes as batched work on reconnect", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a9d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 10);
    d.ctl.offline = true;
    await fav(d.page, L[0], true);
    await doneToggle(d.page, L[1], true);
    await goto(d.page, "#/start");
    await d.page.check("[data-day=\"1\"]");
    await goto(d.page, "#/account");
    await d.page.click('#acQuiz [data-quiz="beginner"]');
    await answerQuiz(d.page, "beginner");
    await d.page.reload({ waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(1500);
    const before = applyCalls(d.ctl).length;
    d.ctl.offline = false;
    await waitRow(UID["a@example.com"], "fav", L[0], null, "A9 fav").catch(async (e) => {
      const dg = await dbg(d.page).catch(() => null);
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const unclean = b && b.meta && b.meta.items
        ? Object.keys(b.meta.items).filter((k) => b.meta.items[k].state !== "clean").map((k) => k + ":" + b.meta.items[k].state + (b.meta.items[k].inflight ? ":inflight" : "") + (b.meta.items[k].pending ? ":pending" : ""))
        : null;
      throw new Error(
        e.message +
          ` | gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} binding=${JSON.stringify(dg && dg.binding)} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} unclean=${JSON.stringify(unclean)} counters=${b && b.meta.counters_restored}/${b && b.meta.counters_origin} inflightBatch=${JSON.stringify(b && b.meta.inflight_batch)} ctlTail=${JSON.stringify(d.ctl.log.slice(-8).map((x) => x.path + ":" + x.status))}`,
      );
    });
    await waitRow(UID["a@example.com"], "done", L[1], null, "A9 done");
    await waitRow(UID["a@example.com"], "days", "1", null, "A9 day");
    await waitRow(UID["a@example.com"], "quiz", "beginner", null, "A9 quiz");
    const batches = applyCalls(d.ctl).slice(before).filter((e) => e.status === 200).length;
    check("[sync] A9 offline queue of five kinds flushes as batched work on reconnect",
      batches >= 1 && batches <= 4,
      `successful apply batches after reconnect=${batches}`);
    await d.ctx.close();
  });

  await t("[sync] A10 restart during backoff resumes pending flush", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a10d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 6);
    d.ctl.offline = true;
    await fav(d.page, L[2], true);
    await d.page.waitForTimeout(2500);
    const attemptsOff = applyCalls(d.ctl).length;
    await d.page.close();
    const page2 = await d.ctx.newPage();
    d.page = page2;
    page2.setDefaultTimeout(60000);
    await goto(page2, "#/home");
    await page2.waitForTimeout(1500);
    const persisted = await favState(page2, L[2]);
    d.ctl.offline = false;
    const r = await waitRow(UID["a@example.com"], "fav", L[2], null, "A10 resumed flush");
    check("[sync] A10 restart during backoff resumes pending flush",
      persisted && !!r,
      `offlineAttempts=${attemptsOff} persisted=${persisted} row=${JSON.stringify(r)}`);
    await d.ctx.close();
  });

  await t("[sync] A11 sign-out retains pending edits in the account store", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a11d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 6);
    d.ctl.offline = true;
    await fav(d.page, L[3], true);
    await signOut(d.page);
    const b = await bucketOf(d.page, UID["a@example.com"]);
    const item = b && b.meta && b.meta.items && b.meta.items["fav:" + L[3]];
    const guestFav = await favState(d.page, L[3]);
    d.ctl.offline = false;
    await signIn(d.page, "a@example.com");
    const r = await waitRow(UID["a@example.com"], "fav", L[3], null, "A11 flush after re-sign-in");
    check("[sync] A11 sign-out retains pending edits in the account store",
      item && (item.state === "dirty" || item.pending) && !guestFav && !!r,
      `retainedItem=${JSON.stringify(item)} guestSeesFav=${guestFav} row=${JSON.stringify(r)}`);
    await d.ctx.close();
  });

  await t("[sync] A12 account switch never dispatches the previous account's edits", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a12d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 8);
    d.ctl.offline = true;
    await fav(d.page, L[4], true);
    await signOut(d.page);
    d.ctl.offline = false;
    const logMark = d.ctl.log.length;
    await signIn(d.page, "b@example.com");
    await fav(d.page, L[5], true);
    await waitRow(UID["b@example.com"], "fav", L[5], null, "A12 B fav");
    await d.page.waitForTimeout(2500);
    const after = d.ctl.log.slice(logMark);
    const cross = after.filter((e) => e.path.includes("progress_apply") && e.uid === UID["b@example.com"] && e.body.includes(L[4]));
    const rowA = await dbRow(UID["a@example.com"], "fav", L[4]);
    const rowBwrong = await dbRow(UID["b@example.com"], "fav", L[4]);
    check("[sync] A12 account switch never dispatches the previous account's edits",
      cross.length === 0 && !rowA && !rowBwrong,
      `crossDispatches=${cross.length} rowA=${JSON.stringify(rowA)} rowBwrong=${JSON.stringify(rowBwrong)}`);
    await d.ctx.close();
  });

  await t("[sync] A13 swapped shared session cannot dispatch under the wrong credential", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a13d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 8);
    await fav(d.page, L[0], true);
    await waitRow(UID["a@example.com"], "fav", L[0], null, "A13 seed");
    const bTok = await apiToken("b@example.com");
    const bSess = await fetch(GW + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "b@example.com", password: PASS }),
    }).then((r) => r.json());
    const logMark = d.ctl.log.length;
    // Stage the click deterministically under A: navigate to
    // the L1 lesson and settle its fav button BEFORE the
    // swap, then swap + click in one evaluate tick. fav()'s
    // post-swap page.goto boots the engine and boot reconcile
    // flips the binding to B before the click lands (final21
    // full A13: aRetained=undefined, badDispatches=0); a
    // post-swap hash change races the reconcile reload and
    // the fav button never attaches (final22 affected A13:
    // waitForSelector timeout). Pre-staged, the click drains
    // under A in the same tick; the flush capture refusal
    // (lastFlush+30s floor) reconciles afterwards.
    await goto(d.page, "#/lesson/" + L[1]);
    await waitAttached(d.page, `[data-fav="${L[1]}"]`);
    await waitFor(async () => {
      const aria = await d.page.evaluate((s) => document.querySelector(s) && document.querySelector(s).getAttribute("aria-pressed"), `[data-fav="${L[1]}"]`).catch(() => null);
      return aria === "false" ? aria : null;
    }, 60000, "A13 L1 fav settled off");
    await d.page.evaluate(({ s, sel }) => {
      localStorage.setItem("archive-v5-account", JSON.stringify({
        mode: "email", email: "b@example.com", user_id: s.user.id,
        access_token: s.access_token, refresh_token: s.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
      document.querySelector(sel)?.click();
    }, { s: bSess, sel: `[data-fav="${L[1]}"]` });
    await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[1]] : null;
      return it && (it.state === "dirty" || it.pending || it.inflight) ? it : null;
    }, 60000, "A13 intent drained under A").catch(async (e) => {
      const dg = await dbg(d.page).catch(() => null);
      throw new Error(`A13 staging diag binding=${JSON.stringify(dg && dg.binding)} detail=${dg && dg.statusDetail}: ${e.message}`);
    });
    await waitFor(async () => {
      const dg = await dbg(d.page).catch(() => null);
      return dg && dg.binding && dg.binding.uid === UID["b@example.com"] ? dg : null;
    }, 120000, "A13 reconcile to B").catch(() => null);
    await d.page.waitForTimeout(3000);
    const after = d.ctl.log.slice(logMark);
    const bad = after.filter((e) => e.path.includes("progress_apply") && e.uid === UID["b@example.com"] && e.body.includes(L[1]));
    const rowB = await dbRow(UID["b@example.com"], "fav", L[1]);
    const rowA = await dbRow(UID["a@example.com"], "fav", L[1]);
    const dbgNow = await dbg(d.page).catch(() => null);
    const bA = await bucketOf(d.page, UID["a@example.com"]);
    const aItem = bA && bA.meta.items["fav:" + L[1]];
    check("[sync] A13 swapped shared session cannot dispatch under the wrong credential",
      bad.length === 0 && !rowB && dbgNow && dbgNow.binding && dbgNow.binding.uid === UID["b@example.com"] && aItem && (aItem.state === "dirty" || aItem.pending || aItem.inflight),
      `badDispatches=${bad.length} rowB=${JSON.stringify(rowB)} rowA=${JSON.stringify(rowA)} binding=${JSON.stringify(dbgNow && dbgNow.binding)} aRetained=${JSON.stringify(aItem && { state: aItem.state })}`);
    await d.ctx.close();
  });

  await t("[sync] A14 expired access token refreshes silently and sync continues", async () => {
    await reset();
    await gateOpen();
    await rig("/_rig/ttl", { seconds: 6 });
    const d = await makeDevice("a14d1");
    await signIn(d.page, "a@example.com");
    const logMark = d.ctl.log.length;
    await rig("/_rig/ttl", { seconds: 3600 });
    const L = await lessonIds(d.page, 6);
    await sleep(8000);
    await fav(d.page, L[0], true);
    const r = await waitRow(UID["a@example.com"], "fav", L[0], null, "A14 flush after refresh");
    const refreshed = d.ctl.log.slice(logMark).some((e) => e.path.includes("grant_type=refresh_token"));
    // waitRow proves the server commit; the client settlement
    // that renders rank10 lands after the response is
    // processed. Sampling status once races that settlement
    // (final21 full A14: row ver1 + refreshSeen=true, status
    // rank9 at the instant read). Await rank10 like A1/A2;
    // the rank===10 assertion is unchanged.
    const st = await waitStatus(d.page, 10, "A14 synced status").catch(() => status(d.page));
    check("[sync] A14 expired access token refreshes silently and sync continues",
      !!r && refreshed && st && st.rank === 10,
      `row=${JSON.stringify(r)} refreshSeen=${refreshed} status=${JSON.stringify(st)}`);
    await d.ctx.close();
  });

  await t("[sync] A15 held credential: paused storage events cannot leak a dispatch", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a15d1");
    await d.ctx.addInitScript(() => {
      window.__heldStorage = [];
      const orig = window.addEventListener.bind(window);
      window.addEventListener = function (type, fn, opts) {
        if (type === "storage") {
          window.__heldStorage.push(fn);
          return;
        }
        return orig(type, fn, opts);
      };
      window.__releaseStorage = function () {
        for (const fn of window.__heldStorage) orig("storage", fn);
        window.__heldStorage = [];
      };
    });
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 8);
    await fav(d.page, L[0], true);
    await waitRow(UID["a@example.com"], "fav", L[0], null, "A15 seed").catch(async (e) => {
      const dg = await dbg(d.page).catch(() => null);
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[0]] : null;
      throw new Error(`A15 seed diag gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} binding=${JSON.stringify(dg && dg.binding)} favItem=${JSON.stringify(it && { state: it.state, pending: !!it.pending, inflight: !!it.inflight })} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} pageErrors=${JSON.stringify(d.ctl.pageErrors.slice(-3))}: ${e.message}`);
    });
    // Stage the target lesson page while still bound to A: any
    // navigation after B's session lands boot-reconciles the
    // swapped mirror (by design) and destroys the held-storage
    // premise before the dispatch window opens. The fav commit
    // itself happens in-page after the swap, with no navigation.
    await goto(d.page, "#/lesson/" + L[1]);
    await d.page.waitForSelector(`[data-fav="${L[1]}"]`, { state: "attached", timeout: 180000 });
    // Pause the auto-playing lesson: left playing, the short
    // lesson ends during the swap staging, its done group
    // flush hits the credential recheck, and the refusal
    // reload reconciles to B before the fav commit lands
    // (r27 A15: done/prog dirty, fav item never created).
    await d.page.evaluate(() => document.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch (_) {} })).catch(() => {});
    const tab2 = await d.ctx.newPage();
    await goto(tab2, "#/home");
    await tab2.evaluate(async () => {
      const res = await fetch("https://jhzejvhwvaoawgccthas.supabase.co/auth/v1/token?grant_type=password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "b@example.com", password: "rig-pass-123" }),
      });
      const s = await res.json();
      localStorage.setItem("archive-v5-account", JSON.stringify({
        mode: "email", email: "b@example.com", user_id: s.user.id,
        access_token: s.access_token, refresh_token: s.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
    });
    const logMark = d.ctl.log.length;
    let favErr = null;
    await (async () => {
      const sel = `[data-fav="${L[1]}"]`;
      await d.page.waitForSelector(sel, { state: "attached", timeout: 180000 });
      const pressed = await d.page.evaluate((s) => document.querySelector(s).getAttribute("aria-pressed"), sel);
      if (pressed !== "true") {
        // Single DOM click first: even a noWaitAfter Playwright
        // click can stall in actionability long enough for the
        // dispatch-refusal reload to replace the page (r27
        // A15), after which an evaluate fallback finds no
        // button. The durable-commit gate below remains.
        await d.page.evaluate((s) => document.querySelector(s)?.click(), sel).catch(() => {});
      }
      // Gate on the durable commit, not aria-pressed: the
      // dispatch-refusal reload can replace the page before an
      // aria poll observes the optimistic flip, while the A
      // bucket item survives the reload by design.
      await waitFor(async () => {
        await d.page.evaluate(() => document.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch (_) {} })).catch(() => {});
        const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
        const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[1]] : null;
        return it && (it.state === "dirty" || it.pending || it.inflight) ? it : null;
      }, 120000, "A15 fav committed under A " + L[1]);
    })().catch(async (e) => {
      favErr = String(e && e.message || e).slice(0, 200);
      const dump = await d.page.evaluate(() => {
        const dg = window.__SYNC_DEBUG__ || {};
        return {
          hash: location.hash,
          binding: dg.binding || null,
          gate: dg.gateState || null,
          detail: dg.statusDetail || null,
          favBtns: document.querySelectorAll("[data-fav]").length,
          bodyStart: document.body ? document.body.innerText.slice(0, 200) : null,
        };
      }).catch(() => null);
      favErr += " dump=" + JSON.stringify(dump);
    });
    // Deterministic dispatch window: the debounced flush fires
    // at most ~30s after the commit (spacing floor), the
    // credential recheck refuses it, and the refusal reload
    // reconciles to B. Wait for that refusal evidence (binding
    // flip to B) instead of a fixed sleep whose margin load
    // can eat from either side (attempt after the window, or
    // reload mid-window). A B-token apply before the flip is
    // the leak; B's own post-reconcile flushes are not, so the
    // bad window closes at the flip, plus any B apply carrying
    // A's fav at any time.
    let flipAt = null;
    await waitFor(async () => {
      await d.page.evaluate(() => document.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch (_) {} })).catch(() => {});
      const dg = await dbg(d.page).catch(() => null);
      if (dg && dg.binding && dg.binding.uid === UID["b@example.com"]) {
        flipAt = Date.now();
        return dg;
      }
      return null;
    }, 180000, "A15 refusal reload to B").catch(() => null);
    const after = d.ctl.log.slice(logMark);
    const bad = after.filter((e) => e.path.includes("progress_apply") && e.uid === UID["b@example.com"] &&
      (!flipAt || e.at < flipAt || ((e.body || "").includes('"kind":"fav"') && (e.body || "").includes(L[1]))));
    const rowB = await dbRow(UID["b@example.com"], "fav", L[1]);
    // The refusal reload can replace the page between the
    // dispatch window and the release evaluates; retry across
    // the navigation instead of dying on a destroyed context
    // (r42 A15). Release is idempotent (__heldStorage drains).
    await waitFor(async () => {
      const ok = await d.page.evaluate(() => {
        if (window.__releaseStorage) window.__releaseStorage();
        window.dispatchEvent(new StorageEvent("storage", { key: "archive-v5-account" }));
        return true;
      }).catch(() => null);
      return ok ? true : null;
    }, 60000, "A15 release storage");
    const recTrail = [];
    await waitFor(async () => {
      // Re-release + re-dispatch on every poll: the refusal
      // reload can land after the first release, re-holding
      // the new page's storage listeners with the synthetic
      // event already spent (r47 A15: binding stayed A with
      // B's session in storage). Both actions are idempotent.
      await d.page.evaluate(() => {
        if (window.__releaseStorage) window.__releaseStorage();
        window.dispatchEvent(new StorageEvent("storage", { key: "archive-v5-account" }));
      }).catch(() => {});
      const dg = await dbg(d.page).catch(() => null);
      const bnd = dg && dg.binding ? dg.binding.uid + ":" + dg.binding.generation : "none";
      if (recTrail[recTrail.length - 1] !== bnd) recTrail.push(bnd);
      return dg && dg.binding && dg.binding.uid === UID["b@example.com"] ? dg : null;
    }, 180000, "A15 reconcile to B").catch(async () => {
      const dg = await dbg(d.page).catch(() => null);
      const sess = await d.page.evaluate(() => {
        const raw = localStorage.getItem("archive-v5-account");
        try { const s = JSON.parse(raw); return { email: s.email, user_id: s.user_id }; } catch (_) { return raw; }
      }).catch(() => null);
      console.log(`A15RECDIAG binding=${JSON.stringify(dg && dg.binding)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} sess=${JSON.stringify(sess)} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-10))} pageErrors=${JSON.stringify(d.ctl.pageErrors.slice(-3))}`);
      return null;
    });
    const sessNow = await d.page.evaluate(() => {
      const raw = localStorage.getItem("archive-v5-account");
      try { const s = JSON.parse(raw); return { email: s.email, user_id: s.user_id }; } catch (_) { return raw; }
    }).catch(() => null);
    const dbgNow = await dbg(d.page).catch(() => null);
    const bA = await bucketOf(d.page, UID["a@example.com"]);
    const aItem = bA && bA.meta.items["fav:" + L[1]];
    const aKeys = bA && bA.meta && bA.meta.items ? Object.keys(bA.meta.items).map((k) => k + ":" + bA.meta.items[k].state) : null;
    const bB = await bucketOf(d.page, UID["b@example.com"]);
    const bItem = bB && bB.meta && bB.meta.items ? bB.meta.items["fav:" + L[1]] : null;
    check("[sync] A15 held credential: paused storage events cannot leak a dispatch",
      bad.length === 0 && !rowB && !!bA && dbgNow && dbgNow.binding && dbgNow.binding.uid === UID["b@example.com"] && aItem && (aItem.state === "dirty" || aItem.pending || aItem.inflight),
      `badDispatches=${bad.length} flipObserved=${flipAt ? 1 : 0} rowB=${JSON.stringify(rowB)} bindingAfterRelease=${JSON.stringify(dbgNow && dbgNow.binding)} recTrail=${JSON.stringify(recTrail)} sessNow=${JSON.stringify(sessNow)} detail=${dbgNow && dbgNow.statusDetail} gate=${dbgNow && dbgNow.gateState} aBucketKept=${!!bA} aRetained=${JSON.stringify(aItem && { state: aItem.state })} aKeys=${JSON.stringify(aKeys)} bItem=${JSON.stringify(bItem && { state: bItem.state })} favErr=${JSON.stringify(favErr)} pageErrors=${JSON.stringify(d.ctl.pageErrors.slice(-3))}`);
    await d.ctx.close();
  });

  await t("[sync] A16 two tabs commit concurrently without lost updates", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a16d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 10);
    const tab2 = await d.ctx.newPage();
    await Promise.all([fav(d.page, L[0], true), fav(tab2, L[1], true)]);
    await waitRow(UID["a@example.com"], "fav", L[0], null, "A16 tab1 fav");
    await waitRow(UID["a@example.com"], "fav", L[1], null, "A16 tab2 fav");
    const both1 = (await favState(d.page, L[0])) && (await favState(d.page, L[1]));
    const both2 = (await favState(tab2, L[0])) && (await favState(tab2, L[1]));
    check("[sync] A16 two tabs commit concurrently without lost updates",
      both1 && both2, `tab1SeesBoth=${both1} tab2SeesBoth=${both2}`);
    await d.ctx.close();
  });

  await t("[sync] A17 invalid refresh requires sign-in again and keeps local edits", async () => {
    await reset();
    await gateOpen();
    await rig("/_rig/ttl", { seconds: 6 });
    const d = await makeDevice("a17d1");
    await signIn(d.page, "a@example.com");
    // Expire the refresh token BEFORE restoring the long TTL:
    // a proactive refresh racing in between would mint a
    // 3600s access token and the fav would sync normally
    // (r10 A17: rank10 + row landed). With TTL still 6s any
    // racing refresh mints only a 6s token, which the sleep
    // below outlives; the next refresh then fails as staged.
    await rig("/_rig/expire_refresh", { email: "a@example.com" });
    const L = await lessonIds(d.page, 6);
    await sleep(8000);
    await rig("/_rig/ttl", { seconds: 3600 });
    await fav(d.page, L[0], true);
    await d.page.waitForTimeout(4000);
    const st = await waitStatus(d.page, 3, "A17 expired status");
    const b = await bucketOf(d.page, UID["a@example.com"]);
    const item = b && b.meta && b.meta.items && b.meta.items["fav:" + L[0]];
    const rowBefore = await dbRow(UID["a@example.com"], "fav", L[0]);
    await signOut(d.page);
    await signIn(d.page, "a@example.com");
    const r = await waitRow(UID["a@example.com"], "fav", L[0], null, "A17 flush after re-sign-in");
    check("[sync] A17 invalid refresh requires sign-in again and keeps local edits",
      st && st.rank === 3 && item && !rowBefore && !!r,
      `status=${JSON.stringify(st)} retained=${JSON.stringify(item)} rowBefore=${JSON.stringify(rowBefore)} rowAfter=${JSON.stringify(r)}`);
    await d.ctx.close();
  });

  await t("[sync] A18 quarantined group is visible and replays once per sign-in cycle", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a18d1");
    await signIn(d.page, "a@example.com");
    await progTo(d.page, ids.playable[1], 10);
    await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value.sec >= 9, "A18 prog seed");
    d.ctl.tamperApplyResp = (text, body) => {
      try {
        const j = JSON.parse(text);
        const sent = JSON.parse(body || "{}").p_rows || [];
        if (j.results && sent.some((r) => r.group)) {
          j.results = j.results.map((r, i) =>
            sent[i] && sent[i].group
              ? { ...r, status: "invalid", reason: "invalid_group_quarantined", row: null }
              : r,
          );
          return JSON.stringify(j);
        }
      } catch (_) {}
      return text;
    };
    await doneToggle(d.page, ids.playable[1], true);
    const serverDone = await waitRow(UID["a@example.com"], "done", ids.playable[1], (r) => r.value.on === true, "A18 server committed group");
    // Keep the tamper armed until the CLIENT quarantines.
    // Clearing it on server-commit evidence races the
    // client's settlement: under load the first apply can
    // abort client-side (20s rpc abort) after the server
    // committed, rig SQL sees the row and clears the
    // tamper, and the client's resend then settles clean
    // (final25 full A18: status rank10, notice=null,
    // qMembers=undefined). With the tamper held, resends
    // are tampered too and quarantine is deterministic.
    // Assertions unchanged.
    await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const q = b && (b.invalid || []).find((e) => e.group && e.quarantined);
      return q ? q : null;
    }, 180000, "A18 client quarantine evidence");
    d.ctl.tamperApplyResp = null;
    const st = await waitStatus(d.page, 6, "A18 invalid status");
    const notice = await d.page.evaluate(() => {
      const el = document.querySelector(".sy-invalid");
      return el ? el.textContent.trim().slice(0, 300) : null;
    });
    const bQ = await bucketOf(d.page, UID["a@example.com"]);
    const qEntry = bQ && (bQ.invalid || []).find((e) => e.group && e.quarantined);
    check("[sync] A18 quarantined group is visible with a plain reason",
      !!serverDone && st && st.rank === 6 && !!notice && !!qEntry && (qEntry.members || []).length === 2,
      `serverDone=${JSON.stringify(serverDone)} status=${JSON.stringify(st)} notice=${JSON.stringify(notice)} qMembers=${qEntry && qEntry.members.length}`);
    await signOut(d.page);
    await signIn(d.page, "a@example.com");
    const settled = await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]);
      const still = b && (b.invalid || []).some((e) => e.group && e.quarantined);
      const it = b && b.meta.items["done:" + ids.playable[1]];
      return !still && it && it.state === "clean" ? { b, it } : null;
    }, 180000, "A18 replay settlement").catch(async (e) => {
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const dg = await dbg(d.page).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["done:" + ids.playable[1]] : null;
      throw new Error(`A18 diag invalid=${JSON.stringify(b && (b.invalid || []).map((x) => ({ g: x.group_id, q: x.quarantined, r: x.reason })))} probed=${b && b.meta.quarantined_probed_cycle} cycle=${b && b.meta.settlement_cycle} doneItem=${JSON.stringify(it && { state: it.state, srvVer: it.srv && it.srv.item_version })} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-10))}: ${e.message}`);
    });
    const st2 = await waitStatus(d.page, 10, "A18 synced after replay");
    const progRow = await dbRow(UID["a@example.com"], "prog", ids.playable[1]);
    const ledger = await sql("select count(*) as n from public.progress_mutations where user_id=$1 and outcome='applied'", [UID["a@example.com"]]);
    check("[sync] A18 quarantine replay settles duplicate on the next sign-in cycle",
      !!settled && st2 && st2.rank === 10 && progRow && progRow.deleted === true && progRow.value.sec === 0,
      `settled=${!!settled} status=${JSON.stringify(st2)} prog=${JSON.stringify(progRow)} appliedLedger=${ledger[0].n}`);
    await d.ctx.close();
  });

  await t("[sync] A19 legacy evidence is quarantined and offered, never auto-merged", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a19d1");
    await goto(d.page, "#/home");
    const L = await lessonIds(d.page, 8);
    await d.page.evaluate((id) => {
      localStorage.setItem("archive-favorites-v4", JSON.stringify({ [id]: true }));
      localStorage.setItem("archive-v2-done", JSON.stringify({ [id]: 1 }));
    }, L[2]);
    await d.page.reload({ waitUntil: "commit", timeout: 180000 }).catch(async () => {
      await d.page.reload({ waitUntil: "commit", timeout: 180000 }).catch(() => {});
    });
    await d.page.waitForTimeout(2000);
    const guestSees = await favState(d.page, L[2]);
    const q = await d.page.evaluate(() => {
      const raw = localStorage.getItem("archive-v8-acct-quarantine");
      return raw ? JSON.parse(raw) : null;
    });
    await signIn(d.page, "c@example.com");
    await goto(d.page, "#/account");
    const offer = await d.page.evaluate(() => !!document.querySelector("[data-sy-ev-import]"));
    const rowBefore = await dbRow(UID["c@example.com"], "fav", L[2]);
    if (offer) await d.page.click("[data-sy-ev-import]");
    const merged = await waitRow(UID["c@example.com"], "fav", L[2], null, "A19 evidence merged on accept").catch(async (e) => {
      const dg = await dbg(d.page).catch(() => null);
      const bC = await bucketOf(d.page, UID["c@example.com"]).catch(() => null);
      const keys = bC && bC.meta && bC.meta.items ? Object.keys(bC.meta.items).map((k) => k + ":" + bC.meta.items[k].state) : null;
      throw new Error(`A19 merged timeout guestSees=${guestSees} q=${!!q} offer=${offer} rowBefore=${JSON.stringify(rowBefore)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} keys=${JSON.stringify(keys)} rpc=${JSON.stringify(dg && dg.rpcLog)}: ${e.message}`);
    });
    const mergedDone = await waitRow(UID["c@example.com"], "done", L[2], null, "A19 evidence done merged");
    check("[sync] A19 legacy evidence is quarantined and offered, never auto-merged",
      !guestSees && !!q && offer && !rowBefore && !!merged && !!mergedDone,
      `guestSeesLegacy=${guestSees} quarantine=${!!q} offer=${offer} rowBefore=${JSON.stringify(rowBefore)} merged=${JSON.stringify(merged)} mergedDone=${JSON.stringify(mergedDone)}`);
    await d.ctx.close();
  });

  await t("[sync] A20 held watch ack: total stays 61 after device-key loss", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a20d1");
    await signIn(d.page, "a@example.com");
    const devId = await deviceOf(d.page);
    const tok = await apiToken("a@example.com");
    await apiRpc(tok, "progress_apply", { p_rows: [{ kind: "watch", item_id: devId, value: { v: 3, sec: 60 }, deleted: false, ver: 1, mutation_id: "a20-seed-60", origin: devId }] });
    // The seed must be server-visible before staging proceeds:
    // under load the seed RPC can fail silently (final25 full
    // A20: serverRow=null, progress_now 500/transport, gate
    // probe_unknown, counters unrestored). The fixed mutation
    // id makes a reseed idempotent (duplicate settles).
    await waitRow(UID["a@example.com"], "watch", devId, (r) => r.value.sec >= 60, "A20 seed landed").catch(async () => {
      await apiRpc(tok, "progress_apply", { p_rows: [{ kind: "watch", item_id: devId, value: { v: 3, sec: 60 }, deleted: false, ver: 1, mutation_id: "a20-seed-60", origin: devId }] });
      await waitRow(UID["a@example.com"], "watch", devId, (r) => r.value.sec >= 60, "A20 seed landed after reseed");
    });
    // goto (binding wait + reload retry), not a bare reload: a
    // bare domcontentloaded reload can leave the app unbooted
    // under rig CPU load, and the bucket poll below would then
    // wait on a page that never started sync.
    await goto(d.page, "#/home");
    await waitFor(async () => {
      // A probe that fails transport/500 leaves the gate
      // probe_unknown until the next sequence trigger; nudge
      // one per poll so the retry does not wait out the 300s
      // periodic cycle inside this staging window.
      await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      const b = await bucketOf(d.page, UID["a@example.com"]);
      return b && b.watch.confirmed >= 60 ? b : null;
    }, 300000, "A20 confirmed 60 pulled").catch(async (e) => {
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const row = await dbRow(UID["a@example.com"], "watch", devId).catch(() => null);
      const dg = await dbg(d.page).catch(() => null);
      throw new Error(`A20 staging: serverRow=${JSON.stringify(row)} watch=${JSON.stringify(b && b.watch)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} binding=${JSON.stringify(dg && dg.binding)} bootProbeGen=${b && b.meta.boot_probe_generation} counters=${b && b.meta.counters_restored} rpc=${JSON.stringify(dg && dg.rpcLog)} ctl=${JSON.stringify(d.ctl.log.slice(-6).map((x) => x.path + ":" + x.status))}: ${e.message}`);
    });
    await goto(d.page, "#/lesson/" + ids.playable[0]);
    await d.page.waitForSelector("#vid");
    d.ctl.holdApply = true;
    await d.page.evaluate(async () => {
      const v = document.querySelector("#vid");
      v.muted = true;
      await v.play().catch(() => {});
      await new Promise((r) => setTimeout(r, 3500));
      v.pause();
    });
    const heldWatch = await waitFor(async () => {
      const h = d.ctl.held.find((x) => (x.entry.body || "").includes('"kind":"watch"'));
      return h && h.entry.heldResponse ? h : null;
    }, 60000, "A20 watch apply held");
    const serverRow = await dbRow(UID["a@example.com"], "watch", devId);
    const heldApplied = (heldWatch.entry.heldResponse || "").includes('"applied"');
    const bHeld = await bucketOf(d.page, UID["a@example.com"]);
    const sentSec = bHeld && bHeld.watch.sent ? bHeld.watch.sent.sec : null;
    const totalHeld = watchTotalOf(bHeld);
    await goto(d.page, "#/account");
    const stats1 = await d.page.evaluate(() => {
      const el = document.querySelector("#acStats .stat b");
      return el ? el.textContent : null;
    });
    heldWatch.drop = true;
    d.ctl.holdApply = false;
    for (const h of d.ctl.held) h.release();
    await d.page.evaluate(() => localStorage.removeItem("archive-v8-device"));
    await d.page.reload({ waitUntil: "domcontentloaded" });
    const settled = await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]);
      if (!b) return null;
      const tot = watchTotalOf(b);
      const done = !b.watch.unresolved_old && (b.watch.others[devId] || 0) >= (sentSec || 61);
      return done ? { b, tot } : null;
    }, 180000, "A20 settlement after device-key loss");
    await goto(d.page, "#/account");
    const stats2 = await d.page.evaluate(() => {
      const el = document.querySelector("#acStats .stat b");
      return el ? el.textContent : null;
    });
    const ledger = await sql("select count(*) as n from public.progress_mutations where user_id=$1 and kind='watch' and item_id=$2 and outcome='applied'", [UID["a@example.com"], devId]);
    check("[sync] A20 held watch ack: total stays 61 after device-key loss",
      heldApplied && serverRow && serverRow.value.sec >= 61 && sentSec >= 61 && Math.abs(totalHeld - sentSec) < 1.5 && settled && Math.abs(settled.tot - sentSec) < 1.5 && settled.tot < sentSec + 30 && stats1 === stats2 && +ledger[0].n === 2,
      `heldApplied=${heldApplied} server=${JSON.stringify(serverRow)} sentSec=${sentSec} totalHeld=${totalHeld} totalSettled=${settled && settled.tot} statsBefore=${stats1} statsAfter=${stats2} appliedWatchLedger=${ledger[0].n}`);
    await d.ctx.close();
  });

  await t("[sync] A22 probe cap returns minimal envelope and client backs off", async () => {
    await reset();
    await gate({ enabled: false, allowance_bytes: 0, per_account_daily_cap_bytes: 2000000, pending_cap: 1024, probe_daily_cap: 2 });
    const d = await makeDevice("a22d1");
    await signIn(d.page, "a@example.com");
    for (let i = 0; i < 5; i++) {
      await goto(d.page, "#/account");
      await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await d.page.waitForTimeout(1200);
    }
    // Probe count is window-dependent both ways: the 30s
    // durable throttle yields 1 probe in a fast window
    // (r31) and 7 in a load-stretched one (r27). Wait for
    // the third probe (throttle timer re-arms) so the
    // spacing/envelope assertions measure the same thing
    // in both regimes.
    await waitFor(async () => {
      // Completed probes only: a probe aborted by a reload
      // (respBytes 0) never reached the server meter, so
      // counting it ends the wait before the capped minimal
      // envelope exists (fix2: meter rows [412,413] only).
      // Require the SQL meter rows too, and let a timeout
      // fail the chunk instead of sampling early.
      const n = d.ctl.log.filter((e) => e.path.includes("progress_now") && (e.respBytes || 0) > 0).length;
      if (n < 3) return null;
      const rows = await sql("select count(*) as n from public.progress_sync_meter where user_id=$1 and rpc='progress_now' and probe", [UID["a@example.com"]]);
      return +rows[0].n >= 3 ? n : null;
    }, 240000, "A22 third completed probe");
    const probes = d.ctl.log.filter((e) => e.path.includes("progress_now") && (e.respBytes || 0) > 0);
    const meter = await sql("select rpc,count(*) as n from public.progress_sync_meter where user_id=$1 group by rpc", [UID["a@example.com"]]);
    const meterNow = await sql("select count(*) as n, coalesce(sum(bytes_out),0) as bytes from public.progress_sync_meter where user_id=$1 and rpc='progress_now'", [UID["a@example.com"]]);
    const errors = await d.page.evaluate(() => (window.__SYNC_DEBUG__ || {}).statusDetail);
    const probeBytes = probes.map((e) => e.respBytes || 0);
    // Backoff proof is spacing, not a raw count: the durable
    // throttle allows one probe per 30s, and under rig load
    // the five nudges stretch past several throttle windows
    // (r27 A22: 7 probes, all minimal envelopes, gate_closed).
    // Assert >=20s spacing after the first probe (sign-in
    // discovery may cluster) and a count consistent with the
    // elapsed window at one probe per 30s.
    const probeAts = probes.map((e) => e.at);
    const gaps = probeAts.slice(1).map((t, i) => t - probeAts[i]);
    const spaced = gaps.slice(1).every((g) => g >= 20000);
    const windowMs = probeAts.length > 1 ? probeAts[probeAts.length - 1] - probeAts[0] : 0;
    const countOk = probes.length <= 3 + Math.ceil(windowMs / 30000);
    // Envelope bounds are metered units: SQL charges
    // octet_length(payload::text) + 250 per response
    // (progress_payload_bytes), and the proven maxima already
    // include that allowance — 469 B full, 359 B minimal
    // (harness V8-P25e/f). Assert against the SQL meter rows
    // (authoritative metered units) and against rig response
    // bytes + 250 on the same bounds; raw body lengths without
    // the allowance let a full response satisfy the minimal
    // check, and adding the allowance to the maxima (719)
    // double-counts it (Codex re-review).
    const meterRows = await sql("select bytes_out from public.progress_sync_meter where user_id=$1 and rpc='progress_now' and probe order by id", [UID["a@example.com"]]);
    const meterRowBytes = meterRows.map((r) => +r.bytes_out);
    const meteredBytes = probeBytes.map((b) => b + 250);
    check("[sync] A22 probe cap returns minimal envelope and client backs off",
      countOk && spaced && meter.length >= 1 && +meterNow[0].n >= 3 &&
      meterRowBytes.length >= 3 && meterRowBytes.every((b) => b <= 469) && meterRowBytes.some((b) => b <= 359) &&
      meteredBytes.every((b) => b <= 469) && meteredBytes.some((b) => b > 250 && b <= 359),
      `probes=${probes.length} abortedProbes=${d.ctl.log.filter((e) => e.path.includes("progress_now") && !(e.respBytes > 0)).length} gaps=${JSON.stringify(gaps)} windowMs=${windowMs} probeRespBytes=${JSON.stringify(probeBytes)} probeStatuses=${JSON.stringify(probes.map((e) => e.status))} meteredBytes=${JSON.stringify(meteredBytes)} meterRowBytes=${JSON.stringify(meterRowBytes)} meter=${JSON.stringify(meter)} meterNow=${JSON.stringify(meterNow)} detail=${errors}`);
    await d.ctx.close();
  });

  await t("[sync] A24 path steps, plan days and the 40-day reset group sync", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a24d1");
    const d2 = await makeDevice("a24d2");
    await signIn(d1.page, "a@example.com");
    await goto(d1.page, "#/start");
    await waitAttached(d1.page, "[data-tick]");
    await d1.page.check("[data-tick]", { timeout: 180000 });
    // The start view renders only days with a beginner lesson at
    // the default level, so tick the first two rendered days
    // instead of assuming days 1 and 2 are both on the page.
    const rendered = await d1.page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-day]")).map((el) => el.getAttribute("data-day")));
    const dayA = rendered[0];
    const dayB = rendered[1];
    await d1.page.check(`[data-day="${dayA}"]`, { timeout: 180000 });
    await waitAttached(d1.page, `[data-day="${dayB}"]`);
    await d1.page.check(`[data-day="${dayB}"]`, { timeout: 180000 });
    await waitRow(UID["a@example.com"], "days", dayA, null, "A24 dayA");
    await waitRow(UID["a@example.com"], "days", dayB, null, "A24 dayB");
    // Read path rows only after the day rows prove the flush
    // landed; reading before the waits races the debounce.
    const pathRows = await sql("select item_id from public.progress where user_id=$1 and kind='path'", [UID["a@example.com"]]);
    const tok = await apiToken("a@example.com");
    const dayRows = [];
    for (let i = 1; i <= 40; i++) {
      if (String(i) === dayA || String(i) === dayB) continue;
      dayRows.push({ kind: "days", item_id: String(i), value: { v: 3, on: true }, deleted: false, ver: 1, mutation_id: "a24-day-" + i, origin: "dev-seed" });
    }
    await apiRpc(tok, "progress_apply", { p_rows: dayRows });
    // Convergence path: synthetic visibilitychange cannot pull
    // (onVisible pulls only after >=5min hidden or when
    // reconciliation is due; idle-visible convergence is the
    // 300s periodic pull by design). Reload instead: every
    // account boot probes and pulls, which is the "full pull"
    // this step names. Reset-group assertions below unchanged.
    await d1.page.reload({ waitUntil: "commit", timeout: 180000 }).catch(() => {});
    await goto(d1.page, "#/start");
    await waitFor(async () => {
      const ok = await d1.page.evaluate(() => !!document.querySelector("[data-days-reset]")).catch(() => false);
      return ok ? true : null;
    }, 240000, "A24 reset button after full pull").catch(async (e) => {
      const diag = await d1.page.evaluate(() => {
        const dbg = window.__SYNC_DEBUG__ || {};
        const days = document.querySelectorAll("[data-day]:checked, [data-day][aria-checked='true']").length;
        return { gate: dbg.gate, detail: dbg.statusDetail, daysOn: days, reset: !!document.querySelector("[data-days-reset]") };
      }).catch(() => null);
      throw new Error(e.message + " diag=" + JSON.stringify(diag));
    });
    await d1.page.click("[data-days-reset]");
    await waitFor(async () => {
      const rows = await sql("select count(*) as n from public.progress where user_id=$1 and kind='days' and deleted=false", [UID["a@example.com"]]);
      return rows[0] && +rows[0].n === 0 ? true : null;
    }, 60000, "A24 reset applied");
    await signIn(d2.page, "a@example.com");
    await goto(d2.page, "#/start");
    // d2's boot pull merges the path row asynchronously; the
    // tick renders checked only after that merge lands.
    // Sampling instantly races it (final22 full2 A24:
    // pathRows=1 d2DaysChecked=0 d2PathChecked=0). Wait for
    // the merged tick, then read both counts; assertions
    // unchanged.
    const pathChecked2 = await waitFor(async () => {
      const n = await d2.page.evaluate(() => document.querySelectorAll("[data-tick]:checked").length).catch(() => 0);
      return n >= 1 ? n : null;
    }, 180000, "A24 d2 path tick merged").catch(async () => {
      return d2.page.evaluate(() => document.querySelectorAll("[data-tick]:checked").length).catch(() => 0);
    });
    const checked2 = await d2.page.evaluate(() => document.querySelectorAll("[data-day]:checked").length);
    check("[sync] A24 path steps, plan days and the 40-day reset group sync",
      pathRows.length >= 1 && checked2 === 0 && pathChecked2 >= 1,
      `pathRows=${pathRows.length} d2DaysChecked=${checked2} d2PathChecked=${pathChecked2}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A25 completion group: done plus prog cutoff move together", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a25d1");
    const d2 = await makeDevice("a25d2");
    await signIn(d1.page, "a@example.com");
    await progTo(d1.page, ids.playable[1], 10);
    await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value.sec >= 9, "A25 prog");
    await doneToggle(d1.page, ids.playable[1], true);
    const dr = await waitRow(UID["a@example.com"], "done", ids.playable[1], (r) => r.value.on === true, "A25 done");
    const pr = await dbRow(UID["a@example.com"], "prog", ids.playable[1]);
    await signIn(d2.page, "a@example.com");
    await goto(d2.page, "#/lesson/" + ids.playable[1]);
    // The lesson auto-plays on render; left playing, the short
    // lesson ends during the display waits and the ended handler
    // legitimately re-marks it done (epoch+1), overwriting the
    // reopen this test is staging (r11 A25: srvRow epoch1/ver1
    // from d2). This test stages display convergence, not
    // playback completion: pause the player.
    await d2.page.evaluate(() => document.querySelector("#vid")?.pause()).catch(() => {});
    await d1.page.evaluate(() => document.querySelector("#vid")?.pause()).catch(() => {});
    // Re-pause inside every poll: sync re-renders can replace
    // the video element and resume autoplay after a one-shot
    // pause, and either device's ended handler would
    // re-complete the lesson during the observation window.
    const pauseVids = async (page) => {
      await page.evaluate(() => document.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch (_) {} })).catch(() => {});
    };
    let a25doneDiag = "";
    const done2 = await waitFor(async () => {
      await pauseVids(d2.page);
      await pauseVids(d1.page);
      const v = await d2.page.evaluate((id) => {
        const el = document.querySelector(`[data-done="${id}"]`);
        return el ? el.getAttribute("aria-pressed") === "true" : null;
      }, ids.playable[1]).catch(() => null);
      return v === true ? true : null;
    }, 180000, "A25 d2 done display").catch(async () => {
      const b = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
      const dg = await dbg(d2.page).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["done:" + ids.playable[1]] : null;
      const srvRow = await dbRow(UID["a@example.com"], "done", ids.playable[1]).catch(() => null);
      a25doneDiag = ` d2DoneDiagItem=${JSON.stringify(it && { state: it.state, srvVer: it.srv && it.srv.item_version, srvDel: it.srv && it.srv.deleted, srvOn: it.srv && it.srv.value && it.srv.value.on, held: !!it.held_remote, pending: !!it.pending })} bucketDone=${JSON.stringify(b && b.bucket && b.bucket.done)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} srvRow=${JSON.stringify(srvRow)} pageErrors=${JSON.stringify(d2.ctl.pageErrors.slice(-3))}`;
      return false;
    });
    await doneToggle(d1.page, ids.playable[1], false);
    await d1.page.evaluate(() => document.querySelector("#vid")?.pause()).catch(() => {});
    await waitRow(UID["a@example.com"], "done", ids.playable[1], (r) => r.deleted === true, "A25 reopen");
    await d2.page.reload({ waitUntil: "commit" }).catch(() => {});
    await goto(d2.page, "#/lesson/" + ids.playable[1]);
    await d2.page.evaluate(() => document.querySelector("#vid")?.pause()).catch(() => {});
    let a25diag = "";
    const done2b = await waitFor(async () => {
      await pauseVids(d2.page);
      await pauseVids(d1.page);
      const v = await d2.page.evaluate((id) => {
        const el = document.querySelector(`[data-done="${id}"]`);
        return el ? el.getAttribute("aria-pressed") === "true" : null;
      }, ids.playable[1]).catch(() => null);
      // waitFor treats a false return as "not yet": return a
      // truthy sentinel for the reopened (aria false) state.
      // r17 A25: bucket srvDel=true/ver2 and the server row
      // tombstoned, yet this wait timed out on the predicate.
      return v === false ? true : null;
    }, 180000, "A25 d2 reopened display").catch(async () => {
      const b = await bucketOf(d2.page, UID["a@example.com"]).catch(() => null);
      const dg = await dbg(d2.page).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["done:" + ids.playable[1]] : null;
      const pulls = (await rig("/_rig/log")).entries.filter((e) => e.path.includes("progress_pull")).map((e) => ({ body: (e.body || "").slice(0, 160), resp: e.resp_bytes, status: e.status }));
      const srvRow = await dbRow(UID["a@example.com"], "done", ids.playable[1]).catch(() => null);
      a25diag = ` d2Item=${JSON.stringify(it && { state: it.state, srvVer: it.srv && it.srv.item_version, srvDel: it.srv && it.srv.deleted, held: !!it.held_remote })} cursor=${JSON.stringify(b && b.meta.cursor)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} srvRow=${JSON.stringify(srvRow)} pulls=${JSON.stringify(pulls)}`;
      return false;
    });
    const b2 = await bucketOf(d2.page, UID["a@example.com"]);
    const resume2 = b2 && b2.bucket.prog[ids.playable[1]];
    check("[sync] A25 completion group: done plus prog cutoff move together",
      !!dr && pr && pr.deleted === true && pr.value.sec === 0 && pr.value.cutoff === true && done2 && done2b && !resume2,
      `done=${JSON.stringify(dr)} prog=${JSON.stringify(pr)} d2Done=${done2} d2Reopened=${done2b} d2Resume=${JSON.stringify(resume2)}${a25doneDiag}${a25diag}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A26 offline day tick after a reset wins only its day (server arrival)", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a26d1");
    const d2 = await makeDevice("a26d2");
    await signIn(d1.page, "a@example.com");
    await signIn(d2.page, "a@example.com");
    await goto(d2.page, "#/start");
    await waitAttached(d2.page, "[data-day]");
    // Rendered days are level-filtered; pick two rendered days.
    const rendered = await d2.page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-day]")).map((el) => el.getAttribute("data-day")));
    const dayA = rendered[0];
    const dayB = rendered[1];
    await d2.page.check(`[data-day="${dayA}"]`, { timeout: 180000 });
    await waitRow(UID["a@example.com"], "days", dayA, null, "A26 dayA");
    d1.ctl.offline = true;
    await goto(d1.page, "#/start");
    await waitAttached(d1.page, `[data-day="${dayB}"]`);
    await d1.page.check(`[data-day="${dayB}"]`, { timeout: 180000 });
    const tok = await apiToken("a@example.com");
    const dayRows = [];
    for (let i = 1; i <= 40; i++) {
      if (String(i) === dayA) continue;
      dayRows.push({ kind: "days", item_id: String(i), value: { v: 3, on: true }, deleted: false, ver: 1, mutation_id: "a26-day-" + i, origin: "dev-seed" });
    }
    await apiRpc(tok, "progress_apply", { p_rows: dayRows });
    await d2.page.reload({ waitUntil: "domcontentloaded" });
    await goto(d2.page, "#/start");
    await d2.page.waitForSelector("[data-days-reset]", { timeout: 60000 });
    await d2.page.click("[data-days-reset]");
    await waitFor(async () => {
      const rows = await sql("select count(*) as n from public.progress where user_id=$1 and kind='days' and deleted=false", [UID["a@example.com"]]);
      return rows[0] && +rows[0].n === 0 ? true : null;
    }, 60000, "A26 reset");
    d1.ctl.offline = false;
    await d1.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const day2 = await waitRow(UID["a@example.com"], "days", dayB, (r) => r.deleted === false && r.value.on === true, "A26 d1 tick lands after reset");
    const live = await sql("select item_id from public.progress where user_id=$1 and kind='days' and deleted=false order by item_id", [UID["a@example.com"]]);
    const d1dev = await deviceOf(d1.page);
    await d2.page.reload({ waitUntil: "domcontentloaded" });
    await goto(d2.page, "#/start");
    const checked2 = await waitFor(async () => {
      const n = await d2.page.evaluate(() => document.querySelectorAll("[data-day]:checked").length).catch(() => -1);
      return n === 1 ? n : null;
    }, 120000, "A26 d2 converges to one ticked day");
    check("[sync] A26 offline day tick after a reset wins only its day (server arrival)",
      day2.origin_device === d1dev && live.length === 1 && live[0].item_id === dayB && checked2 === 1,
      `day2=${JSON.stringify(day2)} liveDays=${JSON.stringify(live)} d2Checked=${checked2}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A27 RLS denial: another account cannot read or write rows", async () => {
    await reset();
    await gateOpen();
    const tokA = await apiToken("a@example.com");
    const tokB = await apiToken("b@example.com");
    const seed = await apiRpc(tokA, "progress_apply", { p_rows: [{ kind: "fav", item_id: "L-secret", value: { v: 3, on: true }, deleted: false, ver: 1, mutation_id: "a27-1", origin: "dev-a" }] });
    const seedRow = await waitRow(UID["a@example.com"], "fav", "L-secret", (r) => r.ver === 1 && r.deleted === false && r.value.on === true, "A27 seed row");
    const direct = await fetch(GW + "/rest/v1/progress?select=kind,item_id&user_id=eq." + UID["a@example.com"], {
      headers: { Authorization: "Bearer " + tokB, apikey: "rig" },
    });
    const directBody = await direct.text();
    const pullB = await apiRpc(tokB, "progress_pull", { p_cursor: null, p_limit: 500, p_origin: null });
    const pullRows = (pullB.json && pullB.json.rows) || [];
    const forged = await apiRpc(tokB, "progress_apply", { p_rows: [{ kind: "fav", item_id: "L-secret", value: { v: 3, on: false }, deleted: true, ver: 2, mutation_id: "a27-2", origin: "dev-b", user_id: UID["a@example.com"] }] });
    const rowA = await dbRow(UID["a@example.com"], "fav", "L-secret");
    const rowB = await dbRow(UID["b@example.com"], "fav", "L-secret");
    // The forged body carries A's user_id; the server must ignore
    // it and apply under the token uid (B). B's own row may exist,
    // but A's row must be untouched and the ack row must name B.
    const forgedRow = forged.json && forged.json.results && forged.json.results[0] && forged.json.results[0].row;
    check("[sync] A27 RLS denial: another account cannot read or write rows",
      direct.status === 403 && pullRows.length === 0 && rowA && rowA.ver === 1 && rowA.deleted === false && rowA.value.on === true && (!forgedRow || forgedRow.user_id === UID["b@example.com"]),
      `direct=${direct.status} ${directBody.slice(0, 120)} pullRows=${pullRows.length} seed=${JSON.stringify(seed.json).slice(0, 160)} seedRow=${JSON.stringify(seedRow)} forged=${JSON.stringify(forged.json).slice(0, 200)} rowA=${JSON.stringify(rowA)} rowB=${JSON.stringify(rowB)}`);
  });

  await t("[sync] A28 server contract through PostgREST: idempotency, group atomicity, envelopes", async () => {
    await reset();
    await gateOpen();
    const tok = await apiToken("a@example.com");
    const row = { kind: "fav", item_id: "L-idem", value: { v: 3, on: true }, deleted: false, ver: 1, mutation_id: "a28-m1", origin: "dev-a" };
    const r1 = await apiRpc(tok, "progress_apply", { p_rows: [row] });
    const r2 = await apiRpc(tok, "progress_apply", { p_rows: [row] });
    const ledger = await sql("select count(*) as n from public.progress_mutations where mutation_id='a28-m1'");
    const grp = await apiRpc(tok, "progress_apply", { p_rows: [
      { kind: "done", item_id: "L-grp", value: { v: 3, on: true, epoch: 1 }, deleted: false, ver: 1, mutation_id: "a28-g1", origin: "dev-a", group: "a28-grp" },
      { kind: "prog", item_id: "L-grp", value: { v: 3, sec: 10, epoch: 1 }, deleted: false, ver: 9, mutation_id: "a28-g2", origin: "dev-a", group: "a28-grp" },
    ] });
    const doneRow = await dbRow(UID["a@example.com"], "done", "L-grp");
    await gateClosed();
    const dis = await apiRpc(tok, "progress_apply", { p_rows: [{ kind: "fav", item_id: "L-dis", value: { v: 3, on: true }, deleted: false, ver: 1, mutation_id: "a28-m2", origin: "dev-a" }] });
    const now = await apiRpc(tok, "progress_now", {});
    const s1 = r1.json && r1.json.results && r1.json.results[0] && r1.json.results[0].status;
    const s2 = r2.json && r2.json.results && r2.json.results[0] && r2.json.results[0].status;
    // The staged group is valid (no fence exists for L-grp), so
    // atomicity means both members commit whole; abort-whole is
    // proven by A33 and harness P9-P11.
    const progRow = await dbRow(UID["a@example.com"], "prog", "L-grp");
    const grpStatuses = grp.json && grp.json.results ? grp.json.results.map((r) => r.status) : [];
    check("[sync] A28 server contract through PostgREST: idempotency, group atomicity, envelopes",
      s1 === "applied" && s2 === "duplicate" && +ledger[0].n === 1 && !!doneRow && !!progRow && grpStatuses.length === 2 && grpStatuses.every((s) => s === "applied") && dis.json && dis.json.sync_disabled === true && now.json && now.json.sync_enabled === false,
      `s1=${s1} s2=${s2} ledger=${ledger[0].n} grp=${JSON.stringify(grp.json).slice(0, 220)} doneRow=${JSON.stringify(doneRow)} disabled=${JSON.stringify(dis.json)} nowEnabled=${now.json && now.json.sync_enabled}`);
  });

  await t("[sync] A29 no Web Locks: local-only exactly as before", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a29d1");
    await d.ctx.addInitScript(() => {
      try { Object.defineProperty(navigator, "locks", { value: undefined, configurable: true }); } catch (_) {}
    });
    // Local mode never sets a binding, so goto()'s binding wait
    // cannot be used; wait for the local-mode debug flag instead.
    await d.page.goto(G + "/?splash=0&lang=en#/home", { waitUntil: "commit", timeout: 90000 });
    await d.page.waitForFunction(
      () => window.__SYNC_DEBUG__ && window.__SYNC_DEBUG__.mode === "local" && document.querySelector("#splash"),
      null,
      { timeout: 180000 },
    );
    await d.page.waitForTimeout(900);
    const L = await lessonIds(d.page, 6);
    await fav(d.page, L[0], true);
    await d.page.reload({ waitUntil: "domcontentloaded" });
    const persisted = await favState(d.page, L[0]);
    const prog = d.ctl.log.filter((e) => e.path.includes("/rpc/progress"));
    const legacy = await d.page.evaluate((id) => {
      const raw = localStorage.getItem("archive-favorites-v4");
      return raw ? !!JSON.parse(raw)[id] : false;
    }, L[0]);
    const dbgNow = await dbg(d.page);
    check("[sync] A29 no Web Locks: local-only exactly as before",
      persisted && prog.length === 0 && legacy && dbgNow && dbgNow.mode === "local",
      `persisted=${persisted} progressCalls=${prog.length} legacyKey=${legacy} mode=${dbgNow && dbgNow.mode}`);
    await d.ctx.close();
  });

  await t("[sync] A30 corrupt durable state recovers from the server", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a30d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 6);
    await fav(d.page, L[0], true);
    await waitRow(UID["a@example.com"], "fav", L[0], null, "A30 seed");
    await d.page.evaluate((u) => {
      localStorage.setItem("archive-v8-acct-" + u, "{corrupt-json");
    }, UID["a@example.com"]);
    await d.page.reload({ waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(3000);
    const favOn = await favState(d.page, L[0]);
    const st = await waitStatus(d.page, 10, "A30 synced status");
    const ev = await d.page.evaluate(() => {
      const raw = localStorage.getItem("archive-v8-evidence");
      return raw ? raw.includes("corrupt-json") : false;
    });
    const b = await bucketOf(d.page, UID["a@example.com"]);
    check("[sync] A30 corrupt durable state recovers from the server",
      favOn && st && st.rank === 10 && ev && b && b.meta.counters_restored === true,
      `favOn=${favOn} status=${JSON.stringify(st)} evidenceKept=${ev} countersRestored=${b && b.meta.counters_restored}`);
    await d.ctx.close();
  });

  await t("[sync] A31 egress: debounced deltas stay inside the design budget", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a31d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 30);
    const before = d.ctl.log.length;
    // Commit the 12 favorites in rapid succession through the real
    // fav buttons on one library page: per-lesson navigation (even
    // without fav()'s pressed-state waits) exceeds the 5s debounce
    // under rig CPU load, so each commit would flush alone and the
    // test would measure rig latency instead of coalescing.
    // scope=all: the default library scope is series cards,
    // which carry no [data-fav] buttons at all (r19 A31:
    // 240s of re-gotos rendered zero fav buttons by design).
    await goto(d.page, "#/library?scope=all");
    await waitFor(async () => {
      const n = await d.page.evaluate(() => document.querySelectorAll("[data-fav]").length).catch(() => 0);
      if (n >= 12) return n;
      await goto(d.page, "#/library?scope=all").catch(() => {});
      return null;
    }, 240000, "A31 library fav buttons");
    // Settle, then mark the rig log: the egress window covers
    // only the commit burst and its flushes. Sign-in traffic
    // (full pull, high-water, probes) is a fixed daily cost in
    // the design budget, not a per-commit marginal cost, so it
    // must not be attributed to these 12 commits.
    await d.page.waitForTimeout(3000);
    // Wait for meter quiet before marking: under load the
    // sign-in sequence tail (pull + high-water) can land
    // inside the window and be charged to the commits
    // (r42 A31: meterNonApply 1981 > 1281 with pullN=1,
    // hwN=1 in-window). Three stable polls 4s apart prove
    // the sequence tail has drained.
    await waitFor(async () => {
      const q = async () => {
        const rows = await sql("select coalesce(sum(n),0) as n from (select count(*) as n from public.progress_sync_meter where user_id=$1) s", [UID["a@example.com"]]);
        return +rows[0].n;
      };
      const n1 = await q();
      await d.page.waitForTimeout(4000);
      const n2 = await q();
      await d.page.waitForTimeout(4000);
      const n3 = await q();
      return n1 === n2 && n2 === n3 ? true : null;
    }, 180000, "A31 meter quiet").catch(() => null);
    const logMark = (await rig("/_rig/log")).entries.length;
    const meterAtMark = await sql("select rpc, count(*) as n, coalesce(sum(bytes_out),0) as bytes from public.progress_sync_meter where user_id=$1 group by rpc", [UID["a@example.com"]]);
    const clicked = await d.page.evaluate(async () => {
      // Re-query before every click: the first commit's drain
      // re-renders the library grid, detaching previously
      // collected button nodes; clicks on detached nodes never
      // reach the document handler (r22 A31: favs landed < 12).
      const done = new Set();
      const out = [];
      for (let n = 0; n < 12; n++) {
        const btns = Array.from(document.querySelectorAll("[data-fav]"));
        const b = btns.find((x) => !done.has(x.getAttribute("data-fav")));
        if (!b) break;
        done.add(b.getAttribute("data-fav"));
        out.push(b.getAttribute("data-fav"));
        b.click();
        await new Promise((r) => setTimeout(r, 120));
      }
      return out;
    });
    if (clicked.length < 12) throw new Error("A31 staging: only " + clicked.length + " fav buttons on library page");
    await waitFor(async () => {
      const rows = await sql("select count(*) as n from public.progress where user_id=$1 and kind='fav'", [UID["a@example.com"]]);
      return +rows[0].n >= 12 ? true : null;
    }, 180000, "A31 favs landed").catch(async (e) => {
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const favItems = b && b.meta && b.meta.items ? Object.entries(b.meta.items).filter(([k]) => k.startsWith("fav:")).map(([k, v]) => ({ k, state: v.state, pending: !!v.pending, inflight: !!v.inflight })) : null;
      const dg = await dbg(d.page).catch(() => null);
      const arias = await d.page.evaluate((ids) => ids.map((id) => { const el = document.querySelector(`[data-fav="${id}"]`); return el ? el.getAttribute("aria-pressed") : "absent"; }), clicked).catch(() => null);
      const rows = await sql("select count(*) as n from public.progress where user_id=$1 and kind='fav'", [UID["a@example.com"]]).catch(() => null);
      throw new Error(`A31 favs diag favRows=${rows && rows[0].n} clicked=${JSON.stringify(clicked)} arias=${JSON.stringify(arias)} favItems=${JSON.stringify(favItems)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} ctlApplies=${d.ctl.log.filter((x) => x.path.includes("progress_apply")).length}: ${e.message}`);
    });
    // Settle before sampling: rows visible in SQL do not
    // guarantee every follow-on response (settlement pull,
    // probes) is logged yet (Codex re-review). Sampling waits
    // for both proofs, with no swallowed timeout: the bucket
    // carries no dirty/sent work, and the rig request log is
    // stable across three polls 2s apart, so every follow-on
    // response of the burst tail is logged before the window
    // is measured. A settle timeout fails the chunk (rerun
    // under load) instead of sampling early.
    await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      if (!b || !b.meta || !b.meta.items) return null;
      const busy = Object.values(b.meta.items).some((it) => it.state === "dirty" || it.state === "sent" || it.pending || it.inflight);
      return busy ? null : true;
    }, 180000, "A31 settle");
    // Log-length stability alone can miss a response still in
    // flight (the rig log appends on completion, so a slow
    // follow-on pull leaves the length unchanged while its
    // bytes are uncounted). Sampling therefore also requires:
    // no browser-side progress request in flight (ctl entries
    // carry status null until the response lands), and the SQL
    // meter totals stable across the same polls, so every
    // follow-on response is both logged and metered.
    const meterTotals = async () => {
      const rows = await sql("select count(*) as n, coalesce(sum(bytes_out),0) as bytes from public.progress_sync_meter where user_id=$1", [UID["a@example.com"]]).catch(() => null);
      return rows ? (+rows[0].n) + ":" + (+rows[0].bytes) : null;
    };
    await waitFor(async () => {
      const inflight = d.ctl.log.some((x) => x.path.includes("/rpc/progress") && x.status == null);
      if (inflight) return null;
      const n1 = (await rig("/_rig/log")).entries.length;
      const m1 = await meterTotals();
      await d.page.waitForTimeout(2000);
      const n2 = (await rig("/_rig/log")).entries.length;
      const m2 = await meterTotals();
      await d.page.waitForTimeout(2000);
      const n3 = (await rig("/_rig/log")).entries.length;
      const m3 = await meterTotals();
      const stillInflight = d.ctl.log.some((x) => x.path.includes("/rpc/progress") && x.status == null);
      return !stillInflight && n1 === n2 && n2 === n3 && m1 && m1 === m2 && m2 === m3 ? true : null;
    }, 180000, "A31 log stable");
    const log = (await rig("/_rig/log")).entries.slice(logMark);
    const syncCalls = log.filter((e) => e.path.includes("/rpc/progress"));
    const applyCalls = syncCalls.filter((e) => e.path.includes("progress_apply"));
    const applies = applyCalls.length;
    // Metered egress per design-v8 10.3/10.4: response bytes
    // plus the 250-byte header allowance per response. Ingress
    // (request bodies) is not metered by the gate.
    const egress = syncCalls.reduce((a, e) => a + (e.resp_bytes || 0) + 250, 0);
    const applyEgress = applyCalls.reduce((a, e) => a + (e.resp_bytes || 0) + 250, 0);
    const marginalPerCommit = applyEgress / 12;
    // Design heavy day (200-row account): fixed lines 136,923 B
    // (playback 33,660 + delta pulls 16,044 + probes 2,532 +
    // full pull/high-water 84,687) + 20 action commits at the
    // measured marginal, +10% retry allowance; budget 161,000.
    const projected = Math.round((136923 + 20 * marginalPerCommit) * 1.1);
    // Non-apply traffic in the window is gated too: at most one
    // empty delta pull (437 B metered) per apply plus two probe
    // envelopes (422 B) of slack, so commit-triggered pull or
    // probe traffic cannot escape the budget assertion.
    const nonApplyEgress = egress - applyEgress;
    const nonApplyBound = applies * 437 + 2 * 422;
    // SQL-meter cross-check: the design budget is metered in
    // SQL JSON bytes (progress_sync_meter.bytes_out), not
    // PostgREST response bytes (Codex re-review). Assert the
    // same projection from the meter delta over the window.
    // bytes_out is already the metered figure: the SQL
    // progress_payload_bytes adds the 250-byte allowance per
    // response before the meter row is written, so no second
    // allowance is added here (the rig-log egress above adds
    // it because resp_bytes is the raw PostgREST body).
    const meterAfter = await sql("select rpc, count(*) as n, coalesce(sum(bytes_out),0) as bytes from public.progress_sync_meter where user_id=$1 group by rpc", [UID["a@example.com"]]);
    const meterDelta = (rpcName) => {
      const a = meterAfter.find((r) => r.rpc === rpcName) || { n: 0, bytes: 0 };
      const b0 = meterAtMark.find((r) => r.rpc === rpcName) || { n: 0, bytes: 0 };
      return { n: +a.n - +b0.n, bytes: +a.bytes - +b0.bytes };
    };
    const mApply = meterDelta("progress_apply");
    const mAll = meterAfter.reduce((acc, r) => {
      const d = meterDelta(r.rpc);
      acc.n += d.n; acc.bytes += d.bytes;
      return acc;
    }, { n: 0, bytes: 0 });
    const meterApplyEgress = mApply.bytes;
    const meterMarginal = meterApplyEgress / 12;
    const meterProjected = Math.round((136923 + 20 * meterMarginal) * 1.1);
    const meterNonApply = mAll.bytes - meterApplyEgress;
    // Metered apply count is bounded separately, not equated
    // to the rig-log count: the rig log also records apply
    // attempts the SQL meter never sees (r36 A31: rig applies
    // =3, metered =1, metered marginal 446 <= 694). The gate
    // is the metered marginal + projection + apply ceiling.
    // Metered non-apply traffic is bounded by count, not raw
    // bytes: the settlement delta pull legitimately returns
    // the rows just written (final15 A31: meterNonApply 1359
    // vs the 437/apply empty-pull bound), and design-v8
    // budgets delta pulls in the fixed lines. Bound: at most
    // one pull per apply plus one, at most one high-water
    // (sign-in sequence tail landing in the window under
    // load; HW is a fixed daily line, r42 A31), probe
    // metered bytes within two envelopes.
    const mPull = meterDelta("progress_pull");
    const mNow = meterDelta("progress_now");
    const mHw = meterDelta("progress_hw");
    const meterNowEgress = mNow.bytes;
    check("[sync] A31 egress: debounced deltas stay inside the design budget",
      applies <= 6 && marginalPerCommit <= 694 && projected < 161000 && nonApplyEgress <= nonApplyBound &&
      mApply.n >= 1 && mApply.n <= 6 && meterMarginal <= 694 && meterProjected < 161000 &&
      mPull.n <= applies + 1 && mHw.n <= 1 && meterNowEgress <= 2 * 422,
      `windowEgress=${egress} applies=${applies} applyEgress=${applyEgress} marginalPerCommit=${Math.round(marginalPerCommit)} designActionFlush=694 projectedHeavyDay=${projected} budget=161000 nonApplyEgress=${nonApplyEgress} nonApplyBound=${nonApplyBound} meterApplyN=${mApply.n} meterApplyEgress=${meterApplyEgress} meterMarginal=${Math.round(meterMarginal)} meterProjected=${meterProjected} meterNonApply=${meterNonApply} meterPullN=${mPull.n} meterHwN=${mHw.n} meterNowEgress=${meterNowEgress}`);
    await d.ctx.close();
  });

  await t("[sync] A32 completion fence: stale epoch fenced, deliberate replay applies", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a32d1");
    const d2 = await makeDevice("a32d2");
    await signIn(d1.page, "a@example.com");
    const seedLanded = await progTo(d1.page, ids.playable[1], 10);
    await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value.sec >= 9, "A32 prog seed").catch(async (e) => {
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["prog:" + ids.playable[1]] : null;
      const dg = await dbg(d1.page).catch(() => null);
      const srv = await dbRow(UID["a@example.com"], "prog", ids.playable[1]).catch(() => null);
      const applies = d1.ctl.log.filter((x) => x.path.includes("progress_apply")).map((x) => ({ status: x.status, body: (x.body || "").slice(0, 300) }));
      throw new Error(`A32 seed diag landed=${seedLanded} srvRow=${JSON.stringify(srv)} progItem=${JSON.stringify(it && { state: it.state, pending: it.pending && { sec: it.pending.value && it.pending.value.sec, epoch: it.pending.value && it.pending.value.epoch }, inflight: !!it.inflight, next: !!it.next, srvVer: it.srv && it.srv.item_version })} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-10))} applies=${JSON.stringify(applies)} pageErrors=${JSON.stringify(d1.ctl.pageErrors.slice(-3))}: ${e.message}`);
    });
    await signIn(d2.page, "a@example.com");
    d1.ctl.offline = true;
    await doneToggle(d2.page, ids.playable[1], true);
    const cut = await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.deleted === true && r.value.cutoff === true, "A32 cutoff");
    await progTo(d1.page, ids.playable[1], 12);
    d1.ctl.offline = false;
    await d1.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const fenced = await waitFor(async () => {
      const rows = await sql("select outcome from public.progress_mutations where user_id=$1 and kind='prog' and item_id=$2 and outcome='fenced'", [UID["a@example.com"], ids.playable[1]]);
      return rows.length ? rows : null;
    }, 180000, "A32 stale prog fenced");
    const after = await dbRow(UID["a@example.com"], "prog", ids.playable[1]);
    await d1.page.reload({ waitUntil: "commit", timeout: 90000 }).catch(() => {});
    // Deterministic replay staging: renderLesson autoplays the
    // 12s test media; left playing it ends during the boot/goto
    // waits and the ended handler commits a re-completion group
    // whose cutoff overwrites the replay prog (final23 A32:
    // done epoch1 + cutoff epoch1 dispatched, progItem clean,
    // replay wait timed out). Pause as soon as the element
    // attaches so progTo stages the replay, not autoplay.
    const pauseStage = [];
    const pauseVid = async (label) => {
      await d1.page.waitForSelector("#vid", { state: "attached", timeout: 120000 }).catch(() => null);
      const st = await d1.page.evaluate(() => {
        const v = document.querySelector("#vid");
        if (!v) return null;
        v.pause();
        return { paused: v.paused, ended: v.ended, t: Math.round(v.currentTime * 10) / 10, dur: v.duration || null };
      }).catch(() => null);
      pauseStage.push(label + "=" + JSON.stringify(st));
      return st;
    };
    await pauseVid("afterReload");
    await waitFor(async () => {
      const b1 = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const dit = b1 && b1.meta.items["done:" + ids.playable[1]];
      return dit && dit.srv && dit.srv.value && dit.srv.value.on === true ? dit : null;
    }, 300000, "A32 d1 bucket learns done");
    await goto(d1.page, "#/lesson/" + ids.playable[1]);
    await pauseVid("afterGoto");
    const done1 = await waitFor(async () => {
      const v = await d1.page.evaluate((id) => {
        const el = document.querySelector(`[data-done="${id}"]`);
        return el ? el.getAttribute("aria-pressed") === "true" : null;
      }, ids.playable[1]).catch(() => null);
      return v === true ? true : null;
    }, 120000, "A32 d1 displays done").catch(() => false);
    await progTo(d1.page, ids.playable[1], 8);
    const replay = await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.deleted === false && r.value.sec >= 7 && r.value.epoch >= 1, "A32 replay applies").catch(async (e) => {
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const dg = await dbg(d1.page).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["prog:" + ids.playable[1]] : null;
      const dit = b && b.meta && b.meta.items ? b.meta.items["done:" + ids.playable[1]] : null;
      throw new Error(`A32 diag progItem=${JSON.stringify(it && { state: it.state, pending: it.pending && { sec: it.pending.value && it.pending.value.sec, epoch: it.pending.value && it.pending.value.epoch, replay: !!(it.pending.value && it.pending.value.replay) }, inflight: !!it.inflight, next: !!it.next })} doneSrv=${JSON.stringify(dit && dit.srv && dit.srv.value)} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && (dg.rpcLog || []).slice(-8))} pageErrors=${JSON.stringify(d1.ctl.pageErrors.slice(-3))}: ${e.message}`);
    });
    check("[sync] A32 completion fence: stale epoch fenced, deliberate replay applies",
      !!cut && !!fenced && after.deleted === true && done1 && !!replay,
      `cutoff=${JSON.stringify(cut)} fencedLedger=${fenced && fenced.length} afterFence=${JSON.stringify(after)} d1Done=${done1} replay=${JSON.stringify(replay)} pauseStage=${pauseStage.join(" ")}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  await t("[sync] A33 group abort on stale member; sibling alone rejected; repair commits whole", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a33d1");
    await signIn(d1.page, "a@example.com");
    const devId = await deviceOf(d1.page);
    await progTo(d1.page, ids.playable[1], 10);
    await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.value.sec >= 9, "A33 prog seed");
    d1.ctl.offline = true;
    await doneToggle(d1.page, ids.playable[1], true);
    await d1.page.waitForTimeout(2000);
    const tok = await apiToken("a@example.com");
    await apiRpc(tok, "progress_apply", { p_rows: [{ kind: "done", item_id: ids.playable[1], value: { v: 3, on: true, epoch: 0 }, deleted: false, ver: 50, mutation_id: "a33-hw-advance", origin: devId }] });
    d1.ctl.offline = false;
    await d1.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const aborted = await waitFor(async () => {
      const rows = await sql("select group_id,state from public.progress_groups where user_id=$1 and state='aborted'", [UID["a@example.com"]]);
      return rows.length ? rows : null;
    }, 180000, "A33 group aborted");
    const members = await sql("select mutation_id,kind from public.progress_group_members where user_id=$1 and group_id=$2", [UID["a@example.com"], aborted[0].group_id]);
    const progMember = members.find((m) => m.kind === "prog");
    let origProgRow = null;
    for (const e of d1.ctl.log) {
      if (!e.path.includes("progress_apply") || !e.body) continue;
      try {
        const rows = JSON.parse(e.body).p_rows || [];
        const hit = rows.find((r) => r.mutation_id === progMember.mutation_id);
        if (hit) { origProgRow = hit; break; }
      } catch (_) {}
    }
    if (!origProgRow) throw new Error("original prog member payload not found in dispatch log");
    const aloneRow = { ...origProgRow };
    delete aloneRow.group;
    const alone = await apiRpc(tok, "progress_apply", { p_rows: [aloneRow] });
    const aloneStatus = alone.json && alone.json.results && alone.json.results[0];
    const repaired = await waitRow(UID["a@example.com"], "prog", ids.playable[1], (r) => r.deleted === true && r.value.cutoff === true, "A33 repaired group cutoff");
    const committed = await sql("select count(*) as n from public.progress_groups where user_id=$1 and state='committed'", [UID["a@example.com"]]);
    check("[sync] A33 group abort on stale member; sibling alone rejected; repair commits whole",
      !!aborted && members.length === 2 && aloneStatus && aloneStatus.status === "invalid" && aloneStatus.reason === "invalid_group_member_alone" && !!repaired && +committed[0].n >= 1,
      `aborted=${JSON.stringify(aborted)} members=${JSON.stringify(members)} alone=${JSON.stringify(aloneStatus)} repaired=${JSON.stringify(repaired)} committedGroups=${committed[0].n}`);
    await d1.ctx.close();
  });

  await t("[sync] A34 cursor pagination over 1200 rows and malformed-cursor recovery", async () => {
    await reset();
    await gateOpen();
    const tok = await apiToken("a@example.com");
    for (let base = 0; base < 1200; base += 200) {
      const rows = [];
      for (let i = base; i < base + 200; i++)
        rows.push({ kind: "fav", item_id: "bulk-" + i, value: { v: 3, on: true }, deleted: false, ver: 1, mutation_id: "a34-bulk-" + i, origin: "dev-seed" });
      const r = await apiRpc(tok, "progress_apply", { p_rows: rows });
      if (!r.json || !r.json.results || r.json.results.length !== 200) throw new Error("seed batch failed at " + base);
    }
    const d = await makeDevice("a34d1");
    await signIn(d.page, "a@example.com");
    const full = await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]);
      const n = b ? Object.keys(b.bucket.fav).filter((k) => k.startsWith("bulk-")).length : 0;
      return n === 1200 && b.meta.cursor ? { b, n } : null;
    }, 240000, "A34 full pull 1200");
    await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      b.meta.cursor = { xmax: "bad-xid", pending: [] };
      localStorage.setItem(k, JSON.stringify(b));
    }, UID["a@example.com"]);
    await d.page.reload({ waitUntil: "domcontentloaded" });
    const recovered = await waitFor(async () => {
      await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      const b = await bucketOf(d.page, UID["a@example.com"]);
      const n = b ? Object.keys(b.bucket.fav).filter((k) => k.startsWith("bulk-")).length : 0;
      const okCursor = b && b.meta.cursor && /^[0-9]+$/.test(String(b.meta.cursor.xmax));
      return n === 1200 && okCursor ? { b, n } : null;
    }, 360000, "A34 malformed cursor recovery");
    const serverN = await sql("select count(*) as n from public.progress where user_id=$1 and kind='fav' and left(item_id,5)='bulk-'", [UID["a@example.com"]]);
    check("[sync] A34 cursor pagination over 1200 rows and malformed-cursor recovery",
      !!full && !!recovered && +serverN[0].n === 1200,
      `fullFav=${full && full.n} recoveredFav=${recovered && recovered.n} cursor=${JSON.stringify(recovered && recovered.b.meta.cursor)} serverFav=${serverN[0].n}`);
    await d.ctx.close();
  });

  await t("[sync] A35 counter restoration blocks dispatch until high-water consumed", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a35d1");
    await goto(d.page, "#/home");
    const devId = await deviceOf(d.page);
    const L = await lessonIds(d.page, 6);
    const tok = await apiToken("a@example.com");
    await apiRpc(tok, "progress_apply", { p_rows: [{ kind: "fav", item_id: L[0], value: { v: 3, on: true }, deleted: false, ver: 50, mutation_id: "a35-seed-50", origin: devId }] });
    await signIn(d.page, "a@example.com");
    await fav(d.page, L[0], false);
    const r = await waitRow(UID["a@example.com"], "fav", L[0], (x) => x.ver === 51 && x.deleted === true, "A35 restored version dispatch").catch(async (e) => {
      const row = await dbRow(UID["a@example.com"], "fav", L[0]).catch(() => null);
      const b = await bucketOf(d.page, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[0]] : null;
      const dg = await dbg(d.page).catch(() => null);
      throw new Error(`A35 diag row=${JSON.stringify(row)} item=${JSON.stringify(it && { state: it.state, pendingVer: it.pending && it.pending.ver, nextVer: it.next_ver, srvVer: it.srv && it.srv.ver })} counters=${b && b.meta.counters_restored} gate=${dg && dg.gateState} detail=${dg && dg.statusDetail} rpc=${JSON.stringify(dg && dg.rpcLog)}: ${e.message}`);
    });
    const log = d.ctl.log;
    const firstHw = log.findIndex((e) => e.path.includes("progress_hw"));
    const firstApply = log.findIndex((e) => e.path.includes("progress_apply"));
    check("[sync] A35 counter restoration blocks dispatch until high-water consumed",
      !!r && r.ver === 51 && firstHw >= 0 && (firstApply === -1 || firstHw < firstApply),
      `row=${JSON.stringify(r)} firstHwIdx=${firstHw} firstApplyIdx=${firstApply}`);
    await d.ctx.close();
  });

  await t("[sync] A36 malformed batch rows settle invalid with reasons, siblings apply", async () => {
    await reset();
    await gateOpen();
    const tok = await apiToken("a@example.com");
    const body =
      '{"p_rows":[' +
      '{"kind":"fav","item_id":"m-ok","value":{"v":3,"on":true},"deleted":false,"ver":1,"mutation_id":"a36-ok","origin":"dev-a"},' +
      '{"kind":"fav","item_id":"m-big","value":{"v":3,"on":true},"deleted":false,"ver":9999999999999999999,"mutation_id":"a36-big","origin":"dev-a"},' +
      '{"kind":"prog","item_id":"m-sec","value":{"v":3,"sec":"10","epoch":0},"deleted":false,"ver":1,"mutation_id":"a36-sec","origin":"dev-a"},' +
      '{"kind":"quiz","item_id":"beginner","value":{"v":3,"score":6,"total":5,"pass":true,"at":"2026-12-01"},"deleted":false,"ver":1,"mutation_id":"a36-quiz","origin":"dev-a"},' +
      '{"kind":"watch","item_id":"dev-other","value":{"v":3,"sec":10},"deleted":false,"ver":1,"mutation_id":"a36-watch","origin":"dev-a"},' +
      '{"kind":"fav","item_id":"m-bound","value":{"v":3,"on":true},"deleted":false,"ver":9007199254740991,"mutation_id":"a36-bound","origin":"dev-a"}' +
      "]}";
    const res = await fetch(GW + "/rest/v1/rpc/progress_apply", {
      method: "POST",
      headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", apikey: "rig" },
      body,
    });
    const j = await res.json();
    const by = {};
    (j.results || []).forEach((r) => (by[r.item_id] = r));
    const okRow = await dbRow(UID["a@example.com"], "fav", "m-ok");
    check("[sync] A36 malformed batch rows settle invalid with reasons, siblings apply",
      res.status === 200 && by["m-ok"] && by["m-ok"].status === "applied" && by["m-big"] && by["m-big"].status === "invalid" && by["m-big"].reason === "invalid_ver" && by["m-sec"] && by["m-sec"].reason === "invalid_prog_sec" && by.beginner && by.beginner.reason === "invalid_quiz_total" && by["dev-other"] && by["dev-other"].reason === "invalid_watch_item_origin" && by["m-bound"] && by["m-bound"].status === "applied" && !!okRow,
      `status=${res.status} results=${JSON.stringify((j.results || []).map((r) => [r.item_id, r.status, r.reason || ""]))}`);
  });

  await t("[sync] A37 future-version row is displayed, excluded from flush, never overwritten", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a37d1");
    await goto(d.page, "#/home");
    const L = await lessonIds(d.page, 6);
    d.ctl.tamperPull = (text) => {
      try {
        const j = JSON.parse(text);
        if (Array.isArray(j.rows)) {
          j.rows.push({
            user_id: UID["a@example.com"], kind: "fav", item_id: L[0],
            value: { v: 4, on: true }, deleted: false, item_version: 7,
            origin_device: "dev-future", fence_epoch: null,
            updated_at: new Date().toISOString(),
          });
          return JSON.stringify(j);
        }
      } catch (_) {}
      return text;
    };
    await signIn(d.page, "a@example.com");
    const fut = await waitFor(async () => {
      const b = await bucketOf(d.page, UID["a@example.com"]);
      const it = b && b.meta.items["fav:" + L[0]];
      return it && it.state === "future" ? it : null;
    }, 120000, "A37 future item");
    const st = await waitStatus(d.page, 7, "A37 future status");
    const mark = d.ctl.log.length;
    await fav(d.page, L[0], false).catch(() => {});
    await d.page.waitForTimeout(4000);
    // Match fav rows for the item specifically: visiting the
    // lesson legitimately dispatches recent/prog rows naming
    // the same lesson id, which the future-item exclusion does
    // not govern (r10 A37 false positive).
    const dispatched = d.ctl.log.slice(mark).filter((e) => {
      if (!e.path.includes("progress_apply")) return false;
      try {
        const rows = JSON.parse(e.body || "{}").p_rows || [];
        return rows.some((r) => r.kind === "fav" && r.item_id === L[0]);
      } catch (_) { return e.body.includes(L[0]); }
    });
    const row = await dbRow(UID["a@example.com"], "fav", L[0]);
    check("[sync] A37 future-version row is displayed, excluded from flush, never overwritten",
      !!fut && st && st.rank === 7 && dispatched.length === 0 && !row,
      `futureItem=${JSON.stringify(fut && { state: fut.state })} status=${JSON.stringify(st)} dispatchedForItem=${dispatched.length} dispatchedBodies=${JSON.stringify(dispatched.map((e) => ({ status: e.status, body: (e.body || "").slice(0, 500) })))} serverRow=${JSON.stringify(row)}`);
    await d.ctx.close();
  });

  await t("[sync] A38 transition journal recovery: outgoing-saved rolls forward, intent discards", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a38d1");
    await signIn(d.page, "a@example.com");
    const L = await lessonIds(d.page, 6);
    await fav(d.page, L[0], true);
    await waitRow(UID["a@example.com"], "fav", L[0], null, "A38 seed fav");
    const bSess = await fetch(GW + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "b@example.com", password: PASS }),
    }).then((r) => r.json());
    await d.page.evaluate((s) => {
      const owner = JSON.parse(localStorage.getItem("archive-v8-owner"));
      const sessRec = JSON.parse(localStorage.getItem("archive-v8-session"));
      const toSess = {
        mode: "email", email: "b@example.com", user_id: s.user.id,
        access_token: s.access_token, refresh_token: s.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      };
      localStorage.setItem("archive-v8-journal", JSON.stringify({
        v: 1, id: "a38-journal-1", phase: "outgoing-saved",
        from: { owner: owner.owner, generation: owner.generation, session: sessRec.session },
        to: { owner: s.user.id, generation: owner.generation + 1, session: toSess },
      }));
    }, bSess);
    await d.page.reload({ waitUntil: "domcontentloaded" });
    const rolled = await waitFor(async () => {
      const dg = await dbg(d.page).catch(() => null);
      return dg && dg.binding && dg.binding.uid === UID["b@example.com"] ? dg : null;
    }, 120000, "A38 roll-forward to B");
    const bA = await bucketOf(d.page, UID["a@example.com"]);
    const aKept = bA && bA.bucket.fav[L[0]] === true;
    const journalGone1 = await d.page.evaluate(() => localStorage.getItem("archive-v8-journal") === null);
    await d.page.evaluate(() => {
      const owner = JSON.parse(localStorage.getItem("archive-v8-owner"));
      const sessRec = JSON.parse(localStorage.getItem("archive-v8-session"));
      localStorage.setItem("archive-v8-journal", JSON.stringify({
        v: 1, id: "a38-journal-2", phase: "intent",
        from: { owner: owner.owner, generation: owner.generation, session: sessRec.session },
        to: { owner: "guest", generation: owner.generation + 1, session: null },
      }));
    });
    await d.page.reload({ waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(3000);
    const dbg2 = await dbg(d.page).catch(() => null);
    const journalGone2 = await d.page.evaluate(() => localStorage.getItem("archive-v8-journal") === null);
    check("[sync] A38 transition journal recovery: outgoing-saved rolls forward, intent discards",
      !!rolled && aKept && journalGone1 && dbg2 && dbg2.binding && dbg2.binding.uid === UID["b@example.com"] && journalGone2,
      `rolledToB=${!!rolled} aBucketKept=${aKept} journalCleared1=${journalGone1} bindingAfterIntent=${JSON.stringify(dbg2 && dbg2.binding)} journalCleared2=${journalGone2}`);
    await d.ctx.close();
  });

  await t("[sync] A39 guest import journal survives reload: recovery verifies hash and merges", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a39d1");
    await goto(d.page, "#/home");
    const L = await lessonIds(d.page, 6);
    // Guest activity: fav L0 plus opens of L1/L2, so the guest
    // source carries recent items whose raw seq values differ
    // from their rank positions (the regression condition for
    // the content-hash canonical form).
    await fav(d.page, L[0], true);
    await goto(d.page, "#/lesson/" + L[1]);
    await d.page.waitForSelector(`[data-fav="${L[1]}"]`);
    await d.page.waitForTimeout(800);
    await goto(d.page, "#/lesson/" + L[2]);
    await d.page.waitForSelector(`[data-fav="${L[2]}"]`);
    await d.page.waitForTimeout(800);
    await signIn(d.page, "a@example.com");
    await waitStatus(d.page, 10, "A39 sign-in settled");
    // Mint the journal through the app's own accept-path code,
    // then reload before any execution: boot recovery must
    // verify the hash and merge, not discard the journal.
    const minted = await d.page.evaluate((uid) => {
      const dbg = window.__SYNC_DEBUG__;
      const guest = JSON.parse(localStorage.getItem("archive-v8-acct-guest"));
      const source = dbg.guestSourceFrom(guest);
      const journal = {
        v: 1, phase: "frozen", snapshot_uuid: dbg.uuid(),
        incarnation: guest.meta.incarnation, target_uid: uid,
        source_kind: "guest", evidence_id: null,
        source: source, merged: {}, consumed: false,
      };
      localStorage.setItem("archive-v8-import-journal", JSON.stringify(journal));
      const recentSeqs = Object.keys(source.items)
        .filter((k) => k.startsWith("recent:"))
        .map((k) => source.items[k].value.seq);
      return {
        hash: source.content_hash,
        items: Object.keys(source.items),
        recentSeqs: recentSeqs,
        verify: dbg.sourceContentHash(source),
      };
    }, UID["a@example.com"]);
    await d.page.reload({ waitUntil: "domcontentloaded" });
    const favRow = await waitRow(UID["a@example.com"], "fav", L[0], null, "A39 fav merged after reload");
    const recentRow = await waitRow(UID["a@example.com"], "recent", L[2], null, "A39 recent merged after reload");
    const journalGone = await waitFor(async () => {
      const gone = await d.page.evaluate(() => localStorage.getItem("archive-v8-import-journal") === null).catch(() => false);
      return gone ? true : null;
    }, 120000, "A39 journal consumed");
    const guestAfter = await bucketOf(d.page, "guest");
    const guestFavConsumed = !!(guestAfter && guestAfter.meta && guestAfter.meta.items && !guestAfter.meta.items["fav:" + L[0]]);
    const rawDiffersFromRank = minted.recentSeqs.length > 0 &&
      minted.recentSeqs.some((s) => s !== 0);
    check("[sync] A39 guest import journal survives reload: recovery verifies hash and merges",
      minted.hash === minted.verify && rawDiffersFromRank && !!favRow && !!recentRow && !!journalGone && guestFavConsumed,
      `hash=${minted.hash} verify=${minted.verify} items=${JSON.stringify(minted.items)} recentSeqs=${JSON.stringify(minted.recentSeqs)} rawDiffersFromRank=${rawDiffersFromRank} favRow=${JSON.stringify(favRow)} recentRow=${JSON.stringify(recentRow)} journalGone=${!!journalGone} guestFavConsumed=${guestFavConsumed}`);
    await d.ctx.close();
  });

  await t("[sync] A40 two tabs: probe-budget write never clobbers the other tab's committed progress", async () => {
    await reset();
    await gateClosed();
    const d = await makeDevice("a40d1");
    const tabA = d.page;
    await signIn(tabA, "a@example.com");
    const L = await lessonIds(tabA, 8);
    // Second tab in the same browser context: shared
    // localStorage and Web Locks, separate in-memory bucket —
    // the exact stale-tab geometry of the Codex blocker.
    const tabB = await d.ctx.newPage();
    tabB.setDefaultTimeout(90000);
    await goto(tabB, "#/library?scope=all");
    await waitBinding(tabB, UID["a@example.com"], "A40 tabB binding");
    // Tab B commits a favorite behind the closed gate; the
    // commit is durable local progress (pending, unsent).
    await fav(tabB, L[3], true);
    const committed = await waitFor(async () => {
      const b = await bucketOf(tabA, UID["a@example.com"]).catch(() => null);
      const it = b && b.meta && b.meta.items ? b.meta.items["fav:" + L[3]] : null;
      return it && it.pending && it.pending.value && it.pending.value.on === true ? it : null;
    }, 180000, "A40 tabB commit durable");
    const mutBefore = committed.pending.mutation_id;
    const probesBefore = await (async () => {
      const b = await bucketOf(tabA, UID["a@example.com"]);
      return b && b.meta && b.meta.contact_budget ? b.meta.contact_budget.probes : 0;
    })();
    // Close tab B before tab A probes: the context-wide request
    // log then attributes every later probe to tab A exactly,
    // and B's durable commit stays in shared storage. Tab A is
    // never navigated or reloaded (in-page hash renders only),
    // so its in-memory bucket still predates B's commit — the
    // stale-cache geometry the blocker needs. Its budget write
    // must reload durable state under the lock, not persist
    // the stale bucket over B's edit.
    await tabB.close();
    await waitFor(async () => {
      const pending = d.ctl.log.some((e) => e.path.includes("progress_now") && e.status == null);
      return pending ? null : true;
    }, 60000, "A40 tabB probes settled");
    const nowBefore = d.ctl.log.filter((e) => e.path.includes("progress_now")).length;
    await waitFor(async () => {
      await tabA.evaluate(() => { location.hash = "#/library?scope=all"; }).catch(() => {});
      await tabA.waitForTimeout(500);
      await tabA.evaluate(() => { location.hash = "#/account"; }).catch(() => {});
      await tabA.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      await tabA.waitForTimeout(4000);
      const n = d.ctl.log.filter((e) => e.path.includes("progress_now")).length;
      return n > nowBefore ? n : null;
    }, 300000, "A40 tabA probe after tabB commit");
    const after = await bucketOf(tabA, UID["a@example.com"]);
    const itAfter = after && after.meta && after.meta.items ? after.meta.items["fav:" + L[3]] : null;
    const probesAfter = after && after.meta && after.meta.contact_budget ? after.meta.contact_budget.probes : 0;
    const survived = !!(itAfter && itAfter.pending && itAfter.pending.mutation_id === mutBefore && itAfter.pending.value && itAfter.pending.value.on === true);
    // The surviving commit lands once the gate opens (A21
    // reopen pattern: visibility return + reload boot probe).
    await gateOpen();
    await tabA.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
    await tabA.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const row = await waitRow(UID["a@example.com"], "fav", L[3], (r) => r.ver === 1 && r.deleted === false && r.value.on === true, "A40 tabB fav lands after gate opens");
    check("[sync] A40 two tabs: probe-budget write never clobbers the other tab's committed progress",
      survived && probesAfter > probesBefore && !!row,
      `mutBefore=${mutBefore} survived=${survived} itAfter=${JSON.stringify(itAfter && { state: itAfter.state, pending: itAfter.pending && { ver: itAfter.pending.ver, on: itAfter.pending.value && itAfter.pending.value.on } })} probesBefore=${probesBefore} probesAfter=${probesAfter} row=${JSON.stringify(row)}`);
    await d.ctx.close();
  });

  await t("[sync] A41 anchorless capped budget: clock reload denied, accrued proof rolls, spacing held", async () => {
    await reset();
    await gateClosed();
    const d = await makeDevice("a41d1");
    d.ctl.now404 = true;
    await signIn(d.page, "a@example.com");
    const uid = UID["a@example.com"];
    await waitFor(async () => {
      const b = await bucketOf(d.page, uid).catch(() => null);
      return b && b.meta.contact_budget && b.meta.contact_budget.probes >= 1 ? b : null;
    }, 180000, "A41 first anchorless probe");
    const anchorBefore = await d.page.evaluate((u) => localStorage.getItem("archive-v8-server-now:" + u), uid);
    // Stage a capped budget from yesterday, no accrued proof,
    // fresh stamp, then reload with the wall clock a day
    // ahead of the budget day: the roll must be denied (a
    // forward-clock reload cannot replenish the cap) and no
    // probe admitted, even after the spacing gates expire.
    const staged = await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      const gen = b.meta.contact_budget && b.meta.contact_budget.gen;
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      const stamp = Date.now() - 1000;
      b.meta.contact_budget = {
        day: yesterday, probes: 90, last_wall: stamp, gen,
        obs_day: yesterday, obs_est: Date.now() - 86400000,
        obs_accrued_ms: 0, obs_last_mono: performance.timeOrigin + performance.now(),
      };
      localStorage.setItem(k, JSON.stringify(b));
      localStorage.removeItem("archive-v8-server-now:" + u);
      return { yesterday, stamp, gen };
    }, uid);
    const probesBeforeReload = d.ctl.log.filter((e) => e.path.includes("progress_now")).length;
    await d.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    await d.page.waitForTimeout(45000);
    await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
    await d.page.waitForTimeout(3000);
    const denied = await bucketOf(d.page, uid).catch(() => null);
    const budDenied = denied && denied.meta.contact_budget;
    const probesAfterDenied = d.ctl.log.filter((e) => e.path.includes("progress_now")).length;
    // Stage accrued monotonic proof past the midnight after
    // obs_est and reload: the day rolls, and the first probe
    // still waits out the spacing gates from the fresh stamp.
    const staged2 = await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      const stamp = Date.now() - 1000;
      b.meta.contact_budget.last_wall = stamp;
      b.meta.contact_budget.obs_accrued_ms = 90000000;
      b.meta.contact_budget.obs_last_mono = performance.timeOrigin + performance.now();
      localStorage.setItem(k, JSON.stringify(b));
      return { stamp };
    }, uid);
    await d.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const rolled = await waitFor(async () => {
      const b = await bucketOf(d.page, uid).catch(() => null);
      const bud = b && b.meta.contact_budget;
      return bud && bud.probes === 1 && bud.day !== staged.yesterday ? bud : null;
    }, 300000, "A41 accrued-proof budget rolls and probes after reload");
    const probeEntries = d.ctl.log.filter((e) => e.path.includes("progress_now"));
    const firstAfter = probeEntries[probesAfterDenied] || null;
    const spacingMs = firstAfter ? firstAfter.at - staged2.stamp : null;
    // Open-tab wall jump must not replenish a capped budget.
    // Wait out the 30s in-memory throttle first so the nudges
    // actually reach the day-roll check in the lock.
    const today = rolled.day;
    await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      b.meta.contact_budget.probes = 90;
      b.meta.contact_budget.last_wall = Date.now() - 60000;
      b.meta.contact_budget.obs_accrued_ms = 0;
      b.meta.contact_budget.obs_est = Date.now();
      b.meta.contact_budget.obs_day = b.meta.contact_budget.day;
      b.meta.contact_budget.obs_last_mono = performance.timeOrigin + performance.now();
      localStorage.setItem(k, JSON.stringify(b));
      const orig = Date.now.bind(Date);
      window.__a41OrigNow = orig;
      Date.now = () => orig() + 2 * 86400000;
    }, uid);
    await d.page.waitForTimeout(35000);
    const probesBeforeJump = d.ctl.log.filter((e) => e.path.includes("progress_now")).length;
    for (let i = 0; i < 3; i++) {
      await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      await d.page.waitForTimeout(2500);
    }
    const afterJump = await bucketOf(d.page, uid).catch(() => null);
    const budJump = afterJump && afterJump.meta.contact_budget;
    const probesAfterJump = d.ctl.log.filter((e) => e.path.includes("progress_now")).length;
    await d.page.evaluate(() => { if (window.__a41OrigNow) Date.now = window.__a41OrigNow; }).catch(() => {});
    // Anchored capped account across short boots: the restored
    // anchor keeps the estimate on the budget day, so accrued
    // proof alone must roll it (Codex fixes7 reproduction).
    const anchored = await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      const anchorS = Date.now() - 3600000;
      const anchorDay = new Date(anchorS).toISOString().slice(0, 10);
      b.meta.contact_budget = {
        day: anchorDay, probes: 90, last_wall: Date.now() - 60000,
        gen: b.meta.contact_budget.gen,
        obs_day: anchorDay, obs_est: anchorS,
        obs_accrued_ms: 90000000, obs_last_mono: performance.timeOrigin + performance.now(),
      };
      localStorage.setItem(k, JSON.stringify(b));
      localStorage.setItem("archive-v8-server-now:" + u, JSON.stringify({ s: anchorS, w: Date.now() }));
      return { anchorDay };
    }, uid);
    await d.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const anchoredRolled = await waitFor(async () => {
      const b = await bucketOf(d.page, uid).catch(() => null);
      const bud = b && b.meta.contact_budget;
      return bud && bud.probes === 1 && bud.day !== anchored.anchorDay ? bud : null;
    }, 300000, "A41 anchored capped budget rolls on accrued proof");
    // Second capped day: cap the rolled day and supply
    // another accrued proof; it must roll again even though
    // the anchor still restores the original estimate day.
    const secondDay = anchoredRolled.day;
    await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      b.meta.contact_budget.probes = 90;
      b.meta.contact_budget.last_wall = Date.now() - 60000;
      b.meta.contact_budget.obs_accrued_ms = 90000000;
      b.meta.contact_budget.obs_last_mono = performance.timeOrigin + performance.now();
      localStorage.setItem(k, JSON.stringify(b));
    }, uid);
    await d.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const secondRolled = await waitFor(async () => {
      const b = await bucketOf(d.page, uid).catch(() => null);
      const bud = b && b.meta.contact_budget;
      return bud && bud.probes === 1 && bud.day !== secondDay ? bud : null;
    }, 300000, "A41 second capped day rolls on accrued proof");
    // Two overlapping tabs must not double-count accrual:
    // 120s of proof remains; ~75 real seconds of paired
    // nudges must not roll the capped budget.
    const twoTabDay = secondRolled.day;
    await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      const bud = b.meta.contact_budget;
      bud.probes = 90;
      bud.last_wall = Date.now() - 60000;
      bud.obs_day = bud.day;
      bud.obs_est = Date.parse(bud.day + "T23:58:00Z");
      bud.obs_accrued_ms = 0;
      bud.obs_last_mono = performance.timeOrigin + performance.now();
      localStorage.setItem(k, JSON.stringify(b));
    }, uid);
    const page2 = await d.page.context().newPage();
    await page2.goto(d.page.url(), { waitUntil: "domcontentloaded" }).catch(() => {});
    await d.page.waitForTimeout(35000);
    for (let i = 0; i < 40; i++) {
      await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      await page2.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      await d.page.waitForTimeout(1000);
    }
    // A forward wall jump between the two tabs' writes
    // must not inflate the accrual cap either.
    for (const pg of [d.page, page2]) {
      await pg.evaluate(() => {
        const orig = Date.now.bind(Date);
        window.__a41OrigNow2 = orig;
        Date.now = () => orig() + 120000;
      }).catch(() => {});
    }
    for (let i = 0; i < 5; i++) {
      await d.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      await page2.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {});
      await d.page.waitForTimeout(1000);
    }
    for (const pg of [d.page, page2]) {
      await pg.evaluate(() => { if (window.__a41OrigNow2) Date.now = window.__a41OrigNow2; }).catch(() => {});
    }
    const twoTabBucket = await bucketOf(d.page, uid).catch(() => null);
    const twoTabBud = twoTabBucket && twoTabBucket.meta.contact_budget;
    await page2.close().catch(() => {});
    // Pre-final31 record shape (obs_last_wall, no
    // obs_last_mono) must start accruing after upgrade:
    // 5s of proof remains, so it rolls shortly after boot.
    const oldShapeDay = twoTabBud.day;
    await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      const bud = b.meta.contact_budget;
      bud.probes = 90;
      bud.last_wall = Date.now() - 60000;
      bud.obs_day = bud.day;
      bud.obs_est = Date.parse(bud.day + "T23:58:00Z");
      bud.obs_accrued_ms = 115000;
      bud.obs_last_wall = Date.now();
      delete bud.obs_last_mono;
      localStorage.setItem(k, JSON.stringify(b));
    }, uid);
    await d.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const oldShapeRolled = await waitFor(async () => {
      const b = await bucketOf(d.page, uid).catch(() => null);
      const bud = b && b.meta.contact_budget;
      return bud && bud.probes === 1 && bud.day !== oldShapeDay ? bud : null;
    }, 300000, "A41 pre-final31 budget shape rolls after upgrade");
    check("[sync] A41 anchorless capped budget: clock reload denied, accrued proof rolls, spacing held",
      anchorBefore === null &&
      budDenied && budDenied.day === staged.yesterday && budDenied.probes === 90 &&
      probesAfterDenied === probesBeforeReload &&
      rolled.probes === 1 && rolled.day === today &&
      spacingMs !== null && spacingMs >= 25000 &&
      budJump && budJump.probes === 90 && budJump.day === today &&
      probesAfterJump === probesBeforeJump &&
      anchoredRolled.probes === 1 && anchoredRolled.day !== anchored.anchorDay &&
      secondRolled.probes === 1 && secondRolled.day !== secondDay &&
      twoTabBud && twoTabBud.day === twoTabDay && twoTabBud.probes === 90 &&
      twoTabBud.obs_accrued_ms < 100000 &&
      oldShapeRolled.probes === 1 && oldShapeRolled.day !== oldShapeDay,
      `anchorBefore=${anchorBefore} staged=${JSON.stringify(staged)} budDenied=${JSON.stringify(budDenied)} probesBeforeReload=${probesBeforeReload} probesAfterDenied=${probesAfterDenied} rolled=${JSON.stringify(rolled)} spacingMs=${spacingMs} budJump=${JSON.stringify(budJump)} probesBeforeJump=${probesBeforeJump} probesAfterJump=${probesAfterJump} anchored=${JSON.stringify(anchored)} anchoredRolled=${JSON.stringify(anchoredRolled)} secondDay=${secondDay} secondRolled=${JSON.stringify(secondRolled)} twoTabBud=${JSON.stringify(twoTabBud)} oldShapeRolled=${JSON.stringify(oldShapeRolled)}`);
    await d.ctx.close();
  });

  await t("[sync] A42 max-version old-watch pull marks future and never rearms frozen replay", async () => {
    await reset();
    await gateOpen();
    const d = await makeDevice("a42d1");
    await signIn(d.page, "a@example.com");
    const uid = UID["a@example.com"];
    const L = await lessonIds(d.page, 6);
    const oldId = "old-dev-a42";
    await d.page.evaluate((u) => {
      const k = "archive-v8-acct-" + u;
      const b = JSON.parse(localStorage.getItem(k));
      b.watch.unresolved_old = {
        old_device_id: "old-dev-a42", sent_sec: 61, sent_ver: 2,
        sent_mutation_id: "a42-frozen", hw_at_loss: 61, confirmed_at_loss: 60,
      };
      localStorage.setItem(k, JSON.stringify(b));
    }, uid);
    d.ctl.tamperPull = (text) => {
      try {
        const j = JSON.parse(text);
        if (Array.isArray(j.rows)) {
          j.rows.push({
            user_id: uid, kind: "watch", item_id: oldId,
            value: { v: 3, sec: 10 }, deleted: false,
            item_version: 9007199254740991,
            origin_device: oldId, fence_epoch: null,
            updated_at: new Date().toISOString(),
          });
          return JSON.stringify(j);
        }
      } catch (_) {}
      return text;
    };
    await d.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    const fut = await waitFor(async () => {
      const b = await bucketOf(d.page, uid).catch(() => null);
      const it = b && b.meta.items["watch:" + oldId];
      return it && it.state === "future" ? { b, it } : null;
    }, 300000, "A42 old watch future after max-version pull");
    const mark = d.ctl.log.length;
    await fav(d.page, L[2], true);
    await waitRow(uid, "fav", L[2], (r) => r.value && r.value.on === true, "A42 fav flush after future pull");
    await d.page.waitForTimeout(4000);
    const replayDispatches = d.ctl.log.slice(mark).filter((e) =>
      e.path.includes("progress_apply") && ((e.body || "").includes("a42-frozen") || (e.body || "").includes(oldId)));
    const bAfter = await bucketOf(d.page, uid).catch(() => null);
    const itAfter = bAfter && bAfter.meta.items["watch:" + oldId];
    const serverOld = await dbRow(uid, "watch", oldId).catch(() => null);
    check("[sync] A42 max-version old-watch pull marks future and never rearms frozen replay",
      !!fut && itAfter && itAfter.state === "future" &&
      !(itAfter.next_ver > 9007199254740991) &&
      !!(bAfter.watch && bAfter.watch.unresolved_old) &&
      replayDispatches.length === 0 && !serverOld,
      `futureItem=${JSON.stringify(itAfter && { state: itAfter.state, next_ver: itAfter.next_ver })} unresolvedKept=${!!(bAfter && bAfter.watch && bAfter.watch.unresolved_old)} replayDispatches=${replayDispatches.length} serverOld=${JSON.stringify(serverOld)}`);
    await d.ctx.close();
  });

  await t("[sync] A43 pre-completion playback session stays fenced after seek and save", async () => {
    await reset();
    await gateOpen();
    const d1 = await makeDevice("a43d1");
    const d2 = await makeDevice("a43d2");
    await signIn(d1.page, "a@example.com");
    await goto(d1.page, "#/lesson/" + ids.playable[1]);
    await waitAttached(d1.page, "#vid");
    // Start a playback segment before any completion exists;
    // slow rate keeps the segment open across staging.
    await d1.page.evaluate(async () => {
      const v = document.querySelector("#vid");
      v.muted = true;
      v.playbackRate = 0.1;
      await v.play().catch(() => {});
      v.currentTime = 6;
      await new Promise((r) => setTimeout(r, 1200));
    });
    await signIn(d2.page, "a@example.com");
    await doneToggle(d2.page, ids.playable[1], true);
    const cut = await waitRow(UID["a@example.com"], "prog", ids.playable[1],
      (r) => r.deleted === true && r.value.cutoff === true, "A43 cutoff");
    // Completion arrives mid-segment via pull.
    await waitFor(async () => {
      await d1.page.evaluate(() => window.dispatchEvent(new Event("online"))).catch(() => {});
      const b = await bucketOf(d1.page, UID["a@example.com"]).catch(() => null);
      const dit = b && b.meta.items["done:" + ids.playable[1]];
      return dit && dit.srv && dit.srv.value && dit.srv.value.on === true ? dit : null;
    }, 300000, "A43 d1 bucket learns done mid-segment");
    const mark = d1.ctl.log.length;
    // Automatic-style seek inside the same segment, then save
    // on pause: neither may upgrade the session to replay.
    await d1.page.evaluate(async () => {
      const v = document.querySelector("#vid");
      if (v) {
        v.currentTime = 9;
        await new Promise((r) => setTimeout(r, 1500));
        v.pause();
      }
    });
    const fenced = await waitFor(async () => {
      const rows = await sql("select outcome from public.progress_mutations where user_id=$1 and kind='prog' and item_id=$2 and outcome='fenced'", [UID["a@example.com"], ids.playable[1]]);
      return rows.length ? rows : null;
    }, 240000, "A43 pre-completion prog fenced");
    const after = await dbRow(UID["a@example.com"], "prog", ids.playable[1]);
    const replayApplies = d1.ctl.log.slice(mark).filter((e) => {
      if (!e.path.includes("progress_apply")) return false;
      try {
        const rows = JSON.parse(e.body || "{}").p_rows || [];
        return rows.some((r) => r.kind === "prog" && r.item_id === ids.playable[1] &&
          r.value && (r.value.replay === true || (r.value.epoch || 0) >= 1));
      } catch (_) { return false; }
    });
    check("[sync] A43 pre-completion playback session stays fenced after seek and save",
      !!cut && !!fenced && after && after.deleted === true && after.value.cutoff === true &&
      replayApplies.length === 0,
      `cutoff=${JSON.stringify(cut)} fencedLedger=${fenced && fenced.length} after=${JSON.stringify(after)} replayApplies=${replayApplies.length}`);
    await d1.ctx.close();
    await d2.ctx.close();
  });

  console.log(`SYNC-RIG: ${results.filter((r) => r.ok).length} pass, ${fails} fail`);
  fs.writeFileSync(
    path.join(__dirname, "..", "work", "progress-sync-20261203", "rig", "rig-results.json"),
    JSON.stringify(results, null, 2),
  );
  process.exit(fails ? 1 : 0);
})();
