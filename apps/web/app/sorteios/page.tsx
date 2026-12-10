"use client";
import Link from "next/link";
import { SandboxNote } from "@/components/site/CampaignTicket";
import { PublicPage } from "@/components/site/SiteChrome";
import { fmtDate, lucky, num } from "@/lib/api";
import { STATE, usePublic, type PublicDrawRow } from "@/lib/public";
import { chance } from "@/components/site/Extras";

const TZ = "America/Sao_Paulo";
const ymd = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ }); // AAAA-MM-DD em Brasília

/** Calendário: um mês por bloco, com os dias de sorteio marcados (do mês atual até o último sorteio, no máximo 6 meses). */
function Calendar({ rows }: { rows: PublicDrawRow[] }) {
  const byDay = new Map<string, PublicDrawRow[]>();
  for (const r of rows) { const k = ymd(r.draw?.executedAt ?? r.campaign.drawAt); byDay.set(k, [...(byDay.get(k) ?? []), r]); }
  const today = ymd(new Date());
  const [y0, m0] = today.split("-").map(Number) as [number, number];
  const last = [...byDay.keys()].sort().pop() ?? today;
  const [yl, ml] = last.split("-").map(Number) as [number, number];
  const span = Math.min(6, Math.max(1, (yl - y0) * 12 + (ml - m0) + 1));
  const months = Array.from({ length: span }, (_, i) => { const d = new Date(Date.UTC(y0, m0 - 1 + i, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  return (
    <div className="cal-wrap">
      {months.map(({ y, m }) => {
        const first = new Date(Date.UTC(y, m, 1)).getUTCDay(); const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        const name = new Date(Date.UTC(y, m, 15)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
        return (
          <section key={`${y}-${m}`} className="cal" aria-label={name}>
            <h3 className="cal-title">{name}</h3>
            <div className="cal-grid" role="list">
              {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => <span key={i} className="cal-dow" aria-hidden="true">{d}</span>)}
              {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const key = `${y}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`; const hit = byDay.get(key);
                return hit
                  ? <a key={key} role="listitem" href={`#s-${hit[0]!.campaign.id}`} className="cal-day" data-hit={hit.some((h) => h.draw) ? "done" : "next"} title={hit.map((h) => h.campaign.title).join(", ")}><span>{i + 1}</span><span className="sr-only">: {hit.map((h) => h.campaign.title).join(", ")}</span></a>
                  : <span key={key} role="listitem" className="cal-day" data-today={key === today || undefined}>{i + 1}</span>;
              })}
            </div>
          </section>
        );
      })}
      <p className="small cal-legend"><span data-hit="next" /> Sorteio marcado <span data-hit="done" /> Sorteio realizado</p>
    </div>
  );
}

export default function Sorteios() {
  const { data, error } = usePublic<{ items: PublicDrawRow[] }>("draws");
  const rows = (data?.items ?? []).filter((r) => r.campaign.kind !== "SANDBOX_EXPERIMENT");
  const upcoming = rows.filter((r) => !r.draw).sort((a, b) => +new Date(a.campaign.drawAt) - +new Date(b.campaign.drawAt));
  const done = rows.filter((r) => r.draw).sort((a, b) => +new Date(b.draw!.executedAt) - +new Date(a.draw!.executedAt));
  return (
    <PublicPage title="Sorteios" intro="Calendário de apurações e o registro de cada sorteio já feito, com as provas para qualquer pessoa conferir.">
      <section className="page-section">
        <div className="wrap grid gap-8">
          <SandboxNote><strong>Como a apuração funciona:</strong> na data marcada, os números válidos são congelados num snapshot com hash SHA-256. O sorteio usa um gerador criptográfico sobre esse snapshot e cada campanha só pode ser apurada uma vez. Ninguém escolhe ganhador.</SandboxNote>
          {error && <p className="error-text">{error}</p>}
          {!data && !error && <div className="skeleton" style={{ height: 240 }} />}
          {data && (
            <div className="grid gap-12">
              <div>
                <h2 className="h2">Calendário</h2>
                <div className="mt-6"><Calendar rows={rows} /></div>
              </div>
              <div>
                <h2 className="h2">Próximas apurações</h2>
                {upcoming.length === 0 ? <p className="body mt-6">Nenhuma apuração agendada no momento.</p> : (
                  <ol className="draw-timeline mt-8">
                    {upcoming.map((r, i) => (
                      <li key={r.campaign.id} id={`s-${r.campaign.id}`} className="draw-item" data-next={i === 0}>
                        <p className="draw-date">{fmtDate(r.campaign.drawAt)}<span>{fmtDate(r.campaign.drawAt, true).split(",").pop()?.trim()} (Brasília)</span></p>
                        <div className="panel draw-card">
                          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="h3"><Link href={`/campanhas/${r.campaign.id}`} className="hover:underline">{r.campaign.title}</Link></h3><span className="status" data-tone={STATE[r.campaign.state]?.[1]}>{STATE[r.campaign.state]?.[0] ?? r.campaign.state}</span></div>
                          <p className="small mt-2">{r.campaign.partner}{r.campaign.mainPrize ? `. Prêmio principal: ${r.campaign.mainPrize.name}` : ""}</p>
                          <p className="small mt-2">{num(r.campaign.ticketsIssued)} números emitidos até agora{r.snapshot ? `, ${num(r.snapshot.entries)} já congelados para a apuração` : ""}.{chance(r.snapshot?.entries ?? r.campaign.ticketsIssued) ? ` Chance com 1 número: ${chance(r.snapshot?.entries ?? r.campaign.ticketsIssued)}.` : ""}</p>
                          <Link href={`/ao-vivo/${r.campaign.id}`} className="btn btn-ghost btn-sm mt-4">Assistir ao vivo</Link>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              <div>
                <h2 className="h2">Sorteios realizados</h2>
                {done.length === 0 ? <p className="body mt-6">Nenhum sorteio realizado ainda.</p> : (
                  <ol className="draw-timeline mt-8">
                    {done.map((r) => (
                      <li key={r.campaign.id} id={`s-${r.campaign.id}`} className="draw-item" data-done="true">
                        <p className="draw-date">{fmtDate(r.draw!.executedAt)}<span>Apurada</span></p>
                        <div className="panel draw-card">
                          <h3 className="h3"><Link href={`/campanhas/${r.campaign.id}`} className="hover:underline">{r.campaign.title}</Link></h3>
                          <p className="small mt-1">{r.campaign.partner}</p>
                          <ol className="result-list mt-4">
                            {r.draw!.results.map((w) => <li key={w.position}><span className="tabular result-num">{lucky(w.luckyNumber)}</span><span>{w.winnerAlias}{w.city ? `, ${w.city}` : ""}</span><span className="small">{w.prize || `${w.position}º prêmio`}</span></li>)}
                          </ol>
                          <dl className="draw-proof">
                            <dt>Bilhetes no snapshot</dt><dd>{num(r.draw!.snapshot.entries)}</dd>
                            <dt>Hash do snapshot</dt><dd>{r.draw!.snapshot.sha256}</dd>
                            <dt>Hash do relatório</dt><dd>{r.draw!.reportSha256}</dd>
                            <dt>Método</dt><dd>{r.draw!.algorithm}</dd>
                          </dl>
                          <Link href={`/transparencia?campanha=${r.campaign.id}`} className="btn btn-ghost btn-sm mt-4">Refazer a conta deste sorteio</Link>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </PublicPage>
  );
}
