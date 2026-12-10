// Medição local de desempenho (build de produção em 127.0.0.1). uso: node tests/e2e/perf.mjs <porta> [rota ...]
// Mede LCP, CLS, tempo bloqueado por tarefas longas (aprox. TBT) e bytes de JS. Com e sem CPU 4x mais lenta (CDP).
import { chromium } from "playwright";
import { readFileSync, readdirSync } from "node:fs";
const [port = "4601", ...rs] = process.argv.slice(2);
const routes = rs.length ? rs : ["/", "/?no3d", "/entrar", "/admin", "/parceiro"];
const root = new URL("../../", import.meta.url).pathname;
const sess = JSON.parse(readFileSync(root + ".data/dev-session.json", "utf8"));
const base = process.env.HOME + "/.cache/ms-playwright/"; const chrome = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const b = await chromium.launch({ executablePath: `${base}${chrome}/chrome-linux64/chrome`, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const cpu of [1, 4]) for (const r of routes) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, userAgent: sess.ua });
  await ctx.addCookies([{ name: "pc_sid", value: sess.cookie.split("=")[1], domain: "127.0.0.1", path: "/" }]);
  await ctx.addInitScript(() => {
    window.__m = { lcp: 0, cls: 0, tbt: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.tbt += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true });
  });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  let js = 0; p.on("response", async (res) => { if (res.url().endsWith(".js") || res.request().resourceType() === "script") { try { js += (await res.body()).length; } catch {} } });
  const t0 = Date.now(); await p.goto(`http://127.0.0.1:${port}${r}`, { waitUntil: "load", timeout: 90000 }); const load = Date.now() - t0;
  await p.waitForTimeout(5000);
  const m = await p.evaluate(() => window.__m);
  console.log(`CPU ${cpu}x  ${r.padEnd(10)} load ${String(load).padStart(5)} ms | LCP ${Math.round(m.lcp)} ms | CLS ${m.cls.toFixed(3)} | bloqueio ${Math.round(m.tbt)} ms | JS ${(js / 1024).toFixed(0)} KB (sem compressão)`);
  await ctx.close();
}
await b.close();
