"use client";
import Link from "next/link";
import { Empty, ErrorBox, PageHead, SkeletonRows, StateBadge, useLoad } from "@/components/admin/ui";
import { brl, fmtDate } from "@/lib/api";

export default function Premios() {
  const { data, error, reload } = useLoad<{ items: any[] }>("/api/v1/prizes");
  return (
    <>
      <PageHead title="Prêmios" desc="Prêmios de demonstração. Valores de referência são fictícios e nenhum prêmio será entregue." />
      <section className="panel">
        {error ? <ErrorBox msg={error} retry={reload} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title="Nenhum prêmio cadastrado" /> : (
          <div className="table-wrap"><table className="table"><thead><tr><th>Prêmio</th><th>Campanha</th><th>Estado</th><th>Apuração</th><th className="text-right">Referência</th><th>Contemplado</th></tr></thead>
            <tbody>{data.items.map((p) => <tr key={p.id}><td><span className="inline-flex items-center gap-3">{p.image && <img src={p.image} alt="" width={48} height={36} className="rounded" />}<span><span className="font-medium">{p.position}º · {p.name}</span><span className="small block">{p.description}</span></span></span></td><td><Link className="hover:underline" href={`/admin/campanhas/${p.campaign_id}`}>{p.title}</Link><div className="small">{p.trade_name}</div></td><td><StateBadge s={p.state} /></td><td>{fmtDate(p.draw_at)}</td><td className="text-right tabular">{p.reference_value_cents ? brl(p.reference_value_cents) : "—"}</td><td>{p.winner ?? <span className="small">—</span>}</td></tr>)}</tbody></table></div>
        )}
      </section>
    </>
  );
}
