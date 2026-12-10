"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SandboxNote } from "@/components/site/CampaignTicket";
import { PublicPage } from "@/components/site/SiteChrome";
import { api, ApiError, brl, fmtDate, lucky, num } from "@/lib/api";
import { usePublic, type PublicCampaign } from "@/lib/public";

/**
 * Comprar bilhetes (DEMONSTRAÇÃO). Usa o checkout fictício de /api/v1/sandbox/orders:
 * preço vem do servidor, pagamento é o MockPaymentProvider, nada sai da máquina.
 * Quem pode comprar: a conta do dono vendo o site como um participante do simulador.
 * Na rede do escritório (modo LAN) a página só mostra a oferta: a API de escrita não existe lá.
 */
type Shop = { items: PublicCampaign[]; unitPriceCents: number | null; maxPerOrder: number };
type Me = { authenticated: boolean; view?: { role: string; simulated: boolean } } | "lan" | null;
type Order = { id: string; quantity: number; totalCents: number; status: string; expiresAt: string };
type Result = { order: Order; tickets: { id: string; luckyNumber: number; verificationCode: string }[]; reason?: string };

const PACKS = [1, 5, 10, 20];

export default function Comprar() {
  const { data, error } = usePublic<Shop>("shop");
  const [me, setMe] = useState<Me>(null);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [qty, setQty] = useState(5);
  const [order, setOrder] = useState<Order | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/v1/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : "lan"))
      .then(setMe, () => setMe("lan"));
  }, []);

  const campaign = useMemo(() => data?.items.find((c) => c.id === campaignId) ?? data?.items[0] ?? null, [data, campaignId]);
  const unit = data?.unitPriceCents ?? 0;
  const max = data?.maxPerOrder ?? 50;
  const canBuy = me !== null && me !== "lan" && me.authenticated && me.view?.role === "PARTICIPANT";
  const step = result?.order.status === "approved" ? 3 : order ? 2 : 1;

  async function run<T>(fn: () => Promise<T>) {
    setErr(""); setBusy(true);
    try { return await fn(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Não foi possível concluir agora."); return null; } finally { setBusy(false); }
  }
  const review = () => run(async () => {
    if (!campaign) return;
    const r = await api<{ order: Order }>("/api/v1/sandbox/orders", { body: { campaignId: campaign.id, quantity: qty, idempotencyKey: `shop-${crypto.randomUUID()}` } });
    setOrder(r.order); setResult(null);
  });
  const pay = (scenario: "approve" | "decline") => run(async () => {
    if (!order) return;
    setResult(await api<Result>(`/api/v1/sandbox/orders/${order.id}/pay`, { body: { scenario } }));
  });
  const restart = () => { setOrder(null); setResult(null); setErr(""); };

  return (
    <PublicPage title="Comprar bilhetes" intro="Escolha quantos números quer, confira o pedido e pague. Os números saem na hora, com código de verificação, e entram no sorteio da campanha.">
      <section className="page-section">
        <div className="wrap grid gap-8">
          <SandboxNote><strong>Venda de demonstração.</strong> Preço e pagamento são fictícios: não há PIX, cartão, boleto nem cobrança de verdade. Vender números de sorteio exige autorização do governo, que o PremiaClub ainda não tem.</SandboxNote>
          {error && <p className="error-text">{error}</p>}
          {!data && !error && <div className="skeleton" style={{ height: 420, borderRadius: 18 }} />}
          {data && !campaign && <div className="panel panel-pad"><p className="body">Nenhuma campanha está vendendo bilhetes agora. Veja as <Link className="underline" href="/rifas">campanhas abertas</Link>, que dão números pela fatura paga em dia.</p></div>}
          {data && campaign && (
            <div className="shop">
              <div className="shop-main">
                {data.items.length > 1 && (
                  <div className="filter-row" role="group" aria-label="Campanha">
                    {data.items.map((c) => <button key={c.id} type="button" aria-pressed={c.id === campaign.id} disabled={!!order} onClick={() => setCampaignId(c.id)}>{c.title}</button>)}
                  </div>
                )}
                <article className="shop-offer">
                  <img src={campaign.mainPrize?.image ?? campaign.heroImage ?? "/prizes/ticket.svg"} alt="" width={120} height={120} />
                  <div className="min-w-0">
                    <h2 className="h3">{campaign.title}</h2>
                    <p className="small mt-2">{campaign.summary}</p>
                    <dl className="shop-facts">
                      {campaign.mainPrize && <div><dt>Prêmio</dt><dd>{campaign.mainPrize.name}</dd></div>}
                      <div><dt>Sorteio</dt><dd>{fmtDate(campaign.drawAt)}</dd></div>
                      <div><dt>Números já emitidos</dt><dd className="tabular">{num(campaign.ticketsIssued)}</dd></div>
                    </dl>
                  </div>
                </article>

                <fieldset className="shop-qty" disabled={!!order}>
                  <legend className="h3">Quantos números?</legend>
                  <div className="shop-packs">
                    {PACKS.map((p) => (
                      <button key={p} type="button" aria-pressed={qty === p} onClick={() => setQty(p)}>
                        <span className="shop-pack-n">{p}</span>
                        <span className="shop-pack-l">{p === 1 ? "número" : "números"}</span>
                        <span className="shop-pack-p tabular">{brl(unit * p)}</span>
                      </button>
                    ))}
                  </div>
                  <div className="shop-stepper">
                    <label htmlFor="qty">Outra quantidade</label>
                    <div>
                      <button type="button" aria-label="Um a menos" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
                      <input id="qty" className="input tabular" inputMode="numeric" value={qty} onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, "")); setQty(Math.min(max, Math.max(1, v || 1))); }} />
                      <button type="button" aria-label="Um a mais" onClick={() => setQty((q) => Math.min(max, q + 1))}>+</button>
                    </div>
                    <span className="small">Até {max} por pedido. Cada número tem a mesma chance.</span>
                  </div>
                </fieldset>
              </div>

              <aside className="shop-summary" aria-label="Seu pedido">
                <ol className="shop-steps">
                  {["Escolher", "Pagar", "Seus números"].map((s, i) => <li key={s} aria-current={step === i + 1 ? "step" : undefined} data-done={step > i + 1 || undefined}>{s}</li>)}
                </ol>

                {step < 3 && <>
                  <dl className="shop-lines">
                    <div><dt>{qty} × {brl(unit)}</dt><dd className="tabular">{brl(unit * qty)}</dd></div>
                    <div className="shop-total"><dt>Total</dt><dd className="tabular">{brl(order?.totalCents ?? unit * qty)}</dd></div>
                  </dl>
                  {result && result.order.status !== "approved" && <p className="gate gate-bad" role="alert">{result.reason ?? "Pagamento não aprovado."} Nenhum número foi emitido.</p>}
                  {err && <p className="error-text" role="alert">{err}</p>}
                  <BuyActions me={me} canBuy={canBuy} order={order} result={result} busy={busy} onReview={review} onPay={pay} onRestart={restart} />
                </>}

                {step === 3 && result && (
                  <div className="shop-done" role="status">
                    <p className="shop-done-title">Pagamento aprovado. Seus números:</p>
                    <ul className="shop-numbers">
                      {result.tickets.map((t, i) => <li key={t.id} style={{ "--i": i } as React.CSSProperties}><b className="tabular">{lucky(t.luckyNumber)}</b><span>{t.verificationCode}</span></li>)}
                    </ul>
                    <p className="small">Eles já estão na sua carteira e entram no sorteio de {fmtDate(campaign.drawAt)}.</p>
                    <div className="flex flex-wrap gap-2">
                      <Link href="/carteira" className="btn btn-gold btn-sm">Ver na carteira</Link>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={restart}>Comprar mais</button>
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )}
        </div>
      </section>
    </PublicPage>
  );
}

function BuyActions({ me, canBuy, order, result, busy, onReview, onPay, onRestart }: {
  me: Me; canBuy: boolean; order: Order | null; result: Result | null; busy: boolean;
  onReview: () => void; onPay: (s: "approve" | "decline") => void; onRestart: () => void;
}) {
  if (me === null) return <button className="btn btn-gold" disabled>Carregando…</button>;
  if (me === "lan") return <p className="small">A compra só funciona no computador do PremiaClub. Daqui da rede dá para ver a oferta.</p>;
  if (!me.authenticated) return <><Link href="/entrar" className="btn btn-gold">Entrar para comprar</Link><p className="small">Por enquanto só a conta do dono entra, vendo o site como um participante de teste.</p></>;
  if (!canBuy) return <><Link href="/admin/configuracoes" className="btn btn-gold">Escolher participante no simulador</Link><p className="small">Você está como administrador. Para comprar, veja o site como um participante.</p></>;
  if (!order) return <button className="btn btn-gold" disabled={busy} onClick={onReview}>{busy ? "Preparando…" : "Continuar para o pagamento"}</button>;
  if (result && result.order.status !== "approved") return <button className="btn btn-ghost" onClick={onRestart}>Fazer outro pedido</button>;
  return (
    <div className="grid gap-2">
      <button className="btn btn-gold" disabled={busy} onClick={() => onPay("approve")}>{busy ? "Pagando…" : `Pagar ${brl(order.totalCents)} (fictício)`}</button>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <button type="button" className="small underline" disabled={busy} onClick={() => onPay("decline")}>Simular pagamento recusado</button>
        <button type="button" className="small underline" disabled={busy} onClick={onRestart}>Mudar quantidade</button>
      </div>
      <p className="small">O pedido vale até {fmtDate(order.expiresAt, true)}.</p>
    </div>
  );
}
