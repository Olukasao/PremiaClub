// Fluxos clicados de verdade (local, 127.0.0.1): checkout fictício na carteira e apresentação do Live.
// uso: node tests/e2e/flows.mjs <checkout|comprar|live> [campaignId]
// checkout e comprar exigem o simulador como PARTICIPANTE; live exige a visão de Super Admin.
import { chromium } from "playwright";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
const [flow = "checkout", arg] = process.argv.slice(2);
const root = new URL("../../", import.meta.url).pathname;
const sess = JSON.parse(readFileSync(root + ".data/dev-session.json", "utf8"));
const base = process.env.HOME + "/.cache/ms-playwright/";
const chrome = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const browser = await chromium.launch({ executablePath: `${base}${chrome}/chrome-linux64/chrome`, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: sess.ua, reducedMotion: flow === "live" ? "reduce" : "no-preference" });
await ctx.addCookies([{ name: "pc_sid", value: sess.cookie.split("=")[1], domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Strict" }]);
const page = await ctx.newPage();
const problems = [];
page.on("console", (m) => { if (m.type() === "error") problems.push(`[error] ${m.text().slice(0, 200)}`); });
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message.slice(0, 200)}`));
page.on("response", (r) => { if (r.status() >= 400) problems.push(`[http ${r.status()}] ${r.url()}`); });
mkdirSync(root + "tests/screenshots", { recursive: true });
const shot = async (n) => { await page.screenshot({ path: `${root}tests/screenshots/flow-${n}.png` }); console.log(`flow-${n}.png`); };
const ok = (cond, msg) => { console.log(`${cond ? "PASSOU" : "FALHOU"}: ${msg}`); if (!cond) process.exitCode = 1; };

if (flow === "checkout") {
  await page.goto("http://127.0.0.1:4600/carteira?no3d", { waitUntil: "networkidle", timeout: 90000 });
  await page.getByRole("tab", { name: "Lab de bilhetes" }).click();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: "Aprovar" }).waitFor();
  await shot("checkout-review");
  await page.getByRole("button", { name: "Aprovar" }).click();
  await page.getByText(/^Bilhetes emitidos/).waitFor({ timeout: 15000 });
  ok(true, "pagamento fictício aprovado emitiu bilhetes na tela");
  await shot("checkout-approved");
  await page.getByRole("button", { name: "Estornar" }).click();
  await page.getByText(/Estorno fictício: \d+ bilhete/).waitFor({ timeout: 15000 });
  ok(true, "estorno fictício cancelou os bilhetes");
  await page.getByRole("button", { name: "Novo pedido" }).click();
  await page.getByRole("button", { name: "Revisar pedido" }).click();
  await page.getByRole("button", { name: "Recusar" }).click();
  await page.waitForTimeout(1500);
  ok(!(await page.getByText(/^Bilhetes emitidos/).isVisible()), "pagamento recusado não emitiu bilhete");
  await shot("checkout-declined");
} else if (flow === "comprar") {
  await page.goto("http://127.0.0.1:4600/comprar", { waitUntil: "networkidle", timeout: 90000 });
  await page.getByRole("button", { name: /^10\s*números/ }).click();
  if (await page.getByRole("link", { name: /Entrar para comprar|Escolher participante/ }).isVisible()) { await shot("comprar-sem-sessao"); console.log("FALHOU: sessão de teste vencida ou fora do simulador como participante"); process.exit(1); }
  await shot("comprar-escolher");
  await page.getByRole("button", { name: "Continuar para o pagamento" }).click();
  const pagar = page.getByRole("button", { name: /^Pagar .* \(fictício\)$/ });
  await pagar.waitFor();
  await shot("comprar-pagar");
  await pagar.click();
  await page.getByText("Pagamento aprovado. Seus números:").waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  const nums = await page.locator(".shop-numbers b").allTextContents();
  ok(nums.length === 10, `10 números emitidos: ${nums.slice(0, 3).join(", ")}…`);
  await shot("comprar-pronto");
  await page.getByRole("button", { name: "Comprar mais" }).click();
  await page.getByRole("button", { name: "Continuar para o pagamento" }).click();
  await page.getByRole("button", { name: "Simular pagamento recusado" }).click();
  await page.getByText(/Nenhum número foi emitido/).waitFor({ timeout: 15000 });
  ok(true, "pagamento recusado não emite números");
  await shot("comprar-recusado");
} else {
  await page.goto(`http://127.0.0.1:4600/live/${arg}?no3d`, { waitUntil: "networkidle", timeout: 90000 });
  await page.getByRole("button", { name: "Iniciar", exact: true }).click({ timeout: 45000 }).catch(async (e) => { await shot("live-fail"); console.log(problems.join("\n")); throw e; });
  await page.locator(".live-count").waitFor({ timeout: 10000 });
  await shot("live-countdown");
  await page.locator(".live-winner").first().waitFor({ timeout: 20000 });
  await shot("live-winner");
  await page.locator(".live-board").waitFor({ timeout: 40000 });
  const board = await page.locator(".live-board li .live-n").allTextContents();
  ok(board.length > 0, `quadro final com ${board.length} número(s): ${board.join(", ")}`);
  await shot("live-done");
}
console.log(problems.length ? problems.join("\n") : "sem erros de console/rede");
await browser.close();
