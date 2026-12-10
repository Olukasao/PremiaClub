// Revisão visual local: abre páginas em 127.0.0.1, captura screenshots, coleta erros de console e requests com falha.
// uso: node tests/e2e/shoot.mjs <rota> [largura] [altura] [nome] [--full] [--wait=ms] [--no3d | --3d (força 3D mesmo sem GPU)]
import { chromium } from "playwright";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
const args = process.argv.slice(2);
const [route = "/", w = "1440", h = "900", name] = args.filter((a) => !a.startsWith("--"));
const full = args.includes("--full");
const wait = Number((args.find((a) => a.startsWith("--wait=")) ?? "--wait=2500").split("=")[1]);
const root = new URL("../../", import.meta.url).pathname;
const sess = JSON.parse(readFileSync(root + ".data/dev-session.json", "utf8"));
const base = process.env.HOME + "/.cache/ms-playwright/";
const chrome = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const browser = await chromium.launch({ executablePath: `${base}${chrome}/chrome-linux64/chrome`, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, userAgent: sess.ua, deviceScaleFactor: 1 });
await ctx.addCookies([{ name: "pc_sid", value: sess.cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Strict" }]);
const page = await ctx.newPage();
const problems = [];
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(`[${m.type()}] ${m.text().slice(0, 240)}`); });
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message.slice(0, 240)}`));
page.on("requestfailed", (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
page.on("response", (r) => { if (r.status() >= 400) problems.push(`[http ${r.status()}] ${r.url()}`); });
await page.goto("http://127.0.0.1:4600" + route + (args.includes("--no3d") || args.includes("--3d") ? (route.includes("?") ? "&" : "?") + (args.includes("--no3d") ? "no3d" : "force3d") : ""), { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(wait);
const scrollTo = args.find((a) => a.startsWith("--scroll="));
if (scrollTo) { await page.evaluate((y) => window.scrollTo(0, y), Number(scrollTo.split("=")[1])); await page.waitForTimeout(1200); }
mkdirSync(root + "tests/screenshots", { recursive: true });
const file = `${root}tests/screenshots/${name ?? route.replace(/\W+/g, "_") + "_" + w}.png`;
await page.screenshot({ path: file, fullPage: full });
console.log(file);
console.log(problems.length ? problems.join("\n") : "sem erros de console/rede");
await browser.close();
