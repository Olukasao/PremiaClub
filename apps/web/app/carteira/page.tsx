"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { TicketCard, originLabel } from "@/components/TicketCard";
import { Empty, StateBadge, useAction, useLoad } from "@/components/admin/ui";
import { api, ApiError, brl, fmtDate, lucky } from "@/lib/api";

const ORDER_ST: Record<string, [string, string]> = { pending: ["Pendente", "warn"], approved: ["Aprovado", "ok"], declined: ["Recusado", "bad"], expired: ["Expirado", "bad"], refunded: ["Estornado", "bad"] };
const OrderStatus = ({ s }: { s: string }) => <span className="status" data-tone={ORDER_ST[s]?.[1]}>{ORDER_ST[s]?.[0] ?? s}</span>;

const view = (t: any) => ({ id: t.id, luckyNumber: t.lucky_number, campaign: t.campaign_title, partner: t.partner, origin: t.source, status: t.status, issuedAt: t.issued_at, verificationCode: t.verification_code, theme: t.visual_theme });

type Tab = "carteira" | "campanhas" | "historico" | "avisos" | "checkout" | "indique";

/** Indique um amigo: código do participante e o andamento das indicações. */
function Indique() {
  const r = useLoad<{ code: string; limitPerCampaign: number; items: { status: string; createdAt: string; campaign: string; luckyNumber: number | null }[] }>("/api/v1/me/referral");
  const [copied, setCopied] = useState(false);
  if (!r.data) return <div className="skeleton" style={{ height: 160 }} />;
  const ST: Record<string, [string, string]> = { pending: ["Aguardando confirmação", "warn"], confirmed: ["Confirmada", "ok"], rejected: ["Não confirmada", "bad"] };
  return (
    <div className="grid gap-6">
      <section className="panel panel-pad grid gap-3">
        <p className="small">Seu código de indicação</p>
        <div className="flex flex-wrap items-center gap-4"><b className="tabular" style={{ fontSize: "2rem", letterSpacing: ".12em", color: "var(--gold)" }}>{r.data.code}</b>
          <button className="btn btn-ghost btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(r.data!.code); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copiado" : "Copiar código"}</button></div>
        <p className="small">Quando um amigo vira cliente usando este código, você ganha 1 número extra na campanha aberta. Até {r.data.limitPerCampaign} indicações premiadas por campanha. <Link className="underline" href="/indique">Regras</Link></p>
      </section>
      <section className="panel"><div className="panel-title">Suas indicações</div>
        {r.data.items.length ? <div className="table-wrap"><table className="table"><tbody>{r.data.items.map((x, i) => <tr key={i}><td className="small">{fmtDate(x.createdAt, true)}</td><td>{x.campaign}</td><td><span className="status" data-tone={ST[x.status]?.[1]}>{ST[x.status]?.[0] ?? x.status}</span></td><td className="tabular font-semibold" style={{ color: "var(--gold)" }}>{x.luckyNumber != null ? lucky(x.luckyNumber) : ""}</td></tr>)}</tbody></table></div> : <p className="small panel-pad">Nenhuma indicação ainda.</p>}
      </section>
    </div>
  );
}

function NeedsParticipant() {
  return (
    <main className="wrap py-24">
      <h1 className="h2">Área do participante</h1>
      <p className="body mt-4">Você está como Super Admin. Para ver esta área como um participante sintético, escolha um no simulador de perfis.</p>
      <div className="mt-8 flex gap-3"><Link href="/admin/configuracoes" className="btn btn-gold">Abrir simulador</Link><Link href="/admin/participantes" className="btn btn-ghost">Escolher na lista de participantes</Link></div>
    </main>
  );
}

function Checkout({ campaigns, onDone }: { campaigns: any[]; onDone: () => void }) {
  const lab = campaigns.find((c) => c.kind === "SANDBOX_EXPERIMENT" && ["ACTIVE", "SANDBOX_TESTING"].includes(c.state));
  const orders = useLoad<any>("/api/v1/sandbox/orders");
  const act = useAction();
  const [qty, setQty] = useState(2);
  const [order, setOrder] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  if (!lab) return <Empty title="Nenhuma campanha experimental aberta">Gere o cenário no Lab para criar a campanha &quot;Lab de Bilhetes&quot;.</Empty>;
  const unit = orders.data?.unitPriceCents ?? 0;
  return (
    <div className="grid-3">
      <section className="panel panel-pad grid content-start gap-5">
        <div className="gate gate-bad"><strong>Laboratório de experiência — nada aqui é real</strong><p className="small mt-1">Saldo, preço e pagamento são fictícios (MockPaymentProvider). Não há PIX, boleto, cartão nem redirecionamento para banco. Isto não é venda de bilhetes.</p></div>
        <h2 className="h3">{lab.title}</h2>
        {!order ? <>
          <div className="field"><label htmlFor="q">Quantidade de bilhetes fictícios</label><div className="flex items-center gap-3"><button className="btn btn-ghost btn-sm" aria-label="Diminuir" onClick={() => setQty(Math.max(1, qty - 1))}>−</button><input id="q" className="input tabular text-center" style={{ width: 80 }} type="number" min={1} max={50} value={qty} onChange={(e) => setQty(Math.min(50, Math.max(1, +e.target.value)))} /><button className="btn btn-ghost btn-sm" aria-label="Aumentar" onClick={() => setQty(Math.min(50, qty + 1))}>+</button></div></div>
          <dl className="kv"><dt>Preço unitário</dt><dd className="tabular">{brl(unit)} (fictício, definido pelo servidor)</dd><dt>Total</dt><dd className="tabular font-semibold">{brl(unit * qty)} fictícios</dd></dl>
          <button className="btn btn-gold justify-self-start" disabled={act.busy} onClick={async () => { const r: any = await act.run(() => api("/api/v1/sandbox/orders", { body: { campaignId: lab.id, quantity: qty, idempotencyKey: `web-${crypto.randomUUID()}` } })); if (r) { setOrder(r.order); setResult(null); } }}>Revisar pedido</button>
        </> : <>
          <dl className="kv"><dt>Pedido</dt><dd className="font-mono text-xs">{order.id}</dd><dt>Quantidade</dt><dd>{order.quantity}</dd><dt>Total</dt><dd className="tabular">{brl(order.totalCents)} fictícios</dd><dt>Expira</dt><dd>{fmtDate(order.expiresAt, true)}</dd><dt>Status</dt><dd><OrderStatus s={result?.order.status ?? order.status} /></dd></dl>
          {!result ? <div className="grid gap-2"><p className="small">Escolha o resultado do pagamento simulado:</p><div className="flex flex-wrap gap-2">
            <button className="btn btn-gold btn-sm" disabled={act.busy} onClick={async () => setResult(await act.run(() => api(`/api/v1/sandbox/orders/${order.id}/pay`, { body: { scenario: "approve" } }), "Pagamento fictício aprovado.").then((r) => { onDone(); orders.reload(); return r; }))}>Aprovar</button>
            <button className="btn btn-ghost btn-sm" disabled={act.busy} onClick={async () => setResult(await act.run(() => api(`/api/v1/sandbox/orders/${order.id}/pay`, { body: { scenario: "decline" } })))}>Recusar</button>
            <button className="btn btn-ghost btn-sm" disabled={act.busy} onClick={async () => setResult(await act.run(() => api(`/api/v1/sandbox/orders/${order.id}/pay`, { body: { scenario: "expire" } })))}>Deixar expirar</button>
          </div></div> : <div className="grid gap-3">
            {result.tickets?.length > 0 ? <div><p className="text-sm">Bilhetes emitidos{result.order.status === "refunded" ? " (cancelados pelo estorno)" : ""}:</p><ul className="mt-2 flex flex-wrap gap-2">{result.tickets.map((t: any) => <li key={t.id} className="status tabular font-semibold" style={{ color: "var(--gold)", textDecoration: result.order.status === "refunded" ? "line-through" : undefined }}>{lucky(t.luckyNumber)}</li>)}</ul></div> : <p className="text-sm">{result.reason ?? "Nenhum bilhete emitido."}</p>}
            <div className="flex gap-2">{result.order.status === "approved" && <button className="btn btn-danger btn-sm" onClick={async () => { const r: any = await act.run(() => api(`/api/v1/sandbox/orders/${order.id}/refund`, { body: {} }), (x: any) => `Estorno fictício: ${x.cancelled} bilhete(s) cancelado(s).`); if (r) { setResult({ ...result, order: r.order }); onDone(); orders.reload(); } }}>Estornar</button>}<button className="btn btn-ghost btn-sm" onClick={() => { setOrder(null); setResult(null); }}>Novo pedido</button></div>
          </div>}
        </>}
      </section>
      <section className="panel"><div className="panel-title">Histórico de pedidos fictícios</div>{orders.data?.items.length ? <div className="table-wrap"><table className="table"><tbody>{orders.data.items.map((o: any) => <tr key={o.id}><td className="small">{fmtDate(o.createdAt, true)}</td><td>{o.quantity}×</td><td className="tabular">{brl(o.totalCents)}</td><td><OrderStatus s={o.status} /></td></tr>)}</tbody></table></div> : <p className="small panel-pad">Nenhum pedido ainda.</p>}</section>
      {act.node}
    </div>
  );
}

export default function Carteira() {
  const [tab, setTab] = useState<Tab>("carteira");
  useEffect(() => { if (new URLSearchParams(location.search).get("aba") === "indique") setTab("indique"); }, []);
  const [state, setState] = useState<"loading" | "ok" | "no-participant">("loading");
  const [ov, setOv] = useState<any>(null); const [tickets, setTickets] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>(null);
  const load = async () => {
    try { const [o, t] = await Promise.all([api("/api/v1/me/overview"), api<{ items: any[] }>("/api/v1/me/tickets")]); setOv(o); setTickets(t.items); setState("ok"); }
    catch (e) { if (e instanceof ApiError && e.status === 403) setState("no-participant"); }
  };
  useEffect(() => { load(); }, []);
  if (state === "no-participant") return <NeedsParticipant />;
  if (!ov) return <main className="wrap py-24"><div className="skeleton" style={{ height: 36, width: 300 }} /></main>;
  const tabs: [Tab, string][] = [["carteira", "Carteira"], ["campanhas", "Campanhas"], ["historico", "Histórico"], ["avisos", `Avisos (${ov.notifications.length})`], ["indique", "Indique um amigo"], ["checkout", "Lab de bilhetes"]];
  return (
    <>
      <header className="site-header is-scrolled"><div className="wrap flex h-16 items-center justify-between"><Logo /><div className="flex items-center gap-3"><span className="small hidden sm:inline">Participante sintético</span><Link href="/admin/configuracoes" className="btn btn-ghost btn-sm">Sair da simulação</Link></div></div></header>
      <main className="wrap pb-24 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div><p className="small">Olá,</p><h1 className="h2">{ov.participant.alias}</h1><p className="small mt-2">{ov.participant.city} · documento {ov.participant.docMasked} · {ov.partners.map((p: any) => p.trade_name).join(", ")}</p></div>
          <dl className="flex gap-10"><div><dt className="small">Números válidos</dt><dd className="m-0 text-3xl font-semibold tabular" style={{ color: "var(--gold)" }}>{ov.counts.valid}</dd></div><div><dt className="small">Campanhas</dt><dd className="m-0 text-3xl font-semibold tabular">{ov.counts.campaigns}</dd></div></dl>
        </div>
        <div className="pill-tabs mt-8" role="tablist" aria-label="Seções">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="mt-8" role="tabpanel">
          {tab === "carteira" && (tickets.length === 0 ? <Empty title="Nenhum número da sorte ainda">Quando uma fatura for paga em dia, o número aparece aqui.</Empty> : (
            <div className="grid gap-10">
              <div className="wallet-grid">{tickets.filter((t) => t.status === "valid").slice(0, 60).map((t) => <TicketCard key={t.id} t={view(t)} onOpen={async () => setDetail(await api(`/api/v1/me/tickets/${t.id}`))} />)}</div>
              {tickets.some((t) => t.status !== "valid") && <details className="wallet-cancelled"><summary>Bilhetes cancelados ({tickets.filter((t) => t.status !== "valid").length})</summary><p className="small mt-2">Cancelados por estorno ou cancelamento do pagamento. Não participam da apuração.</p>
                <div className="wallet-grid mt-6">{tickets.filter((t) => t.status !== "valid").slice(0, 60).map((t) => <TicketCard key={t.id} t={view(t)} onOpen={async () => setDetail(await api(`/api/v1/me/tickets/${t.id}`))} />)}</div></details>}
            </div>))}
          {tab === "campanhas" && <div className="shelf">{ov.campaigns.map((c: any) => <Link key={c.id} href={`/campanhas/${c.id}`} className="shelf-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><div><span className="h3">{c.title}</span><p className="small mt-1">{c.trade_name} · apuração {fmtDate(c.draw_at)}</p></div><StateBadge s={c.state} /></Link>)}</div>}
          {tab === "historico" && <div className="panel"><div className="table-wrap"><table className="table"><thead><tr><th>Número</th><th>Campanha</th><th>Origem</th><th>Emitido</th><th>Status</th></tr></thead><tbody>{tickets.map((t) => <tr key={t.id}><td className="tabular font-semibold" style={{ color: "var(--gold)" }}>{lucky(t.lucky_number)}</td><td>{t.campaign_title}</td><td>{originLabel(t.source)}</td><td>{fmtDate(t.issued_at, true)}</td><td><span className="status" data-tone={t.status === "valid" ? "ok" : "bad"}>{t.status === "valid" ? "Válido" : "Cancelado"}</span></td></tr>)}</tbody></table></div></div>}
          {tab === "avisos" && (ov.notifications.length ? <ul className="grid gap-3">{ov.notifications.map((n: any) => <li key={n.id} className="panel panel-pad"><div className="flex justify-between gap-4"><strong>{n.title}</strong><span className="small">{fmtDate(n.created_at, true)}</span></div><p className="body mt-1">{n.body}</p></li>)}</ul> : <Empty title="Sem avisos" />)}
          {tab === "checkout" && <Checkout campaigns={ov.campaigns} onDone={load} />}
          {tab === "indique" && <Indique />}
        </div>
        {detail && (
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dt" onClick={(e) => e.target === e.currentTarget && setDetail(null)} onKeyDown={(e) => e.key === "Escape" && setDetail(null)}>
            <div className="modal-card">
              <div className="flex items-start justify-between gap-4"><h2 id="dt" className="h3">Bilhete {lucky(detail.ticket.luckyNumber)}</h2><button className="btn btn-ghost btn-sm" autoFocus onClick={() => setDetail(null)}>Fechar</button></div>
              <dl className="kv mt-4"><dt>Campanha</dt><dd>{detail.ticket.campaign.title}</dd><dt>Parceiro</dt><dd>{detail.ticket.partner}</dd><dt>Origem</dt><dd>{originLabel(detail.ticket.source)}</dd><dt>Verificação</dt><dd className="font-mono">{detail.ticket.verificationCode}</dd><dt>ID interno</dt><dd className="font-mono text-xs break-all">{detail.ticket.id}</dd></dl>
              <h3 className="mt-6 text-sm font-medium">Histórico</h3>
              <ol className="partner-flow mt-2">{detail.events.map((e: any, i: number) => <li key={i}>{e.kind === "issued" ? "Emitido" : e.kind === "cancelled" ? "Cancelado" : e.kind} · {fmtDate(e.created_at, true)}</li>)}</ol>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
