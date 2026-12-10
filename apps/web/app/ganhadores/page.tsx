"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { SandboxNote } from "@/components/site/CampaignTicket";
import { PublicPage } from "@/components/site/SiteChrome";
import { fmtDate, lucky } from "@/lib/api";
import { usePublic, type PublicWinner } from "@/lib/public";

type Story = { campaignId: string; position: number; quote: string | null; deliveredAt: string | null; photo: string | null };

export default function Ganhadores() {
  const { data, error } = usePublic<{ items: PublicWinner[] }>("winners");
  const stories = usePublic<{ items: Story[] }>("winner-stories").data?.items ?? [];
  const told = (data?.items ?? []).flatMap((w) => { const s = stories.find((x) => x.campaignId === w.campaignId && x.position === w.position); return s ? [{ w, s }] : []; });
  const [campaign, setCampaign] = useState("");
  const campaigns = useMemo(() => [...new Map((data?.items ?? []).map((w) => [w.campaignId, w.campaign])).entries()], [data]);
  const items = (data?.items ?? []).filter((w) => !campaign || w.campaignId === campaign);
  return (
    <PublicPage title="Ganhadores" intro="Todos os contemplados das campanhas apuradas, com o número da sorte e o prêmio de cada um.">
      <section className="page-section">
        <div className="wrap grid gap-8">
          <SandboxNote><strong>Privacidade:</strong> mostramos só o primeiro nome com a inicial do sobrenome e a cidade. Nenhum documento, telefone ou endereço é publicado. Os ganhadores desta página são fictícios, gerados no ambiente de demonstração.</SandboxNote>
          {told.length > 0 && (
            <div>
              <h2 className="h2">Prêmios entregues</h2>
              <ul className="tales mt-6" role="list">
                {told.map(({ w, s }) => (
                  <li key={`${w.campaignId}-${w.position}`} className="tale">
                    {s.photo ? <img src={s.photo} alt={`Entrega do prêmio para ${w.winnerAlias}`} loading="lazy" /> : <div className="tale-ph" aria-hidden="true">{lucky(w.luckyNumber)}</div>}
                    <div className="tale-body">
                      {s.quote && <blockquote>“{s.quote}”</blockquote>}
                      <p className="tale-who">{w.winnerAlias}{w.city ? `, ${w.city}` : ""}</p>
                      <p className="small">{w.prize || `${w.position}º prêmio`}, {w.campaign}{s.deliveredAt ? `. Entregue em ${fmtDate(s.deliveredAt + "T12:00:00Z")}` : ""}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="small mt-4">Foto e depoimento aparecem só com autorização de quem ganhou.</p>
            </div>
          )}
          {campaigns.length > 1 && (
            <div className="field" style={{ maxWidth: 360 }}>
              <label htmlFor="g-camp">Campanha</label>
              <select id="g-camp" className="select" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
                <option value="">Todas as campanhas</option>
                {campaigns.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
              </select>
            </div>
          )}
          {error && <p className="error-text">{error}</p>}
          {!data && !error && <div className="skeleton" style={{ height: 240 }} />}
          {data && items.length === 0 && <div className="panel panel-pad"><p className="body">Ainda não há ganhadores. Veja as <Link className="underline" href="/sorteios">próximas apurações</Link>.</p></div>}
          {items.length > 0 && (
            <>
              <div className="panel table-wrap winner-table">
                <table className="table">
                  <caption className="sr-only">Ganhadores das campanhas apuradas</caption>
                  <thead><tr><th scope="col">Número da sorte</th><th scope="col">Ganhador</th><th scope="col">Cidade</th><th scope="col">Prêmio</th><th scope="col">Campanha</th><th scope="col">Apuração</th></tr></thead>
                  <tbody>
                    {items.map((w) => (
                      <tr key={`${w.campaignId}-${w.position}`}>
                        <td><span className="winner-num">{lucky(w.luckyNumber)}</span></td><td>{w.winnerAlias}</td><td>{w.city || "—"}</td><td>{w.prize || `${w.position}º prêmio`}</td>
                        <td><Link href={`/campanhas/${w.campaignId}`} className="hover:underline">{w.campaign}</Link><span className="small block">{w.partner}</span></td><td className="whitespace-nowrap">{fmtDate(w.executedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="winner-cards" role="list">
                {items.map((w) => (
                  <li key={`${w.campaignId}-${w.position}`} className="panel">
                    <span className="winner-num">{lucky(w.luckyNumber)}</span><span className="small">{fmtDate(w.executedAt)}</span>
                    <span style={{ fontWeight: 560 }}>{w.winnerAlias}{w.city ? `, ${w.city}` : ""}</span><span />
                    <span className="small" style={{ gridColumn: "1 / -1" }}>{w.prize || `${w.position}º prêmio`}, em <Link href={`/campanhas/${w.campaignId}`} className="underline">{w.campaign}</Link></span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </PublicPage>
  );
}
