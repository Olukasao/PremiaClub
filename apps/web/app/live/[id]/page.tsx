"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Ticket3D from "@/components/Ticket3D";
import { Logo } from "@/components/Logo";
import { api, ApiError, fmtDate, lucky } from "@/lib/api";

type Result = { position: number; luckyNumber: number; winnerAlias: string; city: string; prize: string; snapshotOrdinal: number; poolSizeAtPick: number };
type Phase = "intro" | "countdown" | "reveal" | "winner" | "done";

/**
 * PremiaClub Live — apresenta um resultado que JÁ FOI apurado e registrado no servidor.
 * A tela não sorteia nada e não muda o resultado: só revela, dígito a dígito, o que está no relatório.
 * Sem "quase ganhou": os dígitos aparecem em ordem e não passam por números de outras pessoas.
 */
export default function Live({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<any>(null); const [camp, setCamp] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [idx, setIdx] = useState(0); const [phase, setPhase] = useState<Phase>("intro");
  const [count, setCount] = useState(3); const [digits, setDigits] = useState(0);
  const [playing, setPlaying] = useState(false); const [tv, setTv] = useState(false);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTv(new URLSearchParams(location.search).has("tv"));
    Promise.all([api<any>(`/api/v1/campaigns/${id}/draw`), api<any>(`/api/v1/campaigns/${id}`)])
      .then(([d, c]) => { setData(d); setCamp(c.campaign ?? c); })
      .catch((e) => setErr(e instanceof ApiError ? e.message : "Não foi possível carregar a apuração."));
  }, [id]);

  const results: Result[] = data?.report?.results ?? [];
  // Revela do último prêmio para o primeiro (o principal fica para o fim).
  const order = [...results].sort((a, b) => b.position - a.position);
  const cur = order[idx];
  const full = cur ? String(cur.luckyNumber).padStart(6, "0") : "000000";

  // Relógio da apresentação: um passo por vez, só enquanto está tocando.
  useEffect(() => {
    if (!playing || !cur) return;
    const fast = reduced.current;
    let t: ReturnType<typeof setTimeout>;
    if (phase === "intro") t = setTimeout(() => { setCount(3); setPhase("countdown"); }, fast ? 300 : 1400);
    else if (phase === "countdown") t = setTimeout(() => { if (count > 1) setCount(count - 1); else { setDigits(0); setPhase("reveal"); } }, fast ? 250 : 900);
    else if (phase === "reveal") t = setTimeout(() => { if (digits < 6) setDigits(digits + 1); else { setPhase("winner"); } }, fast ? 120 : 650);
    else if (phase === "winner") t = setTimeout(() => {
      if (idx < order.length - 1) { setIdx(idx + 1); setPhase("intro"); } else { setPhase("done"); setPlaying(false); }
    }, fast ? 2500 : 6000);
    return () => clearTimeout(t);
  }, [playing, phase, count, digits, idx, cur, order.length]);

  const restart = useCallback(() => { setIdx(0); setPhase("intro"); setDigits(0); setCount(3); setPlaying(true); }, []);
  const fullscreen = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === " ") { e.preventDefault(); setPlaying((p) => (phase === "done" ? p : !p)); }
      else if (e.key.toLowerCase() === "r") restart();
      else if (e.key.toLowerCase() === "f") fullscreen();
      else if (e.key.toLowerCase() === "t") setTv((v) => !v);
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [phase, restart]);

  if (err) return <main className="live"><div className="live-center"><p className="body">{err}</p><Link href="/admin/apuracoes" className="btn btn-ghost mt-6">Voltar para apurações</Link></div></main>;
  if (!data) return <main className="live" aria-busy="true"><div className="live-center"><div className="skeleton" style={{ height: 32, width: 260 }} /></div></main>;
  if (!data.drawn) return <main className="live"><div className="live-center"><h1 className="h2">{camp?.title}</h1><p className="body mt-4">Esta campanha ainda não foi apurada. O Live só apresenta resultados já registrados no servidor.</p><Link href="/admin/apuracoes" className="btn btn-ghost mt-6">Ir para apurações</Link></div></main>;

  const shown = phase === "reveal" || phase === "winner" ? full.slice(0, digits).padEnd(6, "–") : phase === "done" ? full : "––––––";
  const ticketText = shown.slice(0, 3) + "." + shown.slice(3);

  return (
    <main className="live" data-tv={tv || undefined} data-phase={phase}>
      <div className="live-stage" aria-hidden="true"><Ticket3D number={ticketText} mode="live" spin={idx * Math.PI} burst={phase === "winner" ? 1 : 0} /></div>
      <header className="live-top"><Logo /><span className="live-chip">Apuração registrada em {fmtDate(data.executedAt, true)} · demonstração sem validade comercial</span></header>

      <section className="live-copy" aria-live="polite">
        <h1 className="live-title">{camp?.title}</h1>
        {phase === "done" ? (
          <ol className="live-board">{results.map((r) => <li key={r.position}><span className="tabular live-n">{lucky(r.luckyNumber)}</span><span>{r.prize}</span><span className="small">{r.winnerAlias} · {r.city}</span></li>)}</ol>
        ) : cur ? <>
          <p className="live-prize">{cur.position}º prêmio · {cur.prize}</p>
          {phase === "countdown" && <p className="live-count tabular" key={count}>{count}</p>}
          {(phase === "reveal" || phase === "winner") && <p className="live-number tabular" aria-label={phase === "winner" ? `Número ${lucky(cur.luckyNumber)}` : "Revelando número"}>{full.split("").map((d, i) => <span key={i} data-on={i < digits || undefined}>{i < digits ? d : "·"}{i === 2 ? <i className="live-dot">.</i> : null}</span>)}</p>}
          {phase === "winner" && <p className="live-winner">{cur.winnerAlias} · {cur.city}</p>}
          {phase === "intro" && !playing && <p className="body mt-6">{results.length} prêmio(s) · {data.report.snapshot.entries.toLocaleString("pt-BR")} números participantes no snapshot</p>}
        </> : null}
      </section>

      <footer className="live-bottom">
        <div className="live-proof small"><span>Snapshot SHA-256</span> <code>{data.report.snapshot.sha256.slice(0, 16)}…</code> <span>Relatório</span> <code>{data.reportSha256.slice(0, 16)}…</code></div>
        <div className="live-controls" role="toolbar" aria-label="Controles da apresentação">
          {phase === "done" ? <button className="btn btn-gold btn-sm" onClick={restart}>Apresentar de novo</button>
            : <button className="btn btn-gold btn-sm" onClick={() => setPlaying((p) => !p)}>{playing ? "Pausar" : phase === "intro" && idx === 0 ? "Iniciar" : "Continuar"}</button>}
          <button className="btn btn-ghost btn-sm" onClick={restart}>Reiniciar</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setTv((v) => !v)} aria-pressed={tv}>Modo TV</button>
          <button className="btn btn-ghost btn-sm" onClick={fullscreen}>Tela cheia</button>
          <Link className="btn btn-ghost btn-sm" href={`/admin/apuracoes`}>Sair</Link>
        </div>
      </footer>
    </main>
  );
}
