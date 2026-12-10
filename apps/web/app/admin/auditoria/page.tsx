"use client";
import { useEffect, useState } from "react";
import { PageHead, SkeletonRows } from "@/components/admin/ui";
import { api, fmtDate } from "@/lib/api";

export default function Auditoria() {
  const [items, setItems] = useState<any[] | null>(null); const [action, setAction] = useState(""); const [more, setMore] = useState(true);
  const load = async (before?: number) => { const r = await api<{ items: any[] }>(`/api/v1/audit?${new URLSearchParams({ ...(action ? { action } : {}), ...(before ? { before: String(before) } : {}) })}`); setItems((x) => before ? [...(x ?? []), ...r.items] : r.items); setMore(r.items.length === 100); };
  useEffect(() => { setItems(null); load(); }, [action]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHead title="Auditoria" desc="Trilha somente-inclusão, encadeada por HMAC. Senhas, tokens, segredos e dados pessoais são removidos antes de gravar." />
      <div className="mb-4 pill-tabs" role="group" aria-label="Filtrar">{[["", "Tudo"], ["auth", "Acesso"], ["campaign", "Campanhas"], ["ticket", "Bilhetes"], ["draw", "Apurações"], ["integration", "Integrações"], ["lab", "Lab"], ["lgpd", "LGPD"]].map(([v, l]) => <button key={v} aria-pressed={action === v} onClick={() => setAction(v!)}>{l}</button>)}</div>
      <section className="panel">{!items ? <SkeletonRows rows={10} /> : <div className="table-wrap"><table className="table"><thead><tr><th>#</th><th>Quando</th><th>Ação</th><th>Ator</th><th>Alvo</th><th>Detalhe</th><th>Hash</th></tr></thead>
        <tbody>{items.map((a) => <tr key={a.id}><td className="tabular small">{a.id}</td><td className="small whitespace-nowrap">{fmtDate(a.created_at, true)}</td><td className="font-medium">{a.action}</td><td className="small">{a.actor_kind}</td><td className="small">{a.target_type ? `${a.target_type} ${String(a.target_id ?? "").slice(0, 8)}` : "—"}</td><td className="small font-mono">{a.detail ? JSON.stringify(a.detail).slice(0, 80) : ""}</td><td className="font-mono text-xs" style={{ color: "var(--text-dim)" }}>{a.hash.slice(0, 10)}</td></tr>)}</tbody></table></div>}
        {more && items && items.length > 0 && <div className="border-t p-3 text-center" style={{ borderColor: "var(--line)" }}><button className="btn btn-ghost btn-sm" onClick={() => load(items[items.length - 1].id)}>Carregar mais</button></div>}
      </section>
    </>
  );
}
