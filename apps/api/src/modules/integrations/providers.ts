/**
 * Providers SIMULADOS. Não existe nesta versão nenhum provider real (SGP, gateway, e-mail, WhatsApp, push).
 * Se um dia existirem, ficarão em outro módulo, atrás do ComplianceGate + autorização explícita.
 * Nenhum destes faz I/O de rede: tudo é processado em memória/banco local.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { PaymentEvent } from "@premiaclub/shared";

/** Bloqueio defensivo: qualquer tentativa de URL real é recusada (anti-SSRF / anti-vazamento). */
export function assertMockUrl(url: string) {
  if (!/^mock:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i.test(url)) throw new Error("Somente URLs mock:// são permitidas no sandbox.");
}

export interface PaymentProvider {
  readonly name: string;
  authorize(orderId: string, amountCents: number, scenario: "approve" | "decline" | "expire"): Promise<{ ok: boolean; ref: string; reason?: string }>;
  refund(orderId: string, amountCents: number): Promise<{ ok: true; ref: string }>;
}
/** MockPaymentProvider — não gera PIX, boleto, link de banco nem redirecionamento. */
export const MockPaymentProvider: PaymentProvider = {
  name: "MockPaymentProvider",
  async authorize(_orderId, _amount, scenario) {
    const ref = `mockpay_${randomUUID().slice(0, 18)}`;
    if (scenario === "approve") return { ok: true, ref };
    return { ok: false, ref, reason: scenario === "decline" ? "Recusado pelo emissor fictício" : "Pagamento fictício expirou" };
  },
  async refund() { return { ok: true, ref: `mockref_${randomUUID().slice(0, 18)}` }; },
};

export interface NotificationProvider { send(n: { channel: string; title: string; body: string }): Promise<{ deliveredExternally: false }> }
/** MockNotificationProvider — só grava na caixa de entrada simulada. delivered_externally é sempre 0 (CHECK no banco). */
export const MockNotificationProvider: NotificationProvider = { async send() { return { deliveredExternally: false }; } };

/** Assina um corpo como um parceiro faria (usado pelo Lab e pelos testes). */
export function signPartnerRequest(secret: string, body: string, ts = Math.floor(Date.now() / 1000)) {
  return { ts: String(ts), signature: createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex") };
}

/** MockSGPProvider — gera faturas e pagamentos FICTÍCIOS no formato interno do PremiaClub.
 *  Não reflete campos reais do SGP (que não foram consultados — ver docs/ACESSANET_INTEGRATION.md). */
export const MockSGPProvider = {
  buildPaidEvent(i: { invoiceId: string; customerId: string; contractId: string; dueDate: string; paidAt: Date | null; amountCents: number; partial?: boolean; clearedAt?: Date | null; seq?: string }): PaymentEvent {
    return {
      eventId: `evt_sbx_${i.invoiceId}_paid${i.seq ? "_" + i.seq : ""}`,
      externalCustomerId: i.customerId, externalContractId: i.contractId, externalInvoiceId: i.invoiceId,
      eventType: "invoice.paid", dueDate: i.dueDate,
      paidAt: i.paidAt ? i.paidAt.toISOString() : null,
      clearedAt: i.clearedAt ? i.clearedAt.toISOString() : null,
      amountInCents: i.amountCents, amountPaidInCents: i.partial ? Math.floor(i.amountCents / 2) : i.amountCents,
      status: i.partial ? "partial" : "paid",
    };
  },
  buildRefundEvent(i: { invoiceId: string; customerId: string; contractId: string; dueDate: string; amountCents: number }): PaymentEvent {
    return {
      eventId: `evt_sbx_${i.invoiceId}_refund`, externalCustomerId: i.customerId, externalContractId: i.contractId,
      externalInvoiceId: i.invoiceId, eventType: "invoice.refunded", dueDate: i.dueDate, amountInCents: i.amountCents, status: "refunded",
    };
  },
};

/** MockSSOProvider — esqueleto OIDC (Authorization Code + PKCE) apenas para preview local.
 *  Não emite tokens utilizáveis fora deste processo. */
export const MockSSOProvider = {
  issuer: "mock://central-do-assinante.sandbox",
  audience: "premiaclub-sandbox",
  allowedRedirects: ["http://127.0.0.1:4600/sso/callback"],
  validateAuthorizeRequest(q: { redirect_uri: string; code_challenge_method: string; code_challenge: string; state: string; nonce: string; scope: string }) {
    if (!this.allowedRedirects.includes(q.redirect_uri)) return "redirect_uri não autorizada";
    if (q.code_challenge_method !== "S256" || q.code_challenge.length < 43) return "PKCE S256 obrigatório";
    if (q.state.length < 16 || q.nonce.length < 16) return "state/nonce obrigatórios";
    if (!q.scope.split(" ").every((s) => ["openid", "premiaclub.tickets.read"].includes(s))) return "escopo não permitido";
    return null;
  },
};
