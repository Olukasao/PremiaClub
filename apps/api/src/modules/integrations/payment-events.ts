import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "mysql2/promise";
import { EligibilityRuleSchema, PaymentEventSchema, type PaymentEvent } from "@premiaclub/shared";
import type { AppConfig } from "../../config.js";
import { AppError, isDup } from "../../lib/errors.js";
import { decrypt, safeEqualHex, sha256, hmac, uuid } from "../../lib/crypto.js";
import { audit } from "../../lib/audit.js";
import { withTx } from "../../db/pool.js";
import { localDate } from "../../lib/time.js";
import { RateLimiter } from "../../lib/rate-limit.js";
import { evaluateInvoice, countStreak } from "../eligibility.js";
import { TicketIssuanceEngine } from "../issuance.js";
import { AcessanetPartnerAdapter } from "./acessanet-adapter.js";
import { enqueue } from "../jobs.js";

export const SIGNATURE_TOLERANCE_S = 300;
const partnerLimiter = new RateLimiter(600, 200); // por chave: rajada 600, 200/s

/* --------------------------- Autenticação do parceiro --------------------------- */

export async function authenticatePartner(db: Pool, cfg: AppConfig, req: FastifyRequest & { rawBody?: string }, scope = "payment_events:write") {
  const key = String(req.headers["x-pc-key"] ?? "");
  const ts = String(req.headers["x-pc-timestamp"] ?? "");
  const sig = String(req.headers["x-pc-signature"] ?? "").toLowerCase();
  const fail = async (why: string, tenantId: string | null = null) => {
    await db.query("INSERT INTO integration_events (tenant_id, direction, kind, outcome, http_status, detail) VALUES (?, 'inbound', 'payment_event', 'rejected', 401, ?)", [tenantId, JSON.stringify({ why })]);
    return new AppError(401, "invalid_signature", "Requisição não autenticada.");
  };
  // A assinatura tem de cobrir o corpo exato: só JSON, e sem corpo bruto não há o que verificar (achado A7).
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) throw new AppError(415, "unsupported_media_type", "Envie application/json.");
  if (typeof req.rawBody !== "string" || !req.rawBody.length) throw await fail("body");
  if (!/^pk_sbx_[A-Za-z0-9_-]{16,64}$/.test(key) || !/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) throw await fail("headers");
  if (!partnerLimiter.take(sha256(key))) throw new AppError(429, "rate_limited", "Limite de requisições excedido.");
  const [r] = await db.query<any[]>("SELECT * FROM partner_api_keys WHERE key_hash = ? AND revoked_at IS NULL", [sha256(key)]);
  const k = r[0];
  if (!k) throw await fail("key");
  const scopes: string[] = typeof k.scopes === "string" ? JSON.parse(k.scopes) : k.scopes;
  if (!scopes.includes(scope)) throw await fail("scope", k.tenant_id);
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > SIGNATURE_TOLERANCE_S) throw await fail("timestamp", k.tenant_id);
  const expected = hmac(decrypt(cfg.dataKey, k.hmac_secret_enc), `${ts}.${req.rawBody}`);
  if (!safeEqualHex(expected, sig)) throw await fail("signature", k.tenant_id);
  try {
    await db.query("INSERT INTO replay_guard (tenant_id, signature) VALUES (?, ?)", [k.tenant_id, sig]);
  } catch (e) {
    if (isDup(e)) throw new AppError(409, "replay", "Requisição repetida (replay) recusada.");
    throw e;
  }
  db.query("UPDATE partner_api_keys SET last_used_at = NOW(3) WHERE id = ?", [k.id]).catch(() => {});
  return { tenantId: k.tenant_id as string, keyId: k.id as string };
}

/* --------------------------- Ingestão (idempotente) --------------------------- */

export async function ingestPaymentEvent(db: Pool, cfg: AppConfig, tenantId: string, raw: PaymentEvent, actorKind: "integration" | "system" = "integration") {
  const e = AcessanetPartnerAdapter.toInternal(PaymentEventSchema.parse(raw));
  const payloadSha = sha256(JSON.stringify(e));
  const id = uuid();
  try {
    await withTx(db, async (tx) => {
      await tx.query(
        `INSERT INTO payment_events (id, tenant_id, external_event_id, external_customer_id, external_contract_id, external_invoice_id,
           event_type, status, due_date, paid_at, cleared_at, amount_cents, amount_paid_cents, payload_sha256)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, tenantId, e.eventId, e.externalCustomerId, e.externalContractId, e.externalInvoiceId, e.eventType, e.status, e.dueDate,
          e.paidAt ? new Date(e.paidAt) : null, e.clearedAt ? new Date(e.clearedAt) : null, e.amountInCents, e.amountPaidInCents ?? null, payloadSha],
      );
      await enqueue(tx, { kind: "payment_event.process", tenantId, payload: { paymentEventId: id }, dedupeKey: `pe:${id}` });
      await audit(tx, cfg.auditChainKey, { tenantId, actorKind, action: "payment_event.received", targetType: "payment_event", targetId: id, detail: { type: e.eventType, status: e.status } });
    });
    return { id, duplicate: false };
  } catch (err) {
    if (!isDup(err, "uq_pe_event")) throw err;
    const [r] = await db.query<any[]>("SELECT id, payload_sha256 FROM payment_events WHERE tenant_id = ? AND external_event_id = ?", [tenantId, e.eventId]);
    if (r[0].payload_sha256 !== payloadSha) throw new AppError(409, "event_conflict", "eventId já recebido com conteúdo diferente.");
    return { id: r[0].id as string, duplicate: true };
  }
}

/* --------------------------- Processamento --------------------------- */

export type ProcessSummary = { status: "processed" | "already" | "skipped"; issued: number; cancelled: number; decisions: { campaignId: string; decision: string; reason: string }[] };

export async function processPaymentEvent(db: Pool, cfg: AppConfig, paymentEventId: string): Promise<ProcessSummary> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withTx(db, (tx) => processInTx(tx, cfg, paymentEventId));
    } catch (e) {
      if (isDup(e, "uq_ticket_source") && attempt < 3) continue; // outro worker emitiu ao mesmo tempo → repetir vê "duplicate"
      throw e;
    }
  }
}

async function processInTx(tx: import("mysql2/promise").PoolConnection, cfg: AppConfig, id: string): Promise<ProcessSummary> {
  const [pe] = await tx.query<any[]>("SELECT * FROM payment_events WHERE id = ? FOR UPDATE", [id]);
  const ev = pe[0];
  if (!ev) throw new AppError(404, "not_found", "Evento não encontrado.");
  if (ev.processing === "processed") return { status: "already", issued: 0, cancelled: 0, decisions: [] };
  const summary: ProcessSummary = { status: "processed", issued: 0, cancelled: 0, decisions: [] };
  const tenantId: string = ev.tenant_id;

  const [link] = await tx.query<any[]>("SELECT participant_id FROM partner_customer_links WHERE tenant_id = ? AND external_customer_id = ?", [tenantId, ev.external_customer_id]);
  const participantId: string | null = link[0]?.participant_id ?? null;

  // Estorno / cancelamento: cancela bilhetes originados por pagamentos desta fatura.
  if (ev.event_type === "invoice.refunded" || ev.event_type === "invoice.cancelled") {
    const [orig] = await tx.query<any[]>("SELECT id FROM payment_events WHERE tenant_id = ? AND external_invoice_id = ? AND event_type = 'invoice.paid'", [tenantId, ev.external_invoice_id]);
    const r = await TicketIssuanceEngine.cancelBySource(tx, tenantId, orig.map((o) => o.id), ev.event_type);
    summary.cancelled = r.cancelled;
    if (r.blocked) {
      await tx.query("INSERT INTO security_events (kind, severity, tenant_id, detail) VALUES ('refund_after_snapshot','high',?,?)", [tenantId, JSON.stringify({ paymentEventId: id, blocked: r.blocked })]);
    }
    await tx.query("UPDATE payment_events SET processing='processed', processed_at=NOW(3), attempts=attempts+1 WHERE id=?", [id]);
    await audit(tx, cfg.auditChainKey, { tenantId, actorKind: "worker", action: "ticket.cancelled_by_refund", targetType: "payment_event", targetId: id, detail: r });
    return summary;
  }

  const [camps] = await tx.query<any[]>(
    `SELECT c.id, c.state, c.starts_at, c.ends_at, cr.rule_tag, cr.config
       FROM campaigns c
       JOIN campaign_partners cp ON cp.campaign_id = c.id AND cp.tenant_id = ? AND cp.can_issue = 1
       JOIN campaign_rules cr ON cr.campaign_id = c.id AND cr.tenant_id = ? AND cr.source = 'partner_payment' AND cr.active = 1
      WHERE c.state IN ('ACTIVE','SANDBOX_TESTING')`,
    [tenantId, tenantId],
  );

  // Uma fatura gera bilhetes uma vez só, e nunca depois de estornada/cancelada (achado A10):
  // outro invoice.paid já processado para a mesma fatura, ou estorno que chegou antes do pagamento.
  const [prior] = await tx.query<any[]>(
    `SELECT event_type FROM payment_events WHERE tenant_id = ? AND external_invoice_id = ? AND id <> ?
        AND (event_type IN ('invoice.refunded','invoice.cancelled') OR (event_type = 'invoice.paid' AND processing = 'processed'
             AND EXISTS (SELECT 1 FROM tickets tk WHERE tk.tenant_id = payment_events.tenant_id AND tk.source = 'partner_payment' AND tk.source_ref = payment_events.id))) LIMIT 1`,
    [tenantId, ev.external_invoice_id, id],
  );
  if (prior.length) {
    const why = prior[0].event_type === "invoice.paid" ? "fatura já gerou bilhetes em outro evento" : "fatura estornada ou cancelada antes do pagamento chegar";
    for (const c of camps) summary.decisions.push({ campaignId: c.id, decision: "ineligible", reason: why });
  } else if (!participantId) {
    for (const c of camps) summary.decisions.push({ campaignId: c.id, decision: "ineligible", reason: "cliente sem vínculo com participante" });
  } else if (camps.length) {
    // Histórico para bônus de sequência (meses anteriores pagos em dia, mesmo contrato)
    const [hist] = await tx.query<any[]>(
      `SELECT due_date, paid_at, status FROM payment_events
        WHERE tenant_id = ? AND external_contract_id = ? AND event_type = 'invoice.paid' AND due_date < ? ORDER BY due_date DESC LIMIT 24`,
      [tenantId, ev.external_contract_id, ev.due_date],
    );
    const dueIso = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
    const history = hist.map((h) => ({ dueDate: dueIso(h.due_date), onTime: h.status === "paid" && !!h.paid_at && localDate(new Date(h.paid_at)) <= dueIso(h.due_date) }));
    const dueDate = dueIso(ev.due_date);
    const streak = countStreak(dueDate, history);

    for (const c of camps) {
      const rule = EligibilityRuleSchema.parse(typeof c.config === "string" ? JSON.parse(c.config) : c.config);
      let decision = evaluateInvoice({
        eventType: ev.event_type, status: ev.status, dueDate, paidAt: ev.paid_at ? new Date(ev.paid_at) : null,
        clearedAt: ev.cleared_at ? new Date(ev.cleared_at) : null, amountCents: ev.amount_cents, amountPaidCents: ev.amount_paid_cents,
        externalContractId: ev.external_contract_id,
      }, rule, streak);
      const paidAt = ev.paid_at ? new Date(ev.paid_at) : null;
      if (decision.eligible && paidAt && c.starts_at && paidAt < new Date(c.starts_at)) decision = { eligible: false, reason: "pago antes do período da campanha", paidLocalDate: decision.paidLocalDate };
      if (decision.eligible && paidAt && c.ends_at && paidAt > new Date(c.ends_at)) decision = { eligible: false, reason: "pago após o período da campanha", paidLocalDate: decision.paidLocalDate };

      let dec: string = decision.eligible ? "eligible" : "ineligible";
      let reason = decision.reason;
      let granted = 0;
      if (decision.eligible) {
        const res = await TicketIssuanceEngine.issue(tx, {
          campaignId: c.id, tenantId, participantId, source: "partner_payment", sourceRef: id, ruleTag: c.rule_tag,
          count: decision.tickets, externalContractId: ev.external_contract_id,
          limits: { perParticipant: rule.maxTicketsPerCustomer, perContract: rule.maxTicketsPerContract },
        });
        if (res.status === "issued") {
          granted = res.tickets.length; summary.issued += granted;
          const nums = res.tickets.map((t) => String(t.luckyNumber).padStart(6, "0")).join(", ");
          await tx.query("INSERT INTO notifications (id, tenant_id, participant_id, channel, title, body) VALUES (?,?,?,'inbox_mock',?,?)",
            [uuid(), tenantId, participantId, "Você recebeu um número da sorte", `Fatura paga em dia. Número(s): ${nums}. (Sandbox — sem validade comercial)`]);
        } else if (res.status === "duplicate") { dec = "duplicate"; reason = "bilhetes já emitidos para este evento"; }
        else if (res.status === "limit_reached") { dec = "limit_reached"; reason = res.reason; }
        else { dec = "campaign_closed"; reason = res.reason; }
      }
      await tx.query(
        "INSERT INTO eligibility_events (tenant_id, campaign_id, payment_event_id, participant_id, decision, reason, tickets_granted) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id = id",
        [tenantId, c.id, id, participantId, dec, reason.slice(0, 200), granted],
      );
      summary.decisions.push({ campaignId: c.id, decision: dec, reason });
    }
  }
  await tx.query("UPDATE payment_events SET processing='processed', processed_at=NOW(3), attempts=attempts+1 WHERE id=?", [id]);
  if (summary.issued > 0)
    await audit(tx, cfg.auditChainKey, { tenantId, actorKind: "worker", action: "ticket.issued", targetType: "payment_event", targetId: id, detail: { count: summary.issued } });
  return summary;
}

/* --------------------------- Rota HTTP --------------------------- */

export function paymentEventRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  app.post("/api/v1/integrations/partners/payment-events", { bodyLimit: 16 * 1024, config: { csrfExempt: true } }, async (req, reply) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any);
    // O corpo NÃO pode escolher o tenant: o schema é .strict() e qualquer campo extra (tenantId etc.) é recusado.
    const parsed = PaymentEventSchema.safeParse(req.body);
    if (!parsed.success) {
      await db.query("INSERT INTO integration_events (tenant_id, direction, kind, outcome, http_status) VALUES (?, 'inbound', 'payment_event', 'invalid_schema', 422)", [tenantId]);
      throw new AppError(422, "invalid_payload", "Payload inválido.");
    }
    const r = await ingestPaymentEvent(db, cfg, tenantId, parsed.data);
    await db.query("INSERT INTO integration_events (tenant_id, direction, kind, outcome, http_status) VALUES (?, 'inbound', 'payment_event', ?, 202)", [tenantId, r.duplicate ? "duplicate" : "accepted"]);
    reply.code(202);
    return { id: r.id, duplicate: r.duplicate, sandbox: true };
  });
}
