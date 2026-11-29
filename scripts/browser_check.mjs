// Optional real-browser check; no frontend build or runtime dependency.
// Build capybara, then run with an installed Playwright module:
// CAPYBARA_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/browser_check.mjs /path/to/capybara
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const { chromium } = await import(process.env.CAPYBARA_PLAYWRIGHT || "playwright");
const binary = resolve(process.argv[2] || "./capybara");
const directory = mkdtempSync(join(tmpdir(), "capybara-browser-"));
const db = join(directory, "workspace.db");
const env = { ...process.env, XDG_CONFIG_HOME: directory };
const cli = (...args) => execFileSync(binary, ["-db", db, ...args], { encoding: "utf8", env }).trim();
const run = cli("sample");
const token = cli("hub", "token", "create", "-role", "editor").split(/\s+/)[1];
const dataset = cli("dataset", "create", "browser regressions");
const item = cli("dataset", "add", dataset, run);
const prompt = join(directory, "system.txt");
writeFileSync(prompt, "Answer with <script>window.__CAPYBARA_UNSAFE=true</script>");
cli("prompt", "register", "-name", "browser-system", prompt);

const server = spawn(binary, ["-db", db, "hub", "serve", "-addr", "127.0.0.1:0", "-capture-content"],
  { env, stdio: ["ignore", "pipe", "pipe"] });
let serverError = "";
server.stderr.on("data", (chunk) => { serverError = (serverError + chunk).slice(-65536); });
const exited = new Promise((resolveExit) => server.once("exit", resolveExit));
let browser;
try {
  const base = await new Promise((ready, reject) => {
    const timeout = setTimeout(() => reject(new Error("hub startup timed out: " + serverError)), 10000);
    let announced = "";
    server.stdout.on("data", (chunk) => {
      announced += chunk;
      const address = announced.split("\n").slice(0, -1).find((line) => line.startsWith("http://"));
      if (address) { clearTimeout(timeout); ready(address); }
    });
    server.once("error", (err) => { clearTimeout(timeout); reject(err); });
    server.once("exit", () => { clearTimeout(timeout); reject(new Error("hub exited: " + serverError)); });
  });
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 },
    httpCredentials: { username: "browser-check", password: token } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.goto(base + "/");
  await page.getByRole("heading", { name: "Recorded runs", exact: true }).waitFor();
  await page.getByRole("columnheader", { name: "Status", exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "runs-desktop.png"), fullPage: true });
  await page.locator("tbody a").first().click();
  await page.locator("pre").filter({ hasText: "price service unavailable" }).waitFor();
  assert.match(page.url(), /span=capybara-sample-tool/);
  await page.screenshot({ path: join(directory, "trace-desktop.png"), fullPage: true });
  await page.goto(base + "/?view=overview");
  await page.getByText("Runs in range", { exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "overview-desktop.png"), fullPage: true });

  await page.goto(base + "/?view=datasets");
  await page.getByRole("heading", { name: "browser regressions", exact: true }).waitFor();
  await page.getByText("Case " + item.slice(0, 12), { exact: true }).click();
  const answer = page.getByRole("textbox", { name: "Expected output for case " + item.slice(0, 12) });
  await answer.fill("draft survives a live update");
  // The real hub emits updates every ten seconds; the form must survive one.
  await page.waitForTimeout(11000);
  assert.equal(await answer.inputValue(), "draft survives a live update");
  assert.match(await page.getByRole("status").innerText(), /Save your edits/);
  await answer.fill("corrected browser answer\n");
  await page.getByRole("button", { name: "Save expected output", exact: true }).click();
  await page.getByText("Expected output saved. Starting an experiment freezes these cases.", { exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "datasets-desktop.png"), fullPage: true });
  const response = await fetch(base + "/api/v1/datasets/" + dataset + "/items",
    { headers: { Authorization: "Bearer " + token } });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(JSON.parse(saved[0].expected_json), "corrected browser answer\n");
  await page.locator("summary").filter({ hasText: /^New experiment$/ }).click();
  await page.getByRole("textbox", { name: "Experiment name", exact: true }).fill("browser baseline");
  await page.getByRole("button", { name: "Create experiment", exact: true }).click();
  await page.getByText("Cases are frozen because this dataset has experiments. Clone it to revise expected outputs.", { exact: true }).waitFor();
  assert.equal(await page.locator("textarea").count(), 0);
  await page.locator("summary").filter({ hasText: /^Clone dataset$/ }).click();
  await page.getByRole("textbox", { name: "Clone name", exact: true }).fill("browser revised");
  await page.getByRole("button", { name: "Clone dataset", exact: true }).click();
  await page.getByRole("heading", { name: "browser revised", exact: true }).waitFor();

  await page.getByRole("link", { name: "Prompts", exact: true }).click();
  await page.getByRole("link", { name: "browser-system v1", exact: true }).click();
  await page.locator("pre").filter({ hasText: "window.__CAPYBARA_UNSAFE" }).waitFor();
  assert.equal(await page.evaluate(() => window.__CAPYBARA_UNSAFE), undefined);
  await page.screenshot({ path: join(directory, "prompts-desktop.png"), fullPage: true });

  await page.getByRole("link", { name: "Usage", exact: true }).click();
  await page.getByRole("cell", { name: "Unattributed", exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "usage-desktop.png"), fullPage: true });
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByText("Read and write", { exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "settings-desktop.png"), fullPage: true });

  const trace = base + "/?view=trace&run=" + encodeURIComponent(run) + "&span=capybara-sample-tool";
  await page.goto(trace);
  await page.locator("pre").filter({ hasText: "price service unavailable" }).waitFor();
  await page.getByText("Linked logs (0)", { exact: true }).click();
  await page.getByText("No linked logs recorded.", { exact: true }).waitFor();
  await page.getByText("Cost sources", { exact: true }).click();
  const costResponse = await context.request.get(base + "/api/v1/runs/" + encodeURIComponent(run) + "/costs");
  assert.equal(costResponse.status(), 200);
  const costs = await costResponse.json();
  if (costs.length) await page.getByText("Price version: " + costs[0].price_version + " · Usage: " + costs[0].usage_source, { exact: true }).waitFor();
  else await page.getByText("No cost provenance recorded. Existing amounts remain unattributed.", { exact: true }).waitFor();

  await page.selectOption("#language", "vi");
  await page.getByRole("heading", { name: "Chi tiết bước", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Chi tiết bước", exact: true }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "vi");
  assert.equal(await page.evaluate(() => localStorage.getItem("capybara.language")), "vi");
  await page.locator("pre").filter({ hasText: "price service unavailable" }).waitFor();
  await page.screenshot({ path: join(directory, "trace-desktop-vi.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const views = [["overview-mobile", base + "/?view=overview", "Runs in range", "Lượt chạy trong khoảng"],
    ["trace-mobile", trace, "lookup_price", "lookup_price"], ["runs-mobile", base + "/", "Recorded runs", "Lượt chạy đã ghi nhận"],
    ["datasets-mobile", base + "/?view=datasets&dataset=" + encodeURIComponent(dataset), "browser regressions", "browser regressions"],
    ["prompts-mobile", base + "/?view=prompts", "Prompt content", "Nội dung prompt"],
    ["usage-mobile", base + "/?view=usage", "Tokens and cost", "Token và chi phí"],
    ["settings-mobile", base + "/?view=settings", "Record traces", "Ghi trace"]];
  for (const language of ["en", "vi"]) {
    await page.selectOption("#language", language);
    for (const [name, href, english, vietnamese] of views) {
      const loaded = language === "vi" ? vietnamese : english;
      await page.goto(href);
      if (name === "trace-mobile") await page.getByRole("button", { name: new RegExp(loaded + "$") }).waitFor();
      else if (name === "datasets-mobile") await page.getByRole("heading", { name: loaded, exact: true }).waitFor();
      else await page.getByText(loaded, { exact: true }).waitFor();
      const size = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
      assert.ok(size.content <= size.viewport + 1, name + " overflows horizontally: " + JSON.stringify(size));
      const navigation = await page.locator("nav a").evaluateAll((links) => links.map((link) => {
        const box = link.getBoundingClientRect();
        return { name: link.textContent.trim(), left: box.left, right: box.right };
      }));
      for (const link of navigation) {
        assert.ok(link.left >= 0 && link.right <= size.viewport + 1,
          name + " hides navigation link: " + JSON.stringify(link));
      }
      await page.screenshot({ path: join(directory, name + "-" + language + ".png"), fullPage: true });
    }
  }
  assert.deepEqual(errors, [], "browser runtime errors");
  console.log(JSON.stringify({ passed: true, checks: ["runs", "automatic failed step selection", "overview", "live draft preservation", "expected output persistence",
    "dataset freeze and clone", "prompt escaping", "usage provenance", "settings", "trace evidence", "language persistence", "all views on mobile in English and Vietnamese"], artifacts: directory }));
} catch (err) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) await page.screenshot({ path: join(directory, "failure.png"), fullPage: true }).catch(() => {});
  console.error("Browser artifacts: " + directory);
  throw err;
} finally {
  if (browser) await browser.close();
  server.kill("SIGTERM");
  const stopped = await Promise.race([exited.then(() => true), new Promise((r) => { const t = setTimeout(() => r(false), 3000); t.unref(); })]);
  if (!stopped) { server.kill("SIGKILL"); await exited; }
}
