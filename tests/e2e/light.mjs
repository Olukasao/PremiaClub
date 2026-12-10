// Tema claro do painel: captura páginas do admin com pc-theme=light. uso: node tests/e2e/light.mjs [rota ...]
import { chromium } from "playwright";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
const root = new URL("../../", import.meta.url).pathname;
const sess = JSON.parse(readFileSync(root + ".data/dev-session.json", "utf8"));
const base = process.env.HOME + "/.cache/ms-playwright/"; const chrome = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const b = await chromium.launch({ executablePath: `${base}${chrome}/chrome-linux64/chrome` });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, userAgent: sess.ua });
await ctx.addCookies([{ name: "pc_sid", value: sess.cookie.split("=")[1], domain: "127.0.0.1", path: "/" }]);
await ctx.addInitScript(() => localStorage.setItem("pc-theme", "light"));
mkdirSync(root + "tests/screenshots/light", { recursive: true });
for (const r of process.argv.slice(2).length ? process.argv.slice(2) : ["/admin", "/admin/campanhas/nova", "/admin/lab"]) {
  const p = await ctx.newPage(); await p.goto("http://127.0.0.1:4600" + r, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  const f = `${root}tests/screenshots/light/${r.replace(/\W+/g, "_")}.png`; await p.screenshot({ path: f }); console.log(f); await p.close();
}
await b.close();
