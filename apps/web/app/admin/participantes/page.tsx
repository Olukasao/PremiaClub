"use client";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api, num } from "@/lib/api";

export default function Participantes() {
  const [q, setQ] = useState(""); const [page, setPage] = useState(1); const [tenantId, setTenant] = useState("");
  const tenants = useLoad<{ items: any[] }>("/api/v1/tenants");
  const { data, error, reload, loading } = useLoad<any>(`/api/v1/participants?${new URLSearchParams({ page: String(page), ...(q.length > 1 ? { q } : {}), ...(tenantId ? { tenantId } : {}) })}`, [q, page, tenantId]);
  const act = useAction();
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <>
      <PageHead title="Participantes" desc="Dados pessoais ficam cifrados e separados. Aqui aparecem só apelido público e documento mascarado — todos sintéticos." />
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="sr-only" htmlFor="pq">Buscar</label><input id="pq" className="input" style={{ maxWidth: 280, height: 36 }} placeholder="Apelido ou código do cliente" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <label className="sr-only" htmlFor="pt">Empresa</label><select id="pt" className="select" style={{ maxWidth: 260, height: 36 }} value={tenantId} onChange={(e) => { setTenant(e.target.value); setPage(1); }}><option value="">Todas as empresas</option>{tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      </div>
      <section className="panel">
        {error ? <ErrorBox msg={error} retry={reload} /> : !data || loading ? <SkeletonRows rows={10} /> : !data.items.length ? <Empty title="Nenhum participante">Gere participantes sintéticos no Lab.</Empty> : (
          <>
            <div className="table-wrap"><table className="table"><thead><tr><th>Participante</th><th>Documento</th><th>Empresa</th><th>Código no parceiro</th><th className="text-right">Bilhetes</th><th><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>{data.items.map((p: any) => <tr key={p.id + p.tenantId}><td><span className="font-medium">{p.alias}</span><div className="small">{p.city}</div></td><td className="font-mono text-xs">{p.docMasked}</td><td>{p.tenant}</td><td className="font-mono text-xs">{p.externalCustomerId}</td><td className="text-right tabular">{p.tickets}</td>
                <td className="text-right"><button className="btn btn-ghost btn-sm" onClick={() => act.run(async () => { await api("/api/v1/auth/simulate", { body: { role: "PARTICIPANT", participantId: p.id } }); location.href = "/carteira"; })}>Ver como</button></td></tr>)}</tbody></table></div>
            <div className="flex items-center justify-between border-t p-3" style={{ borderColor: "var(--line)" }}><span className="small">{num(data.total)} participantes · página {page} de {pages}</span><div className="flex gap-2"><button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button></div></div>
          </>
        )}
      </section>
      {act.node}
    </>
  );
}
