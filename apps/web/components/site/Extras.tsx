"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fmtDate, lucky, num } from "@/lib/api";
import { pub, type PublicDrawRow } from "@/lib/public";

/* Peças do site público reaproveitadas entre a home e as páginas: contagem, chance e "Confira seu número". */

export function useNow(ms = 1000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** Recarrega um endpoint público a cada `ms` (só com a aba visível). */
export function usePolling<T>(path: string, ms: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => { if (document.visibilityState === "visible") pub<T>(path).then((d) => { if (on) { setData(d); setError(null); } }).catch((e) => on && setError(e.message)); };
    load(); const t = setInterval(load, ms);
    return () => { on = false; clearInterval(t); };
  }, [path, ms]);
  return { data, error };
}

export function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

export function Countdown({ to, now, big = false }: { to: string; now: number | null; big?: boolean }) {
  const p = parts(now == null ? 0 : +new Date(to) - now);
  const cells: [number, string][] = [[p.d, p.d === 1 ? "dia" : "dias"], [p.h, "horas"], [p.m, "min"], [p.s, "seg"]];
  return (
    <div className={big ? "countdown countdown-big" : "countdown"} role="timer" aria-label={`Faltam ${p.d} dias, ${p.h} horas e ${p.m} minutos`}>
      {cells.map(([v, l]) => <div key={l}><b className="tabular" aria-hidden="true">{now == null ? "--" : String(v).padStart(2, "0")}</b><span aria-hidden="true">{l}</span></div>)}
    </div>
  );
}

/** "1 em 11.895". Com zero números na disputa não há chance a calcular. */
export function chance(entries: number, mine = 1) {
  if (entries <= 0) return null;
  const k = Math.max(1, Math.round(entries / Math.max(1, mine)));
  return `1 em ${num(k)}`;
}

/** Próxima apuração de campanha de verdade (as experimentais do Lab ficam de fora). */
export function nextDraw(items: PublicDrawRow[], now: number) {
  return items
    .filter((r) => r.campaign.kind !== "SANDBOX_EXPERIMENT" && !r.draw && ["ACTIVE", "CLOSED", "SNAPSHOT_LOCKED"].includes(r.campaign.state) && +new Date(r.campaign.drawAt) > now - 6 * 3600_000)
    .sort((a, b) => +new Date(a.campaign.drawAt) - +new Date(b.campaign.drawAt))[0] ?? null;
}

/** Faixa da home: próximo sorteio, contagem regressiva, números na disputa e a chance de quem tem 1 ou 5 números. */
export function NextDrawCard() {
  const { data } = usePolling<{ items: PublicDrawRow[] }>("draws", 30_000);
  const now = useNow();
  const next = data && now != null ? nextDraw(data.items, now) : null;
  if (!data) return <div className="next-draw skeleton" style={{ minHeight: 320 }} />;
  if (!next) return <div className="next-draw"><p className="next-draw-k">Próximo sorteio</p><p className="h3 mt-3">Nenhuma apuração marcada agora.</p><Link href="/sorteios" className="btn btn-ghost btn-sm mt-6">Ver o calendário</Link></div>;
  const c = next.campaign, entries = next.snapshot?.entries ?? c.ticketsIssued;
  return (
    <div className="next-draw">
      <p className="next-draw-k">Próximo sorteio</p>
      <h2 className="next-draw-title"><Link href={`/campanhas/${c.id}`}>{c.mainPrize?.name ?? c.title}</Link></h2>
      <p className="next-draw-sub">{c.title}, {fmtDate(c.drawAt, true)} (Brasília)</p>
      <Countdown to={c.drawAt} now={now} />
      <dl className="next-draw-facts">
        <div><dt>Números na disputa</dt><dd className="tabular">{num(entries)}</dd></div>
        <div><dt>Com 1 número</dt><dd className="tabular">{chance(entries, 1) ?? "—"}</dd></div>
        <div><dt>Com 5 números</dt><dd className="tabular">{chance(entries, 5) ?? "—"}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-3">
        <Link href={`/ao-vivo/${c.id}`} className="btn btn-gold">Assistir ao vivo</Link>
        <Link href="/sorteios" className="btn btn-ghost">Calendário de sorteios</Link>
      </div>
    </div>
  );
}

type Check =
  | { found: false }
  | { found: true; ticket: { luckyNumber: number; status: "valid" | "cancelled"; issuedAt: string }; campaign: { id: string; title: string; state: string; drawAt: string; experimental: boolean }; result: { drawn: boolean; wonPosition: number | null } };

const fmtCode = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 12).replace(/(.{4})(?=.)/g, "$1-");

/** Confira seu número: pelo código de verificação impresso no bilhete. Não pede login nem CPF. */
export function CheckForm({ initial = "", headingLevel = 2 }: { initial?: string; headingLevel?: 2 | 3 }) {
  const [code, setCode] = useState(fmtCode(initial));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Check | null>(null);
  const [err, setErr] = useState("");
  const H = headingLevel === 2 ? "h2" : "h3";
  const raw = code.replace(/-/g, "");
  async function check(e?: React.FormEvent) {
    e?.preventDefault(); if (raw.length !== 12) { setErr("O código tem 12 letras e números."); return; }
    setErr(""); setBusy(true); setRes(null);
    try {
      const r = await fetch(`/api/v1/public/tickets/check?code=${raw}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setErr(r.status === 429 ? "Muitas consultas seguidas. Espere um pouco e tente de novo." : j.message ?? "Não foi possível conferir agora.");
      else setRes(j);
    } catch { setErr("Não foi possível conferir agora."); } finally { setBusy(false); }
  }
  useEffect(() => { if (initial && raw.length === 12) void check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="check">
      <H className="h3">Confira seu número</H>
      <p className="small mt-2">Digite o código de verificação que aparece no seu bilhete, embaixo do número da sorte.</p>
      <form className="check-form mt-5" onSubmit={check}>
        <label htmlFor="chk" className="sr-only">Código de verificação</label>
        <input id="chk" className="input tabular" placeholder="K7Q2-M9XA-3BHD" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(fmtCode(e.target.value))} aria-describedby="chk-msg" />
        <button className="btn btn-gold" disabled={busy}>{busy ? "Conferindo…" : "Conferir"}</button>
      </form>
      <div id="chk-msg" aria-live="polite">
        {err && <p className="error-text mt-3">{err}</p>}
        {res && !res.found && <p className="check-out mt-4" data-tone="bad">Nenhum bilhete com esse código. Confira se digitou igual ao bilhete.</p>}
        {res && res.found && (
          <div className="check-out mt-4" data-tone={res.ticket.status !== "valid" ? "bad" : res.result.wonPosition ? "win" : "ok"}>
            <b className="check-num tabular">{lucky(res.ticket.luckyNumber)}</b>
            <p>
              {res.ticket.status !== "valid" ? "Este número foi cancelado (por exemplo, pagamento estornado) e não participa do sorteio."
                : res.result.wonPosition ? `Este número foi sorteado em ${res.result.wonPosition}º lugar! A empresa responsável entra em contato.`
                : res.result.drawn ? "Número válido, mas não foi sorteado desta vez."
                : `Número válido. Ele participa do sorteio de ${fmtDate(res.campaign.drawAt)}.`}
            </p>
            <Link className="small underline" href={`/campanhas/${res.campaign.id}`}>{res.campaign.title}</Link>
          </div>
        )}
      </div>
    </div>
  );
}
