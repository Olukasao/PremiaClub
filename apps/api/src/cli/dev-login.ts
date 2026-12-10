import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { totpAt } from "../lib/crypto.js";

/** Login local de desenvolvimento (testes/Playwright). Lê .data/admin-initial.txt. Só fala com 127.0.0.1. */
const root = new URL("../../../../.data/", import.meta.url);
const txt = readFileSync(new URL("admin-initial.txt", root), "utf8");
const email = /E-mail: (.+)/.exec(txt)![1]!.trim();
const password = /Senha inicial: (.+)/.exec(txt)![1]!.trim();
let totp = /TOTP: ([A-Z2-7]+)/.exec(txt)?.[1];
const API = "http://127.0.0.1:4610";
const UA = process.env.PC_UA ?? "premiaclub-dev-cli";
let cookie = "";
async function call(path: string, body?: unknown, csrf?: string) {
  const r = await fetch(API + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "user-agent": UA, cookie, ...(csrf ? { "x-csrf-token": csrf } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0]!;
  const j: any = await r.json(); if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(j)}`); return j;
}
const l = await call("/api/v1/auth/login", { email, password });
if (l.mfa === "enroll") {
  const e = await call("/api/v1/auth/mfa/enroll/start", {}, l.csrfToken);
  totp = e.secret;
  appendFileSync(new URL("admin-initial.txt", root), `TOTP: ${totp}\n(Cadastre no seu app autenticador como chave manual; depois apague este arquivo.)\n`);
}
const step = Math.floor(Date.now() / 30000);
const v = await call(l.mfa === "enroll" ? "/api/v1/auth/mfa/enroll/confirm" : "/api/v1/auth/mfa/verify", { code: totpAt(totp!, step) }, l.csrfToken).catch(async () => {
  await new Promise((r) => setTimeout(r, 31000)); // código do passo já usado → espera o próximo
  return call("/api/v1/auth/mfa/verify", { code: totpAt(totp!, Math.floor(Date.now() / 30000)) }, l.csrfToken);
});
writeFileSync(new URL("dev-session.json", root), JSON.stringify({ cookie, csrf: v.csrfToken, ua: UA }), { mode: 0o600 });
console.log("sessão ok (MFA verificado)");
