// Screenshots for progress-sync v8 states (AR+EN, desktop + 390px).
// Usage: node tools/sync_shots.js http://127.0.0.1:8765
const {
  chromium,
} = require("/home/hatch/workspace/linkedin-posts/node_modules/playwright-core");
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const RELAY = process.argv[2] || "http://127.0.0.1:8765";
const GW = "http://127.0.0.1:54330";
const G = "http://archive.test";
const OUT = "/home/hatch/workspace/goals/sheikh-moustafa-kamel-youtube-archive/hidden_files/progress-sync-20261204";
const ENV = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "work", "progress-sync-20261203", "rig", "rig-env.json"), "utf8"),
);
const PASS = "rig-pass-123";
const POL = "/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt";
const launchArgs = fs.existsSync(POL)
  ? [`--hatch-webgl-allowed-domains-file=${POL}`, `--hatch-webgl-allowed-domains-sha256=${crypto.createHash("sha256").update(fs.readFileSync(POL)).digest("hex")}`]
  : [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rig(pathname, body) {
  const res = await fetch(GW + pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  return res.json();
}
async function apiToken(email) {
  return fetch(GW + "/auth/v1/token?grant_type=password", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASS }),
  }).then((r) => r.json()).then((d) => d.access_token);
}
async function apiRpc(token, fn, body) {
  return fetch(GW + "/rest/v1/rpc/" + fn, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", apikey: "rig" },
    body: JSON.stringify(body || {}),
  }).then((r) => r.json());
}

async function device(name, viewport) {
  const dir = "/tmp/rig-shots/" + name;
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: "/opt/meta-chromium/chrome",
    args: ["--autoplay-policy=no-user-gesture-required", "--unsafely-treat-insecure-origin-as-secure=http://archive.test", ...launchArgs],
    viewport,
  });
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  const ctl = { offline: false };
  await ctx.route(/supabase\.co\//, async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (ctl.offline) return route.abort("internetdisconnected");
    const res = await fetch(GW + u.pathname + u.search, {
      method: r.method(),
      headers: { "Content-Type": r.headers()["content-type"] || "application/json", Authorization: r.headers().authorization || "", apikey: r.headers().apikey || "rig" },
      body: r.method() === "GET" ? undefined : r.postData() || undefined,
    });
    return route.fulfill({ status: res.status, headers: { ...CORS, "content-type": "application/json" }, body: await res.text() });
  });
  await ctx.route("http://archive.test/**", async (route) => {
    const r = route.request(), u = new URL(r.url());
    const res = await fetch(RELAY + u.pathname + u.search, { method: r.method() });
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(90000);
  return { ctx, page, ctl };
}
async function signIn(page, email, lang) {
  await page.goto(G + "/?splash=1&lang=" + lang, { waitUntil: "domcontentloaded" });
  await page.click("#signupLink", { timeout: 90000 });
  await page.click("#lgModeToggle");
  await page.fill("#lgEmail", email);
  await page.fill("#lgPass", PASS);
  await page.click("#lgSubmit");
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const ok = await page.evaluate((u) => window.__SYNC_DEBUG__ && window.__SYNC_DEBUG__.binding && window.__SYNC_DEBUG__.binding.uid === u, ENV.users[email]).catch(() => false);
    if (ok) return;
    await sleep(500);
  }
  throw new Error("sign-in timeout");
}
async function shot(page, lang, hash, file) {
  await page.goto(G + "/?splash=0&lang=" + lang + hash, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(OUT, file), fullPage: false });
  console.log("shot", file);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await rig("/_rig/reset", {});
  await rig("/_rig/gate", { enabled: true, allowance_bytes: 50000000 });
  for (const [tag, vp] of [["desktop", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]]) {
    for (const lang of ["en", "ar"]) {
      const d = await device(`s-${tag}-${lang}`, vp);
      await signIn(d.page, "a@example.com", lang);
      const L = await d.page.evaluate(() => DATA.videos.slice(0, 3).map((v) => v.id));
      await d.page.goto(G + "/?splash=0&lang=" + lang + "#/lesson/" + L[0], { waitUntil: "domcontentloaded" });
      await d.page.waitForTimeout(1200);
      await d.page.click(`[data-fav="${L[0]}"]`);
      await sleep(3000);
      await shot(d.page, lang, "#/account", `synced-${lang}-${tag}.png`);
      d.ctl.offline = true;
      await d.page.goto(G + "/?splash=0&lang=" + lang + "#/lesson/" + L[1], { waitUntil: "domcontentloaded" });
      await d.page.waitForTimeout(1200);
      await d.page.click(`[data-fav="${L[1]}"]`);
      await sleep(2500);
      await shot(d.page, lang, "#/account", `offline-${lang}-${tag}.png`);
      d.ctl.offline = false;
      await d.ctx.close();
    }
  }
  // Disabled (paused) status.
  await rig("/_rig/reset", {});
  await rig("/_rig/gate", { enabled: false, allowance_bytes: 0 });
  for (const lang of ["en", "ar"]) {
    const d = await device("dis-" + lang, { width: 1440, height: 900 });
    await signIn(d.page, "a@example.com", lang);
    await sleep(2500);
    await shot(d.page, lang, "#/account", `paused-${lang}-desktop.png`);
    await d.ctx.close();
  }
  // Guest import prompt.
  await rig("/_rig/reset", {});
  await rig("/_rig/gate", { enabled: true, allowance_bytes: 50000000 });
  for (const lang of ["en", "ar"]) {
    const d = await device("imp-" + lang, { width: 1440, height: 900 });
    await d.page.goto(G + "/?splash=0&lang=" + lang + "#/home", { waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(1200);
    const L = await d.page.evaluate(() => DATA.videos.slice(0, 3).map((v) => v.id));
    await d.page.goto(G + "/?splash=0&lang=" + lang + "#/lesson/" + L[0], { waitUntil: "domcontentloaded" });
    await d.page.waitForTimeout(1200);
    await d.page.click(`[data-fav="${L[0]}"]`);
    await signIn(d.page, "b@example.com", lang);
    await shot(d.page, lang, "#/account", `import-${lang}-desktop.png`);
    await d.ctx.close();
  }
  // Quarantine notice.
  await rig("/_rig/reset", {});
  await rig("/_rig/gate", { enabled: true, allowance_bytes: 50000000 });
  const tok = await apiToken("a@example.com");
  await apiRpc(tok, "progress_apply", { p_rows: [
    { kind: "done", item_id: "shot-lesson", value: { v: 3, on: true, epoch: 1 }, deleted: false, ver: 1, mutation_id: "shot-g1", origin: "dev-x", group_id: "shot-group", group_role: "primary" },
    { kind: "prog", item_id: "shot-lesson", value: { v: 3, sec: 90, epoch: 1 }, deleted: false, ver: 7, mutation_id: "shot-g2", origin: "dev-x", group_id: "shot-group", group_role: "member" },
  ] });
  for (const lang of ["en", "ar"]) {
    const d = await device("q-" + lang, { width: 1440, height: 900 });
    await signIn(d.page, "a@example.com", lang);
    await sleep(3000);
    await shot(d.page, lang, "#/account", `quarantine-${lang}-desktop.png`);
    await d.ctx.close();
  }
  console.log("SHOTS DONE");
})();
