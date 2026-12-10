"use client";
import Link from "next/link";
import { Empty, ErrorBox, PageHead, SkeletonRows, StateBadge, useLoad } from "@/components/admin/ui";
import { fmtDate, num } from "@/lib/api";

export default function Apuracoes() {
  const { data, error, reload } = useLoad<{ items: any[] }>("/api/v1/draws");
  return (
    <>
      <PageHead title="Apurações" desc="Fluxo: encerrar → congelar snapshot (hash SHA-256) → apurar uma única vez. Ninguém escolhe contemplados." actions={<Link href="/admin/lab#apuracao" className="btn btn-ghost btn-sm">Criar apuração de teste</Link>} />
      <section className="panel">
        {error ? <ErrorBox msg={error} retry={reload} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title="Nenhuma campanha para apurar" /> : (
          <div className="table-wrap"><table className="table"><thead><tr><th>Campanha</th><th>Estado</th><th>Data prevista</th><th className="text-right">Bilhetes</th><th>Snapshot</th><th>Apurada em</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{data.items.map((d) => <tr key={d.campaign_id}><td><Link className="font-medium hover:underline" href={`/admin/campanhas/${d.campaign_id}`}>{d.title}</Link><div className="small">{d.trade_name}</div></td><td><StateBadge s={d.state} /></td><td>{fmtDate(d.draw_at)}</td><td className="text-right tabular">{num(d.entries_count ?? d.tickets_issued)}</td><td className="font-mono text-xs">{d.canonical_sha256 ? d.canonical_sha256.slice(0, 16) + "…" : "—"}</td><td>{d.executed_at ? fmtDate(d.executed_at, true) : "—"}</td><td className="text-right">{d.draw_id ? <Link className="btn btn-ghost btn-sm" href={`/live/${d.campaign_id}`}>Live</Link> : <Link className="btn btn-ghost btn-sm" href={`/admin/campanhas/${d.campaign_id}`}>Gerenciar</Link>}</td></tr>)}</tbody></table></div>
        )}
      </section>
    </>
  );
}
