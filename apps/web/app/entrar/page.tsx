"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { StaticTicket } from "@/components/StaticTicket";
import { api, setCsrf, ApiError } from "@/lib/api";

type Step = "password" | "enroll" | "verify";

export default function Entrar() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("password");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [code, setCode] = useState("");
  const [secret, setSecret] = useState<{ secret: string; otpauth: string } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const r = await api<{ csrfToken: string; mfa: "enroll" | "verify" }>("/api/v1/auth/login", { body: { email, password } });
      setCsrf(r.csrfToken); setPassword("");
      if (r.mfa === "enroll") { setSecret(await api("/api/v1/auth/mfa/enroll/start", { body: {} })); setStep("enroll"); } else setStep("verify");
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Não foi possível entrar."); } finally { setBusy(false); }
  }
  async function submitCode(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const r = await api<{ csrfToken: string }>(step === "enroll" ? "/api/v1/auth/mfa/enroll/confirm" : "/api/v1/auth/mfa/verify", { body: { code } });
      setCsrf(r.csrfToken); router.replace("/admin");
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Código inválido."); setCode(""); } finally { setBusy(false); }
  }

  return (
    <main className="login">
      <section className="login-form">
        <div className="flex items-center justify-between gap-3"><Logo /><Link href="/" className="small hover:underline">Voltar ao site</Link></div>
        <div className="mt-16 max-w-sm">
          {step === "password" && (
            <form onSubmit={submitPassword} className="grid gap-5" noValidate>
              <div><h1 className="h2">Acesso privado</h1><p className="body mt-3">Somente a conta do proprietário do projeto entra neste ambiente.</p></div>
              <div className="field"><label htmlFor="email">E-mail</label><input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div className="field"><label htmlFor="pw">Senha</label><input id="pw" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              {err && <p className="error-text" role="alert">{err}</p>}
              <button className="btn btn-gold" disabled={busy || !email || !password}>{busy ? "Entrando…" : "Continuar"}</button>
            </form>
          )}
          {step !== "password" && (
            <form onSubmit={submitCode} className="grid gap-5">
              <div>
                <h1 className="h2">{step === "enroll" ? "Ative a verificação em duas etapas" : "Código do autenticador"}</h1>
                <p className="body mt-3">{step === "enroll" ? "Adicione esta chave no seu app autenticador (Google Authenticator, 1Password, Aegis…) e digite o código de 6 dígitos." : "Abra seu app autenticador e digite o código de 6 dígitos."}</p>
              </div>
              {step === "enroll" && secret && (
                <div className="panel panel-pad"><p className="small">Chave para cadastro manual</p><p className="font-mono mt-2 break-all text-sm" style={{ letterSpacing: ".08em" }}>{secret.secret.match(/.{1,4}/g)?.join(" ")}</p></div>
              )}
              <div className="field"><label htmlFor="code">Código</label><input id="code" className="input tabular" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} style={{ letterSpacing: ".4em", fontSize: "1.25rem" }} /></div>
              {err && <p className="error-text" role="alert">{err}</p>}
              <button className="btn btn-gold" disabled={busy || code.length !== 6}>{busy ? "Verificando…" : step === "enroll" ? "Ativar e entrar" : "Entrar"}</button>
            </form>
          )}
        </div>
        <p className="small mt-auto pt-16">Ambiente sandbox em 127.0.0.1. Cadastro público desativado.</p>
      </section>
      <section className="login-art" aria-hidden="true"><StaticTicket number="047.829" /></section>
    </main>
  );
}
