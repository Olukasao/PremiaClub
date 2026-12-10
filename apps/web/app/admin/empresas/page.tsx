"use client";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api, num } from "@/lib/api";

export default function Empresas() {
  const { data, error, reload } = useLoad<{ items: any[] }>("/api/v1/tenants");
  const [form, setForm] = useState({ name: "", slug: "" });
  const act = useAction();
  return (
    <>
      <PageHead title="Empresas parceiras" desc="Cada empresa tem dados, campanhas, integrações e relatórios isolados das demais." />
      <div className="grid-3">
        <section className="panel">
          {error ? <ErrorBox msg={error} retry={reload} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title="Nenhuma empresa">Crie uma ao lado ou gere o cenário no Lab.</Empty> : (
            <div className="table-wrap"><table className="table"><thead><tr><th>Empresa</th><th>Situação</th><th className="text-right">Participantes</th><th className="text-right">Campanhas</th><th className="text-right">Bilhetes válidos</th></tr></thead>
              <tbody>{data.items.map((t) => <tr key={t.id}><td><span className="inline-flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-md text-xs font-bold text-white" style={{ background: t.brandColor ?? "#467BFF" }}>{t.logoText}</span><span><span className="block font-medium">{t.name}</span><span className="small">{t.slug}</span></span></span></td><td><span className="status" data-tone="volt">Demonstração</span></td><td className="text-right tabular">{num(t.participants)}</td><td className="text-right tabular">{num(t.campaigns)}</td><td className="text-right tabular">{num(t.tickets)}</td></tr>)}</tbody></table></div>
          )}
        </section>
        <form className="panel panel-pad grid gap-4 self-start" onSubmit={async (e) => { e.preventDefault(); const r = await act.run(() => api("/api/v1/tenants", { body: form }), "Empresa criada."); if (r) { setForm({ name: "", slug: "" }); reload(); } }}>
          <h2 className="h3">Nova empresa fictícia</h2>
          <div className="field"><label htmlFor="tn">Nome comercial</label><input id="tn" className="input" required value={form.name} onChange={(e) => setForm({ name: e.target.value, slug: e.target.value.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) })} /></div>
          <div className="field"><label htmlFor="ts">Identificador</label><input id="ts" className="input" required pattern="[a-z0-9-]{3,64}" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></div>
          <button className="btn btn-gold" disabled={act.busy}>Criar empresa</button>
          <p className="small">Empresas criadas aqui são sempre de demonstração (o banco recusa qualquer outra).</p>
        </form>
      </div>
      {act.node}
    </>
  );
}
