"use client";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, Stat, useLoad } from "@/components/admin/ui";
import { brl, fmtDate, num } from "@/lib/api";

const DEC: Record<string, [string, string]> = { eligible: ["Elegível", "ok"], ineligible: ["Inelegível", "warn"], limit_reached: ["Limite atingido", "warn"], duplicate: ["Duplicado", ""], campaign_closed: ["Campanha fechada", ""] };
const ORD: Record<string, string> = { pending: "Pendentes", approved: "Aprovados", declined: "Recusados", expired: "Expirados", refunded: "Estornados" };
export default function Financeiro() {
  const [decision, setDecision] = useState(""); const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad<any>(`/api/v1/finance/events?${new URLSearchParams({ page: String(page), ...(decision ? { decision } : {}) })}`, [decision, page]);
  return (
    <>
      <PageHead title="Financeiro Sandbox" desc="Eventos de pagamento fictícios e as decisões de elegibilidade tomadas pelo motor. Pedidos e valores são simulados." />
      {error ? <ErrorBox msg={error} retry={reload} /> : !data ? <div className="panel"><SkeletonRows /></div> : <>
        <section className="stats" aria-label="Decisões">{data.decisions.map((d: any) => <Stat key={d.decision} label={DEC[d.decision]?.[0] ?? d.decision} value={num(d.count)} hint={d.tickets ? `${num(d.tickets)} números` : undefined} tone={d.decision === "eligible" ? "gold" : undefined} />)}</section>
        <section className="stats mt-4" aria-label="Pedidos fictícios">{data.orders.length ? data.orders.map((o: any) => <Stat key={o.status} label={`Pedidos ${ORD[o.status]?.toLowerCase() ?? o.status}`} value={num(o.count)} hint={brl(o.totalCents) + " fictícios"} />) : <Stat label="Pedidos fictícios" value="0" hint="Use o checkout de teste na área do participante" />}</section>
        <div className="mb-3 mt-6 pill-tabs" role="group" aria-label="Filtrar decisões">{[["", "Todas"], ...Object.entries(DEC).map(([k, v]) => [k, v[0]])].map(([k, l]) => <button key={k} aria-pressed={decision === k} onClick={() => { setDecision(k!); setPage(1); }}>{l}</button>)}</div>
        <section className="panel">{!data.items.length ? <Empty title="Nenhum evento" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Fatura</th><th>Empresa</th><th>Campanha</th><th>Vencimento</th><th>Pago em</th><th className="text-right">Valor</th><th>Decisão</th><th>Motivo</th></tr></thead>
          <tbody>{data.items.map((e: any) => <tr key={e.id}><td className="font-mono text-xs">{e.external_invoice_id}</td><td>{e.trade_name}</td><td>{e.title}</td><td>{new Date(e.due_date).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</td><td>{fmtDate(e.paid_at, true)}</td><td className="text-right tabular">{brl(e.amount_cents)}</td><td><span className="status" data-tone={DEC[e.decision]?.[1]}>{DEC[e.decision]?.[0]}</span></td><td className="small">{e.reason}</td></tr>)}</tbody></table></div>}
          <div className="flex justify-end gap-2 border-t p-3" style={{ borderColor: "var(--line)" }}><button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><button className="btn btn-ghost btn-sm" disabled={data.items.length < 50} onClick={() => setPage(page + 1)}>Próxima</button></div>
        </section>
      </>}
    </>
  );
}
