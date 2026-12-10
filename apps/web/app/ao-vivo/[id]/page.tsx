"use client";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import { Countdown, chance, useNow, usePolling } from "@/components/site/Extras";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { fmtDate, lucky, num } from "@/lib/api";
import type { PublicCampaign, PublicDraw } from "@/lib/public";

type Detail = { campaign: PublicCampaign; prizes: { position: number; name: string }[]; draw: PublicDraw | null };

/**
 * Sorteio ao vivo (só para assistir). Antes: contagem e números na disputa, atualizando sozinhos.
 * Quando a apuração é feita no painel, o resultado aparece aqui: quem estava assistindo vê os números
 * "rodando" até parar no sorteado; quem chega depois vê o resultado direto.
 */
export default function AoVivo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = usePolling<Detail>(`campaigns/${id}`, 5000);
  const now = useNow();
  const sawBefore = useRef<boolean | null>(null);
  if (data && sawBefore.current === null) sawBefore.current = !data.draw;
  const animate = !!data?.draw && sawBefore.current === true;
  const c = data?.campaign;
  const late = c && now != null && +new Date(c.drawAt) <= now && !data?.draw;
  return (
    <div className="sorte">
      <SiteHeader overlay />
      <main id="conteudo" className="live-pub">
        <div className="wrap">
          {error && !data && <p className="body">Sorteio não encontrado. <Link href="/sorteios" className="underline">Ver todos os sorteios</Link>.</p>}
          {!data && !error && <div className="skeleton" style={{ height: 360, borderRadius: 20 }} />}
          {c && (
            <>
              <p className="live-pub-k"><span className="live-dot" data-on={!data.draw || undefined} />{data.draw ? "Sorteio realizado" : late ? "Aguardando a apuração" : "Ao vivo em breve"}</p>
              <h1 className="display live-pub-title">{c.title}</h1>
              <p className="lede mt-4">{data.prizes.map((p) => p.name).join(", ")}</p>
              {!data.draw ? (
                <div className="live-pub-wait">
                  {late ? <p className="h3">A data chegou. O resultado aparece aqui assim que a apuração for feita, sem precisar recarregar.</p> : <Countdown to={c.drawAt} now={now} big />}
                  <dl className="next-draw-facts">
                    <div><dt>Números na disputa</dt><dd className="tabular">{num(c.ticketsIssued)}</dd></div>
                    <div><dt>Chance com 1 número</dt><dd className="tabular">{chance(c.ticketsIssued) ?? "—"}</dd></div>
                    <div><dt>Apuração</dt><dd>{fmtDate(c.drawAt, true)}</dd></div>
                  </dl>
                  <p className="small">A página se atualiza sozinha a cada 5 segundos.</p>
                </div>
              ) : (
                <ol className="live-pub-results">
                  {data.draw.results.map((w, i) => <Reveal key={w.position} n={w.luckyNumber} delay={animate ? i * 2200 : -1} label={w.prize || `${w.position}º prêmio`} who={`${w.winnerAlias}${w.city ? `, ${w.city}` : ""}`} />)}
                </ol>
              )}
              <p className="small mt-10">{data.draw ? <>Confira como este resultado foi calculado em <Link className="underline" href={`/transparencia?campanha=${c.id}`}>Como o sorteio é feito</Link>.</> : <>Ninguém escolhe ganhador: o sorteio usa a lista de números travada antes da apuração. <Link className="underline" href="/transparencia">Entenda</Link>.</>}</p>
            </>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Número que roda e para no sorteado. delay < 0 = já aparece parado (quem chegou depois). */
function Reveal({ n, delay, label, who }: { n: number; delay: number; label: string; who: string }) {
  const [shown, setShown] = useState<number | null>(delay < 0 ? n : null);
  const [done, setDone] = useState(delay < 0);
  useEffect(() => {
    if (delay < 0) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { const t = setTimeout(() => { setShown(n); setDone(true); }, delay); return () => clearTimeout(t); }
    let raf = 0; const t0 = performance.now() + delay; const T = 1800;
    const tick = (t: number) => {
      if (t < t0) { raf = requestAnimationFrame(tick); return; }
      const p = Math.min(1, (t - t0) / T);
      if (p < 1) { setShown(Math.floor(Math.random() * 1_000_000)); raf = requestAnimationFrame(tick); } else { setShown(n); setDone(true); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n, delay]);
  return (
    <li className="live-pub-row" data-done={done || undefined}>
      <span className="small">{label}</span>
      <b className="tabular">{shown == null ? "———.———" : lucky(shown)}</b>
      <span aria-live="polite">{done ? who : ""}</span>
    </li>
  );
}
