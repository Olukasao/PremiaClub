// Verificação estática das travas do sandbox. Uso: npm run guard  (sai com código 1 se algo estiver errado).
// Não substitui as travas do código (assertSandbox, CHECKs do banco): é uma segunda conferência, rápida, antes de commitar.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const problems = [];
const ok = [];

// 1. Flags: tudo que liga algo "real" ou "público" tem de estar false.
const MUST_BE_FALSE = ["PUBLIC_ACCESS_ENABLED", "CUSTOMER_REGISTRATION_ENABLED", "PARTNER_REGISTRATION_ENABLED", "REAL_PAYMENTS_ENABLED", "REAL_TICKETS_ENABLED", "REAL_DRAWS_ENABLED", "SGP_REAL_SYNC_ENABLED", "SGP_WRITE_ENABLED", "EMAIL_ENABLED", "WHATSAPP_ENABLED", "PUSH_NOTIFICATIONS_ENABLED", "PUBLIC_DEPLOYMENT_ENABLED"];
for (const f of [".env.example", ".env.local"].filter((f) => existsSync(join(root, f)))) {
  const env = Object.fromEntries(readFileSync(join(root, f), "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split("=")[0], l.slice(l.indexOf("=") + 1).trim()]));
  for (const k of MUST_BE_FALSE) if (env[k] !== "false") problems.push(`${f}: ${k} deveria ser false (está "${env[k] ?? "ausente"}")`);
  if (env.APP_ENV && !["sandbox", "test"].includes(env.APP_ENV)) problems.push(`${f}: APP_ENV="${env.APP_ENV}" (só sandbox/test)`);
  if (env.API_HOST && env.API_HOST !== "127.0.0.1") problems.push(`${f}: API_HOST="${env.API_HOST}" (só 127.0.0.1)`);
  ok.push(`${f}: flags conferidas`);
}
if (existsSync(join(root, ".env.local")) && (statSync(join(root, ".env.local")).mode & 0o077)) problems.push(".env.local legível por outros usuários (use chmod 600)");
if (existsSync(join(root, ".data")) && (statSync(join(root, ".data")).mode & 0o077)) problems.push(".data acessível por outros usuários (use chmod 700)");

// 2. Código: nada de túnel, deploy, provedores reais ou cliente HTTP na API.
const FORBIDDEN = [
  [/\bngrok\b|cloudflared|trycloudflare|localtunnel/i, "túnel público"],
  [/vercel\.(app|com)|netlify\.(app|com)|hostinger/i, "hospedagem pública"],
  [/nodemailer|@sendgrid|twilio|whatsapp-web|firebase-admin|web-push/i, "provedor real de mensagens"],
  [/\b(stripe|mercadopago|pagseguro|asaas|efipay|gerencianet)\b/i, "provedor real de pagamento"],
  [/(listen|host)\s*[:(]\s*["']0\.0\.0\.0["']/, "escuta em todas as interfaces"],
];
const API_ONLY = [[/\bfetch\(|from\s+["']node:(http|https|net|dgram|child_process)["']|require\(["'](http|https|net)["']\)|\baxios\b|\bundici\b/, "rede de saída na API"]];
const SKIP = new Set(["node_modules", ".next", ".next-prod", ".data", ".git", "screenshots"]);
const SELF = "scripts/sandbox-guard.mjs";
function walk(dir) {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n); const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs|js|json|sh|sql)$/.test(n) && !n.endsWith("package-lock.json")) {
      const rel = relative(root, p); if (rel === SELF) continue;
      const txt = readFileSync(p, "utf8");
      for (const [re, why] of FORBIDDEN) if (re.test(txt)) problems.push(`${rel}: ${why} (${re})`);
      if (rel.startsWith("apps/api/src/")) for (const [re, why] of API_ONLY) {
        if (!re.test(txt)) continue;
        // Aceito só se toda URL do arquivo for de loopback (ex.: cli/dev-login.ts chama a API local).
        const urls = txt.match(/https?:\/\/[^\s"'`)]+/g) ?? [];
        const onlyLoopback = /\bfetch\(/.test(txt) && !/node:(http|https|net|dgram|child_process)|axios|undici/.test(txt) && urls.length > 0 && urls.every((u) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(u));
        if (!onlyLoopback) problems.push(`${rel}: ${why}`);
      }
    }
  }
}
walk(root);
ok.push("código varrido (túneis, hospedagem, provedores reais, rede de saída na API)");

// 3. Git: sem remote configurado (push exige autorização explícita do dono).
try {
  const cfg = readFileSync(join(root, ".git/config"), "utf8");
  if (/\[remote /.test(cfg)) problems.push(".git/config tem remote configurado: confirme a autorização antes de qualquer push");
  else ok.push("git sem remote");
} catch { /* sem .git */ }

// 4. pm2: fora de 127.0.0.1 só o processo da rede do escritório, e só em modo "site público" (PC_LAN_MODE=1).
//    Exceção autorizada pelo dono em 10/12 para a rede interna; IP precisa ser privado (nunca 0.0.0.0 nem IP público).
if (existsSync(join(root, "ecosystem.config.cjs"))) {
  const { createRequire } = await import("node:module");
  const eco = createRequire(import.meta.url)(join(root, "ecosystem.config.cjs"));
  const PRIVATE_IP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  for (const a of eco.apps ?? []) {
    const args = a.args ?? []; const i = args.indexOf("-H"); const h = i >= 0 ? args[i + 1] : null;
    if (h == null || h === "127.0.0.1") continue;
    if (a.name === "premiaclub-db" || /api|worker/.test(a.name)) problems.push(`pm2 ${a.name}: escuta em ${h} (API/worker/banco só em 127.0.0.1/socket)`);
    else if (!PRIVATE_IP.test(h)) problems.push(`pm2 ${a.name}: ${h} não é IP de rede interna`);
    else if (a.env?.PC_LAN_MODE !== "1") problems.push(`pm2 ${a.name}: escuta em ${h} sem PC_LAN_MODE=1 (exporia login e painel)`);
  }
  ok.push("pm2: só o site público na rede do escritório; API, worker e banco fechados");
}

for (const o of ok) console.log("ok   " + o);
for (const p of problems) console.log("FALHA " + p);
console.log(problems.length ? `\n${problems.length} problema(s).` : "\nTravas do sandbox conferidas.");
process.exit(problems.length ? 1 : 0);
