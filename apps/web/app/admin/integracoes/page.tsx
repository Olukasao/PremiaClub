"use client";
import { useState } from "react";
import { ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api, fmtDate } from "@/lib/api";

export default function Integracoes() {
  const { data, error, reload } = useLoad<any>("/api/v1/integrations");
  const tenants = useLoad<{ items: any[] }>("/api/v1/tenants");
  const act = useAction();
  const [created, setCreated] = useState<{ publicKey: string; secret: string } | null>(null);
  const name = (id: string) => tenants.data?.items.find((t) => t.id === id)?.name ?? id.slice(0, 8);
  if (error) return <ErrorBox msg={error} retry={reload} />;
  return (
    <>
      <PageHead title="Integrações" desc="Todos os providers são simulados. A empresa é identificada pela chave de API — nunca pelo conteúdo do evento." />
      {!data ? <div className="panel"><SkeletonRows /></div> : <div className="grid grid-cols-1 gap-5">
        <section className="panel panel-pad"><p className="small">Providers disponíveis nesta versão</p><ul className="mt-3 flex flex-wrap gap-2 [&>li]:whitespace-normal">{data.providers.map((p: string) => <li key={p} className="sim-chip" style={{ color: "var(--text)", background: "var(--surface-2)", borderColor: "var(--line)" }}>{p}</li>)}</ul><p className="small mt-3">Contrato do webhook: <span className="font-mono">POST /api/v1/integrations/partners/payment-events</span> com cabeçalhos <span className="font-mono">X-PC-Key</span>, <span className="font-mono">X-PC-Timestamp</span> e <span className="font-mono">X-PC-Signature</span> = HMAC-SHA256(segredo, &quot;timestamp.corpo&quot;). Janela de 5 minutos, anti-replay e idempotência por eventId.</p></section>
        {created && <section className="gate" role="alert"><strong>Chave criada — copie agora, ela não aparece de novo</strong><p className="font-mono mt-2 text-xs break-all">Chave pública: {created.publicKey}<br />Segredo HMAC: {created.secret}</p><button className="btn btn-ghost btn-sm mt-3" onClick={() => setCreated(null)}>Já copiei</button></section>}
        <section className="panel"><div className="panel-title">Chaves de API<select aria-label="Criar chave para" className="select" style={{ width: 240, height: 32, fontSize: 13 }} defaultValue="" onChange={async (e) => { const t = e.target.value; e.target.value = ""; if (!t) return; const r = await act.run(() => api<any>(`/api/v1/tenants/${t}/api-keys`, { body: {} }), "Chave criada."); if (r) { setCreated(r); reload(); } }}><option value="">Criar chave para…</option>{tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div className="table-wrap"><table className="table"><thead><tr><th>Empresa</th><th>Prefixo</th><th>Escopos</th><th>Criada</th><th>Último uso</th><th>Situação</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{data.keys.map((k: any) => <tr key={k.id}><td>{k.trade_name}</td><td className="font-mono text-xs">{k.key_prefix}…</td><td className="small">{(typeof k.scopes === "string" ? JSON.parse(k.scopes) : k.scopes).join(", ")}</td><td>{fmtDate(k.created_at)}</td><td>{fmtDate(k.last_used_at, true)}</td><td><span className="status" data-tone={k.revoked_at ? "bad" : "ok"}>{k.revoked_at ? "Revogada" : "Ativa"}</span></td>
              <td className="text-right">{!k.revoked_at && <span className="inline-flex gap-2"><button className="btn btn-ghost btn-sm" onClick={async () => { const r = await act.run(() => api<any>(`/api/v1/tenants/${k.tenant_id}/api-keys`, { body: { rotateFrom: k.id } }), "Chave rotacionada."); if (r) { setCreated(r); reload(); } }}>Rotacionar</button><button className="btn btn-danger btn-sm" onClick={async () => { if (await act.run(() => api(`/api/v1/api-keys/${k.id}/revoke`, { body: {} }), "Chave revogada.")) reload(); }}>Revogar</button></span>}</td></tr>)}</tbody></table></div></section>
        <div className="grid-2">
          <section className="panel"><div className="panel-title">Últimos eventos de integração</div><div className="table-wrap"><table className="table"><tbody>{data.events.map((e: any) => <tr key={e.id}><td className="small">{fmtDate(e.created_at, true)}</td><td>{e.tenant_id ? name(e.tenant_id) : "—"}</td><td>{e.kind}</td><td><span className="status" data-tone={e.outcome === "accepted" ? "ok" : e.outcome === "duplicate" ? "" : "bad"}>{e.outcome}</span></td><td className="tabular small">{e.http_status}</td></tr>)}</tbody></table></div></section>
          <section className="panel"><div className="panel-title">Dead letter</div>{data.deadLetters.length ? <div className="table-wrap"><table className="table"><tbody>{data.deadLetters.map((d: any) => <tr key={d.id}><td>{d.kind}</td><td className="small">{d.error}</td></tr>)}</tbody></table></div> : <p className="small panel-pad">Nenhum job falhou definitivamente.</p>}</section>
        </div>
      </div>}
      {act.node}
    </>
  );
}
