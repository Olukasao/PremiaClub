// Revisão responsiva local: cada rota × cada largura. Mede vazamento horizontal, erros de console/rede e salva screenshots.
// uso: node tests/e2e/responsive.mjs [rota ...]   (sem rotas = lista padrão; ANON=1 roda sem login). Saída em tests/screenshots/resp/
import { chromium } from "playwright";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
const root = new URL("../../", import.meta.url).pathname;
const sess = JSON.parse(readFileSync(root + ".data/dev-session.json", "utf8"));
const base = process.env.HOME + "/.cache/ms-playwright/";
const chrome = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const WIDTHS = [360, 390, 768, 1024, 1440, 1920, 2560];
const routes = process.argv.slice(2).length ? process.argv.slice(2) : ["/?no3d", "/entrar", "/admin", "/admin/campanhas", "/admin/campanhas/nova", "/admin/lab", "/admin/participantes", "/admin/auditoria", "/parceiro", "/central-preview", "/documentos/privacidade"];
const out = root + "tests/screenshots/resp/";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: `${base}${chrome}/chrome-linux64/chrome` });
let failures = 0;
for (const route of routes) {
  for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w < 800 ? 844 : 1000 }, userAgent: sess.ua });
    if (!process.env.ANON) await ctx.addCookies([{ name: "pc_sid", value: sess.cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Strict" }]);
    const page = await ctx.newPage();
    const errs = [];
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 140)); });
    page.on("pageerror", (e) => errs.push("pageerror " + e.message.slice(0, 140)));
    page.on("response", (r) => { if (r.status() >= 400) errs.push(`http ${r.status()} ${new URL(r.url()).pathname}`); });
    await page.goto("http://127.0.0.1:4600" + route, { waitUntil: "networkidle", timeout: 120000 });
    await page.waitForTimeout(1200);
    // Vazamento: algum elemento passa da borda direita da janela?
    const over = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth; const bad = [];
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect(); if (r.width === 0 || r.right <= vw + 1) continue;
        let p = el.parentElement, clipped = false;
        while (p) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) { clipped = true; break; } p = p.parentElement; }
        if (!clipped) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} → ${Math.round(r.right - vw)}px`);
      }
      return { scroll: document.documentElement.scrollWidth > vw, bad: bad.slice(0, 4) };
    });
    const name = `${route.replace(/\W+/g, "_").replace(/^_|_$/g, "") || "home"}_${w}.png`;
    await page.screenshot({ path: out + name, fullPage: w <= 1024 });
    const okRow = !over.scroll && !over.bad.length && !errs.length;
    if (!okRow) failures++;
    console.log(`${okRow ? "ok   " : "FALHA"} ${route} @${w}${over.scroll ? " ROLAGEM-HORIZONTAL" : ""}${over.bad.length ? " vaza: " + over.bad.join("; ") : ""}${errs.length ? " erros: " + errs.join(" | ") : ""}`);
    await ctx.close();
  }
}
console.log(`\n${failures} combinação(ões) com problema.`);
await browser.close();
