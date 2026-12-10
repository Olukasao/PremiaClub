"use client";
import Link from "next/link";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, StateBadge, useLoad } from "@/components/admin/ui";
import { fmtDate, num } from "@/lib/api";

const FILTERS: [string, string][] = [["", "Todas"], ["ACTIVE", "Ativas"], ["SANDBOX_TESTING", "Em teste"], ["SCHEDULED", "Agendadas"], ["DRAFT", "Rascunhos"], ["DRAWN", "Apuradas"]];
export default function Campanhas() {
  const [state, setState] = useState(""); const [q, setQ] = useState("");
  const { data, error, reload, loading } = useLoad<{ items: any[] }>(`/api/v1/campaigns?${new URLSearchParams({ ...(state ? { state } : {}), ...(q.length > 1 ? { q } : {}) })}`, [state, q]);
  return (
    <>
      <PageHead title="Campanhas" desc="Todas as transições de estado passam pela máquina de estados do servidor." actions={<Link href="/admin/campanhas/nova" className="btn btn-gold btn-sm">Nova campanha</Link>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="pill-tabs" role="group" aria-label="Filtrar por estado">{FILTERS.map(([v, l]) => <button key={v} aria-pressed={state === v} onClick={() => setState(v)}>{l}</button>)}</div>
        <label className="sr-only" htmlFor="cq">Filtrar por título</label><input id="cq" className="input" style={{ maxWidth: 260, height: 36 }} placeholder="Filtrar por título" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <section className="panel">
        {error ? <ErrorBox msg={error} retry={reload} /> : !data || loading ? <SkeletonRows /> : !data.items.length ? <Empty title="Nenhuma campanha encontrada">Ajuste o filtro ou crie uma nova campanha.</Empty> : (
          <div className="table-wrap"><table className="table"><thead><tr><th>Campanha</th><th>Responsável</th><th>Estado</th><th>Apuração</th><th className="text-right">Bilhetes</th></tr></thead>
            <tbody>{data.items.map((c) => <tr key={c.id}><td><Link href={`/admin/campanhas/${c.id}`} className="font-medium hover:underline">{c.title}</Link><div className="small">{c.slug}</div></td><td>{c.tenantName}</td><td><StateBadge s={c.state} /></td><td>{fmtDate(c.drawAt)}</td><td className="text-right tabular">{num(c.ticketsIssued)} / {num(c.maxTickets)}</td></tr>)}</tbody></table></div>
        )}
      </section>
    </>
  );
}
