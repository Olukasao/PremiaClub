"use client";
import Link from "next/link";
import { Bars, ErrorBox, PageHead, SkeletonRows, Stat, useLoad } from "@/components/admin/ui";
import { brl, num, pct } from "@/lib/api";

export default function Overview() {
  const { data: d, error, reload } = useLoad<any>("/api/v1/reports/overview");
  if (error) return <ErrorBox msg={error} retry={reload} />;
  return (
    <>
      <PageHead title="Visão geral" desc="Indicadores de todo o ambiente sandbox. Valores e participantes são fictícios." actions={<><Link className="btn btn-ghost btn-sm" href="/admin/lab">Abrir Lab</Link><Link className="btn btn-gold btn-sm" href="/admin/campanhas/nova">Nova campanha</Link></>} />
      {!d ? <div className="panel"><SkeletonRows /></div> : (
        <>
          <section className="stats" aria-label="Indicadores">
            <Stat label="Empresas" value={num(d.tenants.total)} hint={`${num(d.tenants.active)} ativas`} />
            <Stat label="Participantes" value={num(d.participants)} hint={`${num(d.tickets.holders)} com bilhete`} />
            <Stat label="Bilhetes válidos" value={num(d.tickets.valid)} tone="gold" hint={`${num(d.tickets.cancelled)} cancelados`} />
            <Stat label="Campanhas" value={num(d.campaigns.total)} hint={`${num(d.campaigns.active)} ativas · ${num(d.campaigns.drawn)} apuradas`} />
            <Stat label="Eventos financeiros" value={num(d.paymentEvents.total)} hint={`${num(d.paymentEvents.processed)} processados`} />
            <Stat label="Taxa de elegibilidade" value={pct(d.eligibilityRate)} tone="volt" />
            <Stat label="Pedidos simulados" value={num(d.orders.total)} hint={`conversão ${pct(d.orders.conversion)}`} />
            <Stat label="Receita fictícia" value={brl(d.orders.fictitiousRevenueCents)} hint="não é dinheiro real" />
            <Stat label="Alertas de segurança (7 dias)" value={d.securityAlerts7d ?? "—"} tone={d.securityAlerts7d ? "bad" : undefined} />
          </section>
          <div className="grid-3 mt-5">
            <section className="panel"><div className="panel-title">Bilhetes emitidos por dia (30 dias)</div><div className="panel-pad"><Bars label="Bilhetes por dia" data={Array.from({ length: 30 }, (_, i) => { const day = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); const hit = d.ticketsPerDay.find((x: any) => new Date(x.day).toISOString().slice(0, 10) === day); return { x: `${day.slice(8, 10)}/${day.slice(5, 7)}`, y: hit?.count ?? 0 }; })} /></div></section>
            <section className="panel"><div className="panel-title">Fila de integrações</div><dl className="kv panel-pad">{["queued", "running", "done", "failed", "dead"].map((k) => <div key={k} style={{ display: "contents" }}><dt>{({ queued: "Na fila", running: "Processando", done: "Concluídos", failed: "Com falha", dead: "Dead letter" } as any)[k]}</dt><dd className="tabular">{num(d.jobs[k] ?? 0)}</dd></div>)}</dl></section>
          </div>
        </>
      )}
    </>
  );
}
