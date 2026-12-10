"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorBox, PageHead, SkeletonRows, StateBadge, useAction, useLoad } from "@/components/admin/ui";
import { api, fmtDate, lucky, num } from "@/lib/api";

const SCEN: [string, string][] = [["early", "Pagamento antecipado"], ["on_due", "No dia do vencimento (23h30)"], ["late", "Pagamento atrasado"], ["partial", "Pagamento parcial"], ["late_clearing", "Compensação tardia"], ["refund", "Pagamento + estorno"], ["duplicate", "Evento duplicado (3×)"], ["renegotiated", "Fatura renegociada"]];

export default function Lab() {
  const { data: s, error, reload } = useLoad<any>("/api/v1/lab/status");
  const act = useAction();
  const [tenantId, setTenant] = useState(""); const [scenario, setScenario] = useState("on_due");
  const [sim, setSim] = useState<any>(null); const [burst, setBurst] = useState<any>(null); const [attacks, setAttacks] = useState<any>(null); const [iso, setIso] = useState<any>(null);
  const [burstN, setBurstN] = useState(100); const [genN, setGenN] = useState(500); const [victim, setVictim] = useState(""); const [confirm, setConfirm] = useState("");
  const running = !!s?.progress.task || (s?.jobs.queued ?? 0) > 0;
  useEffect(() => { if (!running) return; const t = setInterval(reload, 2500); return () => clearInterval(t); }, [running, reload]);
  const tenants: any[] = s?.tenants ?? [];
  const tid = tenantId || tenants.find((t) => t.slug === "acessanet-demo")?.id || tenants[0]?.id || "";
  const vid = victim || tenants.find((t) => t.id !== tid)?.id || "";
  if (error) return <ErrorBox msg={error} retry={reload} />;
  if (!s) return <div className="panel"><SkeletonRows /></div>;

  return (
    <>
      <PageHead title="PremiaClub Lab" desc="Laboratório privado: dados 100% sintéticos, providers simulados, relógio virtual isolado. Nada aqui sai deste computador." />
      <section className="stats" aria-label="Estado do ambiente">
        <div className="stat"><div className="small">Relógio virtual</div><div className="stat-value" style={{ fontSize: "1.1rem" }}>{fmtDate(s.virtualNow, true)}</div><div className="small mt-1">{s.virtualOffsetMs ? `${Math.round(s.virtualOffsetMs / 864e5)} dia(s) de deslocamento` : "sem deslocamento"}</div></div>
        <div className="stat"><div className="small">Fila de jobs</div><div className="stat-value tabular">{num(s.jobs.queued)}</div><div className="small mt-1">{num(s.jobs.done)} concluídos · {num(s.jobs.dead)} dead letter</div></div>
        <div className="stat"><div className="small">Números duplicados</div><div className="stat-value tabular" data-tone={s.integrity.duplicateNumbers ? "bad" : "gold"}>{s.integrity.duplicateNumbers}</div><div className="small mt-1">{s.integrity.duplicateSourceKeys} origens duplicadas</div></div>
        <div className="stat"><div className="small">Ambiente</div><div className="stat-value" style={{ fontSize: "1.1rem" }}>{s.env.appEnv}</div><div className="small mt-1">API {s.env.bind} · banco {s.env.dbNetworking}</div></div>
      </section>

      <div className="grid-2 mt-5">
        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Cenário demonstrativo Acessanet</h2>
          <p className="small">Cria 4 empresas fictícias, 6 campanhas, 8.000 clientes sintéticos (documentos no formato SBX, que nunca coincidem com CPFs reais), 6 meses de faturas e os pagamentos do período, processados pela fila.</p>
          <div className="flex flex-wrap gap-2"><button className="btn btn-gold btn-sm" disabled={act.busy || running} onClick={async () => { await act.run(() => api("/api/v1/lab/scenario", { body: { customers: 8000, months: 6 } }), "Cenário iniciado."); reload(); }}>Gerar cenário completo</button></div>
          {(s.progress.task || s.progress.log.length > 0) && <div><div className="progress" role="progressbar" aria-valuenow={s.progress.done} aria-valuemax={s.progress.total || 1}><span style={{ width: `${s.progress.total ? Math.min(100, (s.progress.done / s.progress.total) * 100) : 0}%` }} /></div><pre className="code mt-3" style={{ maxHeight: 150 }}>{s.progress.log.join("\n")}</pre></div>}
        </section>

        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Relógio virtual</h2>
          <p className="small">Afeta só a simulação (datas das faturas geradas e expiração de pedidos fictícios). Sessões, TOTP e assinaturas usam o relógio real.</p>
          <div className="flex flex-wrap gap-2">{[1, 7, 30].map((d) => <button key={d} className="btn btn-ghost btn-sm" onClick={async () => { await act.run(() => api("/api/v1/lab/clock", { body: { advanceDays: d } }), `Relógio avançou ${d} dia(s).`); reload(); }}>Avançar {d} dia{d > 1 ? "s" : ""}</button>)}<button className="btn btn-ghost btn-sm" onClick={async () => { await act.run(() => api("/api/v1/lab/clock", { body: { reset: true } }), "Relógio voltou ao normal."); reload(); }}>Voltar ao relógio real</button></div>
          <h3 className="text-sm font-medium mt-2">Gerar participantes</h3>
          <div className="flex flex-wrap gap-2"><select aria-label="Empresa" className="select" style={{ maxWidth: 230, height: 34 }} value={tid} onChange={(e) => setTenant(e.target.value)}>{tenants.map((t) => <option key={t.id} value={t.id}>{t.trade_name}</option>)}</select><input aria-label="Quantidade" type="number" min={1} max={10000} className="input" style={{ width: 110, height: 34 }} value={genN} onChange={(e) => setGenN(+e.target.value)} /><button className="btn btn-ghost btn-sm" disabled={act.busy || !tid} onClick={() => act.run(() => api("/api/v1/lab/customers", { body: { tenantId: tid, count: genN } }), `${num(genN)} participantes gerados.`)}>Gerar</button></div>
        </section>

        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Simular um pagamento</h2>
          <p className="small">Envia pelo endpoint real, com assinatura HMAC (em memória, sem rede), e mostra a decisão do motor.</p>
          <div className="flex flex-wrap gap-2"><select aria-label="Empresa" className="select" style={{ maxWidth: 230, height: 34 }} value={tid} onChange={(e) => setTenant(e.target.value)}>{tenants.map((t) => <option key={t.id} value={t.id}>{t.trade_name}</option>)}</select><select aria-label="Cenário" className="select" style={{ maxWidth: 260, height: 34 }} value={scenario} onChange={(e) => setScenario(e.target.value)}>{SCEN.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><button className="btn btn-volt btn-sm" disabled={act.busy || !tid} onClick={async () => setSim(await act.run(() => api("/api/v1/lab/payments/simulate", { body: { tenantId: tid, scenario } })))}>Simular</button></div>
          {sim && <div className="grid gap-2 text-sm"><p className="small">Cliente {sim.customer} · fatura {sim.invoice} · vencimento {sim.dueDate}</p>{sim.steps.map((st: any, i: number) => <div key={i} className="rounded-md p-3" style={{ background: "var(--surface-2)" }}><div className="flex justify-between gap-3"><span className="font-medium">{st.label}</span><span className="tabular small">HTTP {st.status}{st.body?.duplicate ? " · duplicado" : ""}</span></div>{st.processed && <ul className="small mt-1">{st.processed.cancelled > 0 && <li>{st.processed.cancelled} bilhete(s) cancelado(s)</li>}{st.processed.decisions.map((d: any, j: number) => <li key={j}>{s.campaigns.find((c: any) => c.id === d.campaignId)?.title}: <strong>{d.decision}</strong> — {d.reason}</li>)}{st.processed.status === "already" && <li>já processado (idempotente)</li>}</ul>}</div>)}</div>}
        </section>

        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Rajada concorrente</h2>
          <p className="small">N pagamentos simultâneos, cada um enviado 3 vezes em paralelo e processado por várias tarefas ao mesmo tempo. O resultado esperado é nenhum bilhete duplicado. Acima de 100 pagamentos (300 requisições), o limite de taxa da API começa a responder 429: isso é a proteção funcionando, não falha do motor.</p>
          <div className="flex flex-wrap gap-2"><input aria-label="Quantidade de pagamentos" type="number" min={10} max={5000} className="input" style={{ width: 110, height: 34 }} value={burstN} onChange={(e) => setBurstN(+e.target.value)} /><button className="btn btn-volt btn-sm" disabled={act.busy || !tid} onClick={async () => setBurst(await act.run(() => api("/api/v1/lab/payments/burst", { body: { tenantId: tid, count: burstN, copies: 3, workers: 8 } })))}>{act.busy ? "Executando…" : "Disparar rajada"}</button></div>
          {burst && <div className={`gate ${burst.verdict.startsWith("APROVADO") ? "" : "gate-bad"}`} data-ok={burst.verdict.startsWith("APROVADO") || undefined}><strong>{burst.verdict}</strong><dl className="kv mt-2"><dt>Requisições</dt><dd>{num(burst.requests)} ({Object.entries(burst.httpStatuses).map(([k, v]) => `${k}: ${num(v as number)}`).join(", ")})</dd><dt>Eventos únicos</dt><dd>{num(burst.uniqueEvents)}</dd><dt>Bilhetes criados</dt><dd>{num(burst.ticketsCreated)}</dd><dt>Ingestão / processamento</dt><dd>{(burst.ingestMs / 1000).toFixed(1)} s / {(burst.processMs / 1000).toFixed(1)} s</dd><dt>Duplicados</dt><dd>{burst.duplicateNumbers} números · {burst.duplicateSourceKeys} origens</dd></dl></div>}
        </section>

        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Ataques à integração</h2>
          <p className="small">Assinatura falsa, corpo adulterado, timestamp expirado, replay, tenantId no payload, injeção de SQL. Todos devem ser recusados.</p>
          <button className="btn btn-ghost btn-sm justify-self-start" disabled={act.busy || !tid} onClick={async () => setAttacks(await act.run(() => api("/api/v1/lab/integration-attacks", { body: { tenantId: tid } })))}>Executar ataques</button>
          {attacks && <ul className="grid gap-1 text-sm">{attacks.results.map((r: any) => <li key={r.attack} className="flex justify-between gap-3"><span>{r.attack}</span><span className="status" data-tone={r.pass ? "ok" : "bad"}>{r.pass ? `Recusado (${r.got})` : `FALHOU (${r.got})`}</span></li>)}</ul>}
        </section>

        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Teste de isolamento entre empresas</h2>
          <p className="small">Abre uma sessão temporária como Partner Admin de uma empresa e tenta ler, editar e exportar dados de outra.</p>
          <div className="flex flex-wrap items-center gap-2 text-sm"><select aria-label="Empresa atacante" className="select" style={{ maxWidth: 210, height: 34 }} value={tid} onChange={(e) => setTenant(e.target.value)}>{tenants.map((t) => <option key={t.id} value={t.id}>{t.trade_name}</option>)}</select>tenta acessar<select aria-label="Empresa alvo" className="select" style={{ maxWidth: 210, height: 34 }} value={vid} onChange={(e) => setVictim(e.target.value)}>{tenants.filter((t) => t.id !== tid).map((t) => <option key={t.id} value={t.id}>{t.trade_name}</option>)}</select></div>
          <button className="btn btn-ghost btn-sm justify-self-start" disabled={act.busy || !tid || !vid} onClick={async () => setIso(await act.run(() => api("/api/v1/lab/isolation-test", { body: { attackerTenantId: tid, victimTenantId: vid } })))}>Executar teste</button>
          {iso && <><div className={`gate ${iso.leaks ? "gate-bad" : ""}`} data-ok={!iso.leaks || undefined}><strong>{iso.verdict}</strong></div><ul className="grid gap-1 text-sm">{iso.results.map((r: any) => <li key={r.probe} className="flex justify-between gap-3"><span>{r.probe}</span><span className="status" data-tone={r.leaked ? "bad" : "ok"}>{r.leaked ? "VAZOU" : `Bloqueado (${r.status})`}</span></li>)}</ul></>}
        </section>
      </div>

      <section id="apuracao" className="panel mt-5">
        <div className="panel-title">Campanhas e apuração<button className="btn btn-ghost btn-sm" disabled={act.busy || !tid} onClick={async () => { const r: any = await act.run(() => api("/api/v1/lab/campaigns/demo-draw", { body: { tenantId: tid, tickets: 300 } }), "Campanha de teste criada e encerrada."); if (r) location.href = `/admin/campanhas/${r.campaignId}`; }}>Nova campanha de teste para apurar</button></div>
        <div className="table-wrap"><table className="table"><tbody>{s.campaigns.map((c: any) => <tr key={c.id}><td><Link className="font-medium hover:underline" href={`/admin/campanhas/${c.id}`}>{c.title}</Link></td><td><StateBadge s={c.state} /></td><td className="text-right tabular">{num(c.tickets_issued)} bilhetes</td><td className="text-right">{["ACTIVE", "PAUSED"].includes(c.state) && <button className="btn btn-ghost btn-sm" onClick={async () => { await act.run(() => api(`/api/v1/lab/campaigns/${c.id}/close`, { body: {} }), "Campanha encerrada."); reload(); }}>Encerrar</button>}{c.state === "DRAWN" && <Link className="btn btn-ghost btn-sm" href={`/live/${c.id}`}>Live</Link>}</td></tr>)}</tbody></table></div>
        <p className="small px-6 pb-4">Cada campanha só é apurada uma vez. Para repetir, crie uma nova campanha de teste. Exemplo de número: {lucky(47829)}.</p>
      </section>

      <section className="panel panel-pad mt-5 grid gap-3" style={{ borderColor: "rgb(242 100 90 / .35)" }}>
        <h2 className="h3">Resetar dados do sandbox</h2>
        <p className="small">Apaga empresas, campanhas, participantes, bilhetes, eventos e auditoria do sandbox. Mantém sua conta. O servidor confere se o ambiente é sandbox antes de executar.</p>
        <div className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="rc">Digite RESETAR SANDBOX</label><input id="rc" className="input" style={{ maxWidth: 260, height: 34 }} placeholder="Digite RESETAR SANDBOX" value={confirm} onChange={(e) => setConfirm(e.target.value)} /><button className="btn btn-danger btn-sm" disabled={confirm !== "RESETAR SANDBOX" || act.busy} onClick={async () => { if (await act.run(() => api("/api/v1/lab/reset", { body: { confirm } }), "Sandbox resetado.")) { setConfirm(""); reload(); } }}>Resetar</button></div>
      </section>
      {act.node}
    </>
  );
}
