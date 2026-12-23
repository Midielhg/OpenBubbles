// End-to-end tests of the Passwords browser extension: loads the real extension into a throwaway
// headless browser and works sign-in pages with a real mouse and keyboard.
//
//   npm install && node run.js [chrome|msedge] [only tests containing this text] [extension folder]
//
// The copy under test has no fixed extension ID, so it can't reach OpenBubbles, and its native host
// is a stand-in with made-up logins that answers after 300 ms.
const { chromium } = require("playwright-core");
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const pages = require("./pages");
const channel = process.argv[2] || "chrome", only = process.argv[3] || "";
const source = path.resolve(process.argv[4] || path.join(__dirname, "../../browser_extension"));
const BROWSERS = {
  chrome: ["C:/Program Files/Google/Chrome/Application/chrome.exe"],
  msedge: ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"],
};
const FAKE_HOST = `
const codesFrom = {};
chrome.runtime.connectNative = () => {
  const on = [], logins = ["alice", "bob", "carol"].map((n, i) => ({ id: String(i + 1), username: n, site: "localhost" }));
  return { onMessage: { addListener: (f) => on.push(f) }, onDisconnect: { addListener() {} }, postMessage(m) {
    const url = new URL(m.url || "http://x/");
    let r = {};
    if (m.type === "lookup") r = { accounts: url.hostname.startsWith("none") ? [] : logins };
    if (m.type === "fill") { const a = logins.find((a) => a.id === m.credentialId); r = { username: a.username, password: "pw-" + a.username }; }
    if (m.type === "codes") { const t = codesFrom[m.url] || (codesFrom[m.url] = Date.now()); r = { texted: Date.now() - t > 4000 ? [{ id: "__code__1", code: "123456", from: "Bank" }] : [], authenticator: [] }; }
    if (m.type === "checkSave") r = { state: m.username === "newbie" ? "new" : "same", username: m.username, site: "localhost" };
    if (m.type === "save") chrome.storage.session.set({ testSaved: m.username + "/" + m.password });
    if (m.type === "passkeys") r = { passkeys: [{ id: "k", username: "alice", site: "localhost" }], forSite: 1, total: 1 };
    if (m.type === "status") r = { count: 3, version: "0", extensionVersion: "0" };
    setTimeout(() => on.forEach((f) => f({ id: m.id, result: r })), 300);
  } };
};
`;

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "obx-")), ext = path.join(dir, "ext"), profile = path.join(dir, "profile");
  fs.cpSync(source, ext, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, "manifest.json"), "utf8"));
  delete manifest.key;
  fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(ext, "background.js"), FAKE_HOST + fs.readFileSync(path.join(ext, "background.js"), "utf8"));
  const server = http.createServer((q, s) => {
    s.setHeader("content-type", "text/html");
    s.end("<!doctype html><body>" + (pages[q.url.split("?")[0]] || ""));
  }).listen(0);
  const port = server.address().port, base = "http://localhost:" + port;
  const exe = BROWSERS[channel].find(fs.existsSync);
  const proc = require("child_process").spawn(exe, ["--headless=new", "--user-data-dir=" + profile, "--remote-debugging-pipe",
    "--remote-debugging-port=0", "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check", "--disable-sync",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    "--window-size=900,700", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  process.on("exit", () => proc.kill());
  // extensions can only be loaded over the pipe; the tests then connect to the port
  const id = await new Promise((resolve, reject) => {
    let buffer = "";
    proc.stdio[4].on("data", (d) => {
      buffer += d;
      for (let i; (i = buffer.indexOf("\0")) >= 0; buffer = buffer.slice(i + 1)) {
        const m = JSON.parse(buffer.slice(0, i));
        if (m.id === 1) m.error ? reject(new Error(m.error.message)) : resolve(m.result.id);
      }
    });
    proc.stdio[3].on("error", reject);
    proc.stdio[3].write(JSON.stringify({ id: 1, method: "Extensions.loadUnpacked", params: { path: ext } }) + "\0");
    setTimeout(() => reject(new Error(channel + " didn't answer")), 60000);
  });
  const debugPort = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0].trim();
  const browser = await chromium.connectOverCDP("http://127.0.0.1:" + debugPort);
  const ctx = browser.contexts()[0];
  await new Promise((r) => setTimeout(r, 800));

  // ---------- helpers ----------
  const FULL = "alice/pw-alice";
  const hasMenu = (p) => p.evaluate(() => !!document.querySelector("openbubbles-passwords"));
  const open = async (url, from = base) => {
    const p = await ctx.newPage();
    await (await ctx.newCDPSession(p)).send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await p.setViewportSize({ width: 900, height: 600 });
    await p.goto(from + url);
    await p.waitForTimeout(900);
    return p;
  };
  const press = async (p, x, y, wait = 700) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.waitForTimeout(80);
    await p.mouse.up();
    await p.waitForTimeout(wait);
  };
  const box = (p, sel) => p.locator(sel).boundingBox();
  const click = async (p, sel, wait) => { const b = await box(p, sel); await press(p, b.x + Math.min(b.width / 2, 60), b.y + b.height / 2, wait); };
  // clicks the n-th login in the menu under a box
  const pick = async (p, sel, n = 0, wait = 1000) => { const b = await box(p, sel); await press(p, b.x + 30, b.y + b.height + 54 + n * 47, wait); };
  const values = (p) => p.evaluate(() => {
    const get = (i) => (window.R && R[i]) || document.getElementById(i) || document.getElementById("x")?.shadowRoot.getElementById(i);
    return (get("u")?.value ?? "-") + "/" + (get("p")?.value ?? "-");
  });
  const passwordValue = (p) => p.evaluate(() => document.getElementById("p").value);
  const clickAndPick = (url, first, wait) => async () => {
    const p = await open(url);
    await click(p, first);
    await shot(p, "menu" + url.replace("/", "-"));
    await pick(p, first, 0, wait);
    return values(p);
  };
  // picks alice on the user name page of a two-step sign-in
  const firstStep = async () => { const p = await open("/nav1"); await click(p, "#u"); await pick(p, "#u"); return p; };
  const quickMenu = async (p) => { const b = await box(p, "#p"); await p.mouse.click(b.x + 9, b.y + 9); await p.waitForTimeout(100); return hasMenu(p); };
  const frameBox = async (p) => p.frameLocator("#fr").locator("#p").boundingBox();
  const framePick = async (p) => { const b = await frameBox(p); await press(p, b.x + 30, b.y + b.height + 54, 1000); return p.frameLocator("#fr").locator("#p").inputValue(); };

  // ---------- tests: name -> [expected, steps] ----------
  const tests = {
    "plain: click, pick": [FULL, clickAndPick("/plain", "#p")],
    "plain: no reopen after filling": [false, async () => { const p = await open("/plain"); await click(p, "#p"); await pick(p, "#p", 0, 1800); return hasMenu(p); }],
    "click elsewhere closes": [false, async () => { const p = await open("/plain"); await click(p, "#p"); await press(p, 700, 500); return hasMenu(p); }],
    "Escape closes, click reopens": ["false,true", async () => { const p = await open("/plain"); await click(p, "#p"); await p.keyboard.press("Escape"); await p.waitForTimeout(300); const a = await hasMenu(p); await click(p, "#p"); return a + "," + await hasMenu(p); }],
    "keyboard: Down, Down, Enter": ["bob/pw-bob", async () => { const p = await open("/plain"); await click(p, "#p"); for (const k of ["ArrowDown", "ArrowDown", "Enter"]) await p.keyboard.press(k); await p.waitForTimeout(900); return values(p); }],
    "label drawn over the box": [true, async () => { const p = await open("/overlay"); await click(p, "#w"); return hasMenu(p); }],
    "menu within 100 ms of the click": [true, async () => { const p = await open("/plain"); await p.waitForTimeout(600); return quickMenu(p); }],
    "menu within 100 ms, page open 33 s": [true, async () => { const p = await open("/plain"); await click(p, "#p"); await press(p, 700, 500, 32000); return quickMenu(p); }],
    "page removes the menu: it comes back": [true, async () => { const p = await open("/plain"); await click(p, "#p"); await p.evaluate(() => document.querySelector("openbubbles-passwords").remove()); await p.waitForTimeout(500); return hasMenu(p); }],
    "page moves while the menu is open": [FULL, async () => { const p = await open("/shift"); await click(p, "#p", 1500); await pick(p, "#p"); return values(p); }],
    "component: click, pick": [FULL, clickAndPick("/shadow", "#p")],
    "component: Tab to the password": ["bob/pw-bob", async () => { const p = await open("/shadow"); await click(p, "#u"); await p.keyboard.type("bob"); await p.keyboard.press("Tab"); await p.waitForTimeout(800); await pick(p, "#p"); return values(p); }],
    "component per box": [FULL, clickAndPick("/split", "#u")],
    "component per box, closed": [FULL, clickAndPick("/closed", "#u")],
    "pop-up window (dialog)": [FULL, clickAndPick("/dialog", "#u")],
    "pop-up that closes on outside press": [FULL, clickAndPick("/outside", "#p")],
    "read-only until focused": [FULL, clickAndPick("/readonly", "#u")],
    "another box between user and password": [FULL, clickAndPick("/company", "#p")],
    "password box replaced on fill": [FULL, clickAndPick("/rerender", "#u")],
    "page clears both boxes 350 ms later": [FULL, clickAndPick("/lateclear", "#p", 2300)],
    "button that waits for key presses": [false, async () => { const p = await open("/keyup"); await click(p, "#p"); await pick(p, "#p"); return p.evaluate(() => document.getElementById("b").disabled); }],
    "two-step: password fills by itself": ["pw-alice", async () => { const p = await open("/twostep"); await click(p, "#u"); await pick(p, "#u"); await click(p, "#n", 1500); return passwordValue(p); }],
    "two-step, new page: fills by itself": ["pw-alice", async () => { const p = await firstStep(); await click(p, "#n", 2000); return passwordValue(p); }],
    "two-step: only once": ["", async () => { const p = await firstStep(); await click(p, "#n", 2000); await p.goto(base + "/nav2"); await p.waitForTimeout(1500); return passwordValue(p); }],
    "two-step: other name typed, not filled": ["", async () => { const p = await firstStep(); await p.locator("#u").fill("zed"); await click(p, "#n", 2000); return passwordValue(p); }],
    "two-step: other site, not filled": ["", async () => { const p = await firstStep(); await p.goto(`http://other.test.localhost:${port}/nav2`); await p.waitForTimeout(1500); return passwordValue(p); }],
    "two-step: sign-up page, not filled": ["", async () => { const p = await firstStep(); await p.goto(base + "/navsignup"); await p.waitForTimeout(1500); return passwordValue(p); }],
    "nothing picked: password stays empty": ["", async () => { const p = await open("/nav2"); await p.waitForTimeout(1000); return passwordValue(p); }],
    "invisible password box, not filled": ["alice/", clickAndPick("/hiddenstep", "#u", 2000)],
    "change password: new box left alone": ["pw-alice/", async () => { const p = await open("/change"); await click(p, "#p"); await pick(p, "#p", 0, 1800); return p.evaluate(() => document.getElementById("p").value + "/" + document.getElementById("p2").value); }],
    "frame: click, pick": ["pw-alice", async () => { const p = await open("/frame"); const b = await frameBox(p); await press(p, b.x + 40, b.y + 8); return framePick(p); }],
    "frame: menu follows a scroll": ["pw-alice", async () => { const p = await open("/frame"); const b = await frameBox(p); await press(p, b.x + 40, b.y + 8); await p.mouse.move(700, 400); await p.mouse.wheel(0, 15); await p.waitForTimeout(500); return framePick(p); }],
    "typing narrows the list": ["carol/pw-carol", async () => { const p = await open("/plain"); await click(p, "#u"); await p.keyboard.type("ca"); await p.waitForTimeout(300); await pick(p, "#u"); return values(p); }],
    "typing an unknown name closes": [false, async () => { const p = await open("/plain"); await click(p, "#u"); await p.keyboard.type("zz"); await p.waitForTimeout(400); return hasMenu(p); }],
    "typing a password closes": [false, async () => { const p = await open("/plain"); await click(p, "#p"); await p.keyboard.type("a"); await p.waitForTimeout(400); return hasMenu(p); }],
    "texted code arriving later": ["123456", async () => { const p = await open("/code"); await click(p, "#c", 8000); await pick(p, "#c"); return p.locator("#c").inputValue(); }],
    "box labelled Member number": [true, async () => { const p = await open("/member"); await click(p, "#u"); return hasMenu(p); }],
    "search box: no menu": [false, async () => { const p = await open("/search"); await click(p, "#u"); return hasMenu(p); }],
    "site without logins: no menu": [false, async () => { const p = await open("/plain", `http://none.localhost:${port}`); await click(p, "#p"); return hasMenu(p); }],
    "page can't hide the menu": ["1", async () => { const p = await open("/invisible"); await click(p, "#p"); return p.evaluate(() => getComputedStyle(document.querySelector("openbubbles-passwords")).opacity); }],
    "faded-out page: click doesn't fill": ["/", async () => { const p = await open("/faded"); await click(p, "#p", 1500); await pick(p, "#p"); return values(p); }],
    "page's own fake keys don't fill": ["/", async () => { const p = await open("/ghostkeys"); await click(p, "#p", 2200); return values(p); }],
    "after a fill, a click lists everyone": ["bob/pw-bob", async () => { const p = await open("/plain"); await click(p, "#u"); await p.keyboard.type("al"); await p.waitForTimeout(300); await pick(p, "#u", 0, 1800); await click(p, "#u"); await pick(p, "#u", 1); return values(p); }],
    "Escape keeps the page's pop-up open": ["false,true", async () => { const p = await open("/dialog"); await click(p, "#u"); await p.keyboard.press("Escape"); await p.waitForTimeout(300); return await hasMenu(p) + "," + await p.evaluate(() => document.getElementById("d").open); }],
    "save banner: Save works": ["true,false,newbie/secret", () => saveFrom("/savelogin")],
    "save banner over a pop-up": ["true,false,newbie/secret", () => saveFrom("/savedialog")],
    "passkey card: shows, Cancel works": ["true,NotAllowedError", async () => { const p = await open("/passkey"); await p.evaluate(() => ask()); await p.waitForTimeout(900); const shown = await p.evaluate(() => !!document.querySelector("openbubbles-passkey")); await shot(p, "passkey"); await press(p, 835, 146); return shown + "," + await p.evaluate(() => window.outcome); }],
    "toolbar popup fills": [FULL, async () => { const p = await open("/plain?popup"); return popupFill(p, "/plain?popup"); }],
    "toolbar popup fills in a frame": ["-/-pw-alice", async () => { const p = await open("/frame?popup"); return await popupFill(p, "/frame?popup") + await p.frameLocator("#fr").locator("#p").inputValue(); }],
    "toolbar popup: page without a login": ["There's no login box on this page right now.", async () => { await open("/nologin?popup"); const q = await popup("/nologin?popup"); await q.locator(".login").first().click(); await q.waitForTimeout(400); return q.locator("#hint").innerText(); }],
  };
  let saving = Promise.resolve(); // one at a time: they read back the same record
  function saveFrom(url) {
    return (saving = saving.catch(() => {}).then(async () => {
      const p = await open(url);
      await p.locator("#u").fill("newbie");
      await p.locator("#p").fill("secret");
      await p.evaluate(() => document.getElementById("go").click());
      await p.waitForFunction(() => document.querySelector("openbubbles-save"), null, { timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(400);
      const banner = () => p.evaluate(() => !!document.querySelector("openbubbles-save"));
      const shown = await banner();
      await shot(p, "save");
      await press(p, 835, 142);
      const q = await popup(url);
      const saved = await q.evaluate(async () => { const v = (await chrome.storage.session.get("testSaved")).testSaved; await chrome.storage.session.remove("testSaved"); return v; });
      return [shown, await banner(), saved].join();
    }));
  }
  const shot = async (p, name) => { if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `${channel}-${name}.png`) }); };
  // the real popup page, told that the page under test is the active tab
  async function popup(url) {
    const q = await ctx.newPage();
    await q.addInitScript((u) => { const query = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async () => (await query({})).filter((t) => t.url === u); window.close = () => {}; }, base + url);
    await q.goto(`chrome-extension://${id}/popup.html`);
    await q.waitForTimeout(1200);
    return q;
  }
  async function popupFill(p, url) {
    const q = await popup(url);
    await shot(q, "popup");
    await q.locator(".login").first().click({ timeout: 15000 });
    await p.waitForTimeout(1200);
    return values(p);
  }

  const names = Object.keys(tests).filter((n) => n.includes(only)), results = {};
  const run = async (name) => {
    const [want, steps] = tests[name];
    try { const got = await steps(); results[name] = [got === want, got, want]; } catch (e) { results[name] = [false, "error: " + e.message.split("\n")[0], want]; }
  };
  const queue = names.filter((n) => !n.includes("33 s"));
  await Promise.all([...names.filter((n) => n.includes("33 s")).map(run),
    ...Array.from({ length: 8 }, async () => { while (queue.length) await run(queue.shift()); })]);
  for (const n of names) console.log(results[n][0] ? "ok  " : "FAIL", n.padEnd(42), results[n][0] ? "" : `got ${JSON.stringify(results[n][1])}, want ${JSON.stringify(results[n][2])}`);
  const passed = names.filter((n) => results[n][0]).length;
  console.log(`${channel}: ${passed}/${names.length} passed`);
  await browser.close().catch(() => {});
  proc.kill();
  server.close();
  server.closeAllConnections();
  await new Promise((r) => setTimeout(r, 500));
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) {}
  process.exit(passed === names.length ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
