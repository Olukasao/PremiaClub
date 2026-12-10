"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { Bars, Empty, ErrorBox, SkeletonRows, StateBadge, Stat, useLoad } from "@/components/admin/ui";
import { api, fmtDate, num, pct } from "@/lib/api";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mlabel = (m: string) => { const [y, mm] = m.split("-"); return `${MONTHS[Number(mm) - 1]}/${y!.slice(2)}`; };

/** Portal do parceiro: a empresa vê só os próprios dados (o servidor filtra por tenant). */
export default function Parceiro() {
  const tenants = useLoad<{ items: any[] }>("/api/v1/tenants");
  const [tid, setTid] = useState<string | null>(null);
  const [me, setMe] = useState<any>(null);
  useEffect(() => { api("/api/v1/auth/me").then(setMe).catch(() => {}); }, []);
  useEffect(() => { if (!tid && tenants.data?.items[0]) setTid(tenants.data.items.find((t) => t.slug.startsWith("acessanet"))?.id ?? tenants.data.items[0].id); }, [tenants.data, tid]);
  const rep = useLoad<any>(tid ? `/api/v1/reports/partner/${tid}` : null, [tid]);
  const camps = useLoad<{ items: any[] }>("/api/v1/campaigns");
  const t = tenants.data?.items.find((x) => x.id === tid);
  const isSuper = me?.view?.role === "SUPER_ADMIN";
  const myCamps = (camps.data?.items ?? []).filter((c) => c.tenantId === tid || !isSuper);
  const months = rep.data?.months ?? [];
  const lastN = months.slice(-6);
  const start = rep.data?.campaignStartMonth;
  const before = months.filter((m: any) => start && m.month < start); const after = months.filter((m: any) => start && m.month >= start);
  const avg = (a: any[]) => (a.length ? a.reduce((s, m) => s + m.onTimeRate, 0) / a.length : null);
  const b = avg(before), a = avg(after);

  return (
    <>
      <header className="site-header is-scrolled"><div className="wrap flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"><div className="flex items-center gap-3"><Logo /><span className="small hidden sm:inline">Portal do parceiro</span></div>
        {isSuper && tenants.data && <label className="flex min-w-0 items-center gap-2 small"><span className="hidden sm:inline">Ver como empresa</span><select className="input" style={{ width: "auto", maxWidth: "100%" }} aria-label="Ver como empresa" value={tid ?? ""} onChange={(e) => setTid(e.target.value)}>{tenants.data.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
      </div></header>
      <main className="wrap grid grid-cols-1 gap-8 pb-24 pt-10">
        {tenants.error && <ErrorBox msg={tenants.error} retry={tenants.reload} />}
        <div><h1 className="h2" style={{ overflowWrap: "anywhere" }}>{t?.name ?? "…"}</h1><p className="small mt-2">Dados sintéticos do Sandbox. Nada aqui vem de clientes reais nem do SGP.</p></div>
        {!rep.data ? <SkeletonRows rows={4} /> : <>
          <div className="stats">
            <Stat label="Participantes vinculados" value={num(t?.participants ?? 0)} />
            <Stat label="Números válidos emitidos" value={num(rep.data.tickets.issued)} tone="gold" />
            <Stat label="Clientes com número" value={num(rep.data.tickets.holders)} />
            <Stat label="Pagamento em dia (último mês)" value={lastN.length ? pct(lastN[lastN.length - 1].onTimeRate) : "—"} tone="volt" />
          </div>
          <div className="grid-3">
            <section className="panel panel-pad">
              <h2 className="h3">Faturas pagas em dia por mês</h2>
              <p className="small mt-1">Percentual de faturas sintéticas pagas até o vencimento.{start ? ` Campanha começou em ${mlabel(start)}.` : ""}</p>
              <div className="mt-6"><Bars label="Pagamento em dia por mês" data={months.map((m: any) => ({ x: mlabel(m.month), y: Math.round(m.onTimeRate * 1000) / 10 }))} /></div>
            </section>
            <section className="panel panel-pad grid content-start gap-4">
              <h2 className="h3">Antes e depois</h2>
              {b === null || a === null ? <p className="small">Ainda não há meses suficientes antes e depois do início da campanha.</p> : <>
                <dl className="kv"><dt>Média antes</dt><dd className="tabular">{pct(b)}</dd><dt>Média depois</dt><dd className="tabular">{pct(a)}</dd><dt>Diferença</dt><dd className="tabular" style={{ color: a >= b ? "var(--ok)" : "var(--bad)" }}>{a >= b ? "+" : ""}{((a - b) * 100).toFixed(1)} p.p.</dd></dl>
                <p className="small">Comparação simples, sem grupo de controle. Não prova que a campanha causou a diferença.</p>
              </>}
              <div className="gate"><p className="small">{rep.data.note}</p></div>
            </section>
          </div>
          <section className="panel"><div className="panel-title">Meses</div><div className="table-wrap"><table className="table"><thead><tr><th>Mês</th><th className="num">Faturas</th><th className="num">Em dia</th><th className="num">Atrasadas</th><th className="num">Em aberto/parcial</th><th className="num">% em dia</th></tr></thead>
            <tbody>{months.slice().reverse().map((m: any) => <tr key={m.month}><td>{mlabel(m.month)}</td><td className="num">{num(m.invoices)}</td><td className="num">{num(m.onTime)}</td><td className="num">{num(m.late)}</td><td className="num">{num(m.openOrPartial)}</td><td className="num">{pct(m.onTimeRate)}</td></tr>)}</tbody></table></div></section>
          <div className="grid-3">
            <section className="panel"><div className="panel-title">Campanhas</div>{myCamps.length ? <div className="shelf">{myCamps.map((c) => <Link key={c.id} href={`/campanhas/${c.id}`} className="shelf-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}><span>{c.title}</span><span className="small tabular">{num(c.ticketsIssued)} números · {fmtDate(c.drawAt)}</span><StateBadge s={c.state} /></Link>)}</div> : <Empty title="Nenhuma campanha desta empresa" />}</section>
            <section className="panel"><div className="panel-title">Integração (últimos eventos)</div>{rep.data.integrationLog.length ? <ul className="grid gap-1 panel-pad">{rep.data.integrationLog.slice(0, 12).map((e: any, i: number) => <li key={i} className="flex justify-between gap-3 small"><span>{e.kind}</span><span className="status" data-tone={e.outcome === "accepted" ? "ok" : e.outcome === "duplicate" ? "warn" : "bad"}>{e.outcome}</span></li>)}</ul> : <p className="small panel-pad">Sem eventos de integração. Simule pagamentos no Lab para vê-los aqui.</p>}</section>
          </div>
        </>}
      </main>
    </>
  );
}
