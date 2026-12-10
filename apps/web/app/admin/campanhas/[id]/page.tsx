"use client";
import Link from "next/link";
import { use, useState } from "react";
import { CAMPAIGN_TRANSITIONS } from "@premiaclub/shared";
import { ErrorBox, PageHead, SkeletonRows, StateBadge, stateLabel, useAction, useLoad } from "@/components/admin/ui";
import { api, brl, fmtDate, lucky, num } from "@/lib/api";

const CHECK_TONE: Record<string, string> = { ok: "ok", pending: "warn", blocked: "bad", not_applicable: "" };
const CHECK_LABEL: Record<string, string> = { ok: "Concluído", pending: "Pendente", blocked: "Bloqueado", not_applicable: "Não se aplica" };

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, reload } = useLoad<any>(`/api/v1/campaigns/${id}`);
  const draw = useLoad<any>(`/api/v1/campaigns/${id}/draw`);
  const act = useAction();
  const [reg, setReg] = useState("");
  const [confirmDraw, setConfirmDraw] = useState(false);
  if (error) return <ErrorBox msg={error} retry={reload} />;
  if (!data) return <div className="panel"><SkeletonRows /></div>;
  const c = data.campaign;
  const next = (CAMPAIGN_TRANSITIONS as any)[c.state].filter((s: string) => !["SNAPSHOT_LOCKED", "DRAWN"].includes(s)) as string[];
  const refresh = () => { reload(); draw.reload(); };
  return (
    <>
      <PageHead title={c.title} desc={`${c.tenantName} · versão ${c.version} · ${c.slug}`} actions={<><StateBadge s={c.state} /><Link className="btn btn-ghost btn-sm" href={`/campanhas/${id}`}>Ver página pública (prévia)</Link><a className="btn btn-ghost btn-sm" href={`/api/v1/exports/tickets.csv?campaignId=${id}`}>Exportar bilhetes</a></>} />
      <div className="grid-3">
        <div className="grid gap-5">
          <section className="panel">
            <div className="panel-title">Ciclo de vida<span className="small">Somente transições permitidas pelo servidor</span></div>
            <div className="panel-pad">
              <ol className="lifecycle">{["DRAFT", "SANDBOX_TESTING", "SCHEDULED", "ACTIVE", "CLOSED", "SNAPSHOT_LOCKED", "DRAWN"].map((s) => <li key={s} data-current={s === c.state || undefined}>{stateLabel(s)}</li>)}</ol>
              <div className="mt-5 flex flex-wrap gap-2">
                {next.map((s) => <button key={s} className={`btn btn-sm ${s === "ARCHIVED" || s === "PAUSED" ? "btn-ghost" : "btn-volt"}`} disabled={act.busy} onClick={async () => { if (await act.run(() => api(`/api/v1/campaigns/${id}/transition`, { body: { to: s, reason: "painel" } }), `Campanha agora em: ${stateLabel(s)}.`)) refresh(); }}>Mover para {stateLabel(s)}</button>)}
                {c.state === "CLOSED" && <button className="btn btn-gold btn-sm" disabled={act.busy} onClick={async () => { if (await act.run(() => api(`/api/v1/campaigns/${id}/snapshot`, { body: {} }), (r: any) => `Snapshot congelado: ${num(r.entries)} bilhetes.`)) refresh(); }}>Congelar snapshot</button>}
                {c.state === "SNAPSHOT_LOCKED" && (!confirmDraw ? <button className="btn btn-gold btn-sm" onClick={() => setConfirmDraw(true)}>Executar apuração</button> : (
                  <span className="inline-flex items-center gap-2"><span className="small">A apuração é única e irreversível.</span><button className="btn btn-gold btn-sm" disabled={act.busy} onClick={async () => { setConfirmDraw(false); if (await act.run(() => api(`/api/v1/campaigns/${id}/draw`, { body: {} }), "Apuração registrada.")) refresh(); }}>Confirmar apuração</button><button className="btn btn-ghost btn-sm" onClick={() => setConfirmDraw(false)}>Cancelar</button></span>
                ))}
                {!next.length && !["CLOSED", "SNAPSHOT_LOCKED"].includes(c.state) && <span className="small">Nenhuma transição disponível neste estado.</span>}
              </div>
            </div>
          </section>

          {draw.data?.drawn && (
            <section className="panel">
              <div className="panel-title">Resultado registrado<Link className="btn btn-ghost btn-sm" href={`/live/${id}`}>Abrir PremiaClub Live</Link></div>
              <div className="panel-pad">
                <ol className="result-list">{draw.data.report.results.map((r: any) => <li key={r.position}><span className="tabular result-num">{lucky(r.luckyNumber)}</span><span>{r.winnerAlias}{r.city ? `, ${r.city}` : ""}</span><span className="small">{r.prize ?? `${r.position}º`}</span></li>)}</ol>
                <dl className="kv mt-5"><dt>Snapshot (SHA-256)</dt><dd className="font-mono text-xs break-all">{draw.data.report.snapshot.sha256}</dd><dt>Relatório (SHA-256)</dt><dd className="font-mono text-xs break-all">{draw.data.reportSha256}</dd><dt>Algoritmo</dt><dd>{draw.data.report.algorithm}</dd><dt>Executada em</dt><dd>{fmtDate(draw.data.executedAt, true)}</dd></dl>
                <details className="mt-4"><summary className="small cursor-pointer">Relatório de verificação completo (JSON)</summary><pre className="code mt-3">{JSON.stringify(draw.data.report, null, 2)}</pre></details>
              </div>
            </section>
          )}

          <section className="panel">
            <div className="panel-title">Prêmios</div>
            <div className="table-wrap"><table className="table"><tbody>{data.prizes.map((p: any) => <tr key={p.id}><td className="w-14">{p.position}º</td><td><span className="font-medium">{p.name}</span><div className="small">{p.description}</div></td><td className="text-right tabular">{p.reference_value_cents ? brl(p.reference_value_cents) : "—"}</td></tr>)}{!data.prizes.length && <tr><td className="small">Nenhum prêmio.</td></tr>}</tbody></table></div>
          </section>

          <section className="panel">
            <div className="panel-title">Regulamento<span className="small">{data.regulations.length} versão(ões)</span></div>
            <div className="panel-pad grid gap-4">
              <ul className="grid gap-2">{data.regulations.map((r: any) => <li key={r.version} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Versão {r.version} · {fmtDate(r.created_at, true)}</span><span className="font-mono text-xs" style={{ color: "var(--text-dim)" }}>{r.sha256.slice(0, 20)}…</span></li>)}</ul>
              {["DRAFT", "SANDBOX_TESTING"].includes(c.state) && (
                <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); if (await act.run(() => api(`/api/v1/campaigns/${id}/regulations`, { body: { body: reg } }), (r: any) => `Versão ${r.version} publicada.`)) { setReg(""); reload(); } }}>
                  <label className="small" htmlFor="reg">Nova versão (mín. 50 caracteres)</label>
                  <textarea id="reg" className="textarea" value={reg} onChange={(e) => setReg(e.target.value)} minLength={50} />
                  <button className="btn btn-ghost btn-sm justify-self-start" disabled={reg.length < 50 || act.busy}>Publicar nova versão</button>
                </form>
              )}
            </div>
          </section>

          <section className="panel"><div className="panel-title">Histórico de estados</div><div className="table-wrap"><table className="table"><tbody>{data.stateHistory.map((h: any, i: number) => <tr key={i}><td>{fmtDate(h.created_at, true)}</td><td>{stateLabel(h.from_state)} → {stateLabel(h.to_state)}</td><td className="small">{h.reason}</td></tr>)}</tbody></table></div></section>
        </div>

        <div className="grid grid-cols-1 content-start gap-5">
          <section className="panel panel-pad">
            <dl className="kv"><dt>Modalidade</dt><dd>{c.kind}</dd><dt>Início</dt><dd>{fmtDate(c.startsAt, true)}</dd><dt>Fim</dt><dd>{fmtDate(c.endsAt, true)}</dd><dt>Apuração</dt><dd>{fmtDate(c.drawAt, true)}</dd><dt>Bilhetes</dt><dd className="tabular">{num(c.ticketsIssued)} / {num(c.maxTickets)}</dd><dt>Contemplados</dt><dd>{c.winnersCount}</dd><dt>Empresas</dt><dd>{data.partners.map((p: any) => `${p.trade_name}${p.role === "owner" ? " (responsável)" : ""}`).join(", ")}</dd></dl>
          </section>
          <section className="panel">
            <div className="panel-title">ComplianceGate</div>
            <div className="panel-pad grid gap-4">
              <div className="gate" data-ok={data.compliance.sandboxValidation.ok || undefined}><strong>Validação técnica do sandbox</strong>{data.compliance.sandboxValidation.ok ? <p className="small mt-1">Pronta para agendar e ativar no sandbox.</p> : <ul className="small mt-1 list-disc pl-4">{data.compliance.sandboxValidation.missing.map((m: string) => <li key={m}>{m}</li>)}</ul>}</div>
              <div className="gate gate-bad"><strong>Publicação real: bloqueada</strong><p className="small mt-1">{data.compliance.productionBlockedReason}</p></div>
              <ul className="grid gap-1">{data.compliance.items.map((it: any) => (
                <li key={it.item} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-sm" style={{ borderBottom: "1px solid var(--line)" }}>
                  <span>{it.label}</span>
                  <select aria-label={`Situação: ${it.label}`} className="select" style={{ height: 30, width: 140, fontSize: 12 }} value={it.status} onChange={async (e) => { if (await act.run(() => api(`/api/v1/campaigns/${id}/compliance`, { body: { item: it.item, status: e.target.value } }))) reload(); }}>
                    {Object.entries(CHECK_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </li>))}</ul>
              <p className="small">Marcar itens aqui documenta o processo; não habilita publicação — ela não existe nesta versão.</p>
              <span className="sr-only">{Object.keys(CHECK_TONE).join()}</span>
            </div>
          </section>
          <section className="panel"><div className="panel-title">Regras de emissão</div><div className="panel-pad grid gap-3">{data.rules.map((r: any) => <div key={r.rule_tag + r.tenant_id}><p className="text-sm font-medium">{r.rule_tag} <span className="small">v{r.version} · {r.source}</span></p><pre className="code mt-2">{JSON.stringify(r.config, null, 2)}</pre></div>)}</div></section>
        </div>
      </div>
      {act.node}
    </>
  );
}
