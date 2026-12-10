"use client";
import Link from "next/link";
import { use, useState } from "react";
import { Logo } from "@/components/Logo";
import { useLoad } from "@/components/admin/ui";
import { api, brl, fmtDate, num } from "@/lib/api";

export default function CampaignPublic({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useLoad<any>(`/api/v1/campaigns/${id}`);
  const [reg, setReg] = useState<any>(null);
  if (error) return <main className="wrap py-20"><p className="error-text">{error}</p></main>;
  if (!data) return <main className="wrap py-20"><div className="skeleton" style={{ height: 40, width: 320 }} /></main>;
  const c = data.campaign; const latest = data.regulations[0];
  return (
    <>
      <header className="wrap flex h-16 items-center justify-between"><Logo /><Link href="/#campanhas" className="btn btn-ghost btn-sm">Todas as campanhas</Link></header>
      <main className="wrap pb-24 pt-10">
        <div className="split split-top">
          <div>
            <p className="small" style={{ color: "var(--gold)" }}>{c.tenantName} · demonstração sem validade comercial</p>
            <h1 className="display mt-4" style={{ fontSize: "clamp(2.4rem, 5vw, 4rem)" }}>{c.title}</h1>
            <p className="lede mt-5">{c.summary}</p>
            <dl className="meta-grid mt-8"><div><dt>Participações</dt><dd>{fmtDate(c.startsAt)} a {fmtDate(c.endsAt)}</dd></div><div><dt>Apuração</dt><dd>{fmtDate(c.drawAt, true)}</dd></div><div><dt>Números emitidos</dt><dd className="tabular">{num(c.ticketsIssued)}</dd></div><div><dt>Empresas</dt><dd>{data.partners.map((p: any) => p.trade_name).join(", ")}</dd></div></dl>
            <div className="mt-8 flex flex-wrap gap-3"><Link href="/carteira" className="btn btn-gold">Ver meus números</Link>{latest && <button className="btn btn-ghost" onClick={async () => setReg(await api(`/api/v1/campaigns/${id}/regulations/${latest.version}`))}>Ler regulamento (v{latest.version})</button>}</div>
          </div>
          <div className="feature"><div className="feature-art"><img src={c.heroImage ?? "/prizes/ticket.svg"} alt="" /></div><div className="feature-body"><h2 className="h3">Prêmios</h2><ol className="result-list">{data.prizes.map((p: any) => <li key={p.id}><span className="result-num tabular">{p.position}º</span><span>{p.name}<span className="small block">{p.description}</span></span><span className="small">{p.reference_value_cents ? brl(p.reference_value_cents) : ""}</span></li>)}</ol><p className="small mt-4">Valores de referência fictícios.</p></div></div>
        </div>
        {reg && <section className="panel panel-pad mt-12" aria-label="Regulamento"><div className="flex flex-wrap justify-between gap-3"><h2 className="h3">Regulamento — versão {reg.version}</h2><span className="small font-mono break-all">SHA-256 {reg.sha256}</span></div><div className="body mt-5 whitespace-pre-wrap" style={{ maxWidth: "72ch" }}>{reg.body}</div></section>}
      </main>
    </>
  );
}
