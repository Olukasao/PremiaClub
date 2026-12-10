"use client";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, useLoad } from "@/components/admin/ui";
import { fmtDate, lucky, num } from "@/lib/api";
import { originLabel } from "@/components/TicketCard";

export default function Bilhetes() {
  const [page, setPage] = useState(1); const [status, setStatus] = useState(""); const [number, setNumber] = useState(""); const [campaignId, setCampaign] = useState("");
  const camps = useLoad<{ items: any[] }>("/api/v1/campaigns");
  const qs = new URLSearchParams({ page: String(page), ...(status ? { status } : {}), ...(number ? { number: number.replace(/\D/g, "") } : {}), ...(campaignId ? { campaignId } : {}) });
  const { data, error, reload, loading } = useLoad<any>(`/api/v1/tickets?${qs}`, [page, status, number, campaignId]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <>
      <PageHead title="Bilhetes" desc="Número, campanha, dono e origem são imutáveis no banco; só o status pode mudar para cancelado." actions={campaignId ? <a className="btn btn-ghost btn-sm" href={`/api/v1/exports/tickets.csv?campaignId=${campaignId}`}>Exportar CSV</a> : undefined} />
      <div className="mb-4 flex flex-wrap gap-3">
        <select aria-label="Campanha" className="select" style={{ maxWidth: 260, height: 36 }} value={campaignId} onChange={(e) => { setCampaign(e.target.value); setPage(1); }}><option value="">Todas as campanhas</option>{camps.data?.items.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
        <select aria-label="Status" className="select" style={{ maxWidth: 180, height: 36 }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Todos os status</option><option value="valid">Válidos</option><option value="cancelled">Cancelados</option></select>
        <input aria-label="Número da sorte" className="input tabular" style={{ maxWidth: 180, height: 36 }} placeholder="Número da sorte" value={number} onChange={(e) => { setNumber(e.target.value); setPage(1); }} />
      </div>
      <section className="panel">
        {error ? <ErrorBox msg={error} retry={reload} /> : !data || loading ? <SkeletonRows rows={10} /> : !data.items.length ? <Empty title="Nenhum bilhete encontrado" /> : (
          <>
            <div className="table-wrap"><table className="table"><thead><tr><th>Número</th><th>Campanha</th><th>Participante</th><th>Origem</th><th>Parceiro</th><th>Emitido</th><th>Status</th><th>Verificação</th></tr></thead>
              <tbody>{data.items.map((t: any) => <tr key={t.id}><td className="tabular font-semibold" style={{ color: "var(--gold)" }}>{lucky(t.lucky_number)}</td><td>{t.campaign}</td><td>{t.public_alias}</td><td>{originLabel(t.source)}</td><td>{t.partner}</td><td>{fmtDate(t.issued_at, true)}</td><td><span className="status" data-tone={t.status === "valid" ? "ok" : "bad"}>{t.status === "valid" ? "Válido" : "Cancelado"}</span></td><td className="font-mono text-xs">{t.verification_code}</td></tr>)}</tbody></table></div>
            <div className="flex items-center justify-between border-t p-3" style={{ borderColor: "var(--line)" }}><span className="small">{num(data.total)} bilhetes · página {page} de {pages}</span><div className="flex gap-2"><button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button></div></div>
          </>
        )}
      </section>
    </>
  );
}
