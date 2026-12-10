"use client";
import { useState } from "react";
import { ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api } from "@/lib/api";

export default function Webhooks() {
  const { data, error, reload } = useLoad<any>("/api/v1/integrations");
  const tenants = useLoad<{ items: any[] }>("/api/v1/tenants");
  const act = useAction();
  const [f, setF] = useState({ tenantId: "", url: "mock://parceiro/eventos", events: ["ticket.issued"] });
  if (error) return <ErrorBox msg={error} retry={reload} />;
  return (
    <>
      <PageHead title="Webhooks de saída" desc="Somente destinos mock:// são aceitos — o servidor e o banco recusam URLs reais. Nenhuma chamada externa é feita." />
      <div className="grid-3">
        <section className="panel">{!data ? <SkeletonRows /> : data.webhooks.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Destino</th><th>Empresa</th><th>Eventos</th><th>Situação</th></tr></thead><tbody>{data.webhooks.map((w: any) => <tr key={w.id}><td className="font-mono text-xs">{w.url}</td><td>{tenants.data?.items.find((t) => t.id === w.tenant_id)?.name}</td><td className="small">{(typeof w.events === "string" ? JSON.parse(w.events) : w.events).join(", ")}</td><td><span className="status" data-tone="ok">Ativo (mock)</span></td></tr>)}</tbody></table></div> : <p className="small panel-pad">Nenhum webhook cadastrado.</p>}</section>
        <form className="panel panel-pad grid content-start gap-4" onSubmit={async (e) => { e.preventDefault(); if (await act.run(() => api(`/api/v1/tenants/${f.tenantId || tenants.data?.items[0]?.id}/webhooks`, { body: { url: f.url, events: f.events } }), "Webhook cadastrado.")) reload(); }}>
          <h2 className="h3">Novo webhook</h2>
          <div className="field"><label htmlFor="wt">Empresa</label><select id="wt" className="select" value={f.tenantId} onChange={(e) => setF({ ...f, tenantId: e.target.value })}>{tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div className="field"><label htmlFor="wu">Destino</label><input id="wu" className="input font-mono" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></div>
          <fieldset className="grid gap-2"><legend className="small mb-1">Eventos</legend>{["ticket.issued", "draw.completed", "campaign.state_changed"].map((ev) => <label key={ev} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.events.includes(ev)} onChange={(e) => setF({ ...f, events: e.target.checked ? [...f.events, ev] : f.events.filter((x) => x !== ev) })} />{ev}</label>)}</fieldset>
          <button className="btn btn-gold" disabled={act.busy}>Cadastrar</button>
          <p className="small">Teste: troque o destino por https://… e veja a recusa.</p>
        </form>
      </div>
      {act.node}
    </>
  );
}
