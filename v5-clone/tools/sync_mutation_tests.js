// Mutation fail-proofs for progress-sync v8.
// Usage: node tools/sync_mutation_tests.js <merge|rls> <relay>
// merge: relay serves a scratch build whose pull-merge drops canonical
//        rows; the A4 convergence assertion must go red.
// rls:   grants SELECT on progress to authenticated in the rig DB; the
//        A27 denial assertion must go red. Revokes afterwards.
const {
  chromium,
} = require("/home/hatch/workspace/linkedin-posts/node_modules/playwright-core");
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const MODE = process.argv[2];
const RELAY = process.argv[3] || "http://127.0.0.1:8766";
const GW = "http://127.0.0.1:54330";
const G = "http://archive.test";
const ENV = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "work", "progress-sync-20261203", "rig", "rig-env.json"), "utf8"),
);
const UID = ENV.users;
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
const sql = async (q, params) => (await rig("/_rig/sql", { sql: q, params })).rows;

async function device(name) {
  const dir = "/tmp/rig-mut/" + name;
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: "/opt/meta-chromium/chrome",
    args: ["--autoplay-policy=no-user-gesture-required", "--unsafely-treat-insecure-origin-as-secure=http://archive.test", ...launchArgs],
    viewport: { width: 1440, height: 900 },
  });
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  await ctx.route(/supabase\.co\//, async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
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
  return { ctx, page };
}
async function signIn(page, email) {
  await page.goto(G + "/?splash=1&lang=en", { waitUntil: "domcontentloaded" });
  await page.click("#signupLink", { timeout: 90000 });
  await page.click("#lgModeToggle");
  await page.fill("#lgEmail", email);
  await page.fill("#lgPass", PASS);
  await page.click("#lgSubmit");
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const ok = await page.evaluate((u) => window.__SYNC_DEBUG__ && window.__SYNC_DEBUG__.binding && window.__SYNC_DEBUG__.binding.uid === u, UID[email]).catch(() => false);
    if (ok) return;
    await sleep(500);
  }
  throw new Error("sign-in timeout");
}
async function fav(page, id, on) {
  await page.goto(G + "/?splash=0&lang=en#/lesson/" + id, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  const sel = `[data-fav="${id}"]`;
  await page.waitForSelector(sel);
  const pressed = await page.evaluate((s) => document.querySelector(s).getAttribute("aria-pressed"), sel);
  if ((pressed === "true") !== on) await page.click(sel);
  await page.waitForTimeout(800);
}
async function favOn(page, id) {
  await page.goto(G + "/?splash=0&lang=en#/lesson/" + id, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  return page.evaluate((s) => document.querySelector(s) && document.querySelector(s).getAttribute("aria-pressed") === "true", `[data-fav="${id}"]`);
}

(async () => {
  await rig("/_rig/reset", {});
  await rig("/_rig/gate", { enabled: true, allowance_bytes: 50000000 });
  if (MODE === "rls") {
    const tokB = await fetch(GW + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "b@example.com", password: PASS }),
    }).then((r) => r.json()).then((d) => d.access_token);
    await sql("grant select on public.progress to authenticated");
    const res = await fetch(GW + "/rest/v1/progress?select=kind&limit=1", {
      headers: { Authorization: "Bearer " + tokB, apikey: "rig" },
    });
    const body = await res.text();
    await sql("revoke select on public.progress from authenticated");
    const detected = res.status !== 403;
    console.log(`MUTATION rls: direct read status=${res.status} body=${body.slice(0, 120)}`);
    console.log(detected ? "MUTATION-DETECTED rls (denial check goes red as expected)" : "MUTATION-MISSED rls");
    process.exit(detected ? 0 : 1);
  }
  // merge mutation: A4 convergence must fail on the mutated build.
  // Staging: d1 favs on and the row lands server-side; d2 then
  // pulls. On a correct build d2 shows the fav; on the mutated
  // build (pull-merge drops canonical rows) d2 never converges.
  // The prior toggle-off staging could not detect this mutation:
  // under rows=[] d2 never sees the fav, so it never creates the
  // tombstone the old detection required.
  const d1 = await device("m1");
  const d2 = await device("m2");
  await signIn(d1.page, "a@example.com");
  await signIn(d2.page, "a@example.com");
  const L = await d1.page.evaluate(() => DATA.videos.slice(0, 4).map((v) => v.id));
  await fav(d1.page, L[0], true);
  let rows = [];
  for (let i = 0; i < 40; i++) {
    rows = await sql("select item_version as ver,deleted from public.progress where user_id=$1 and kind='fav' and item_id=$2", [UID["a@example.com"], L[0]]);
    if (rows[0] && rows[0].deleted === false) break;
    await sleep(3000);
  }
  let on2 = false;
  for (let i = 0; i < 20 && !on2; i++) {
    on2 = await favOn(d2.page, L[0]);
    if (!on2) await sleep(3000);
  }
  console.log(`MUTATION merge: server=${JSON.stringify(rows)} d2FavOn=${on2}`);
  const detected = !!(rows[0] && rows[0].deleted === false && on2 === false);
  console.log(detected ? "MUTATION-DETECTED merge (convergence check goes red as expected)" : "MUTATION-MISSED merge");
  await d1.ctx.close();
  await d2.ctx.close();
  process.exit(detected ? 0 : 1);
})();
