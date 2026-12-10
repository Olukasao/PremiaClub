import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError, isDup, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { uuid } from "../lib/crypto.js";
import { withTx } from "../db/pool.js";
import { virtualNow } from "../lib/time.js";
import { MockPaymentProvider } from "./integrations/providers.js";
import { TicketIssuanceEngine } from "./issuance.js";
import type { Actor } from "./auth.js";

/**
 * Laboratório de aquisição FICTÍCIA de bilhetes.
 * - Só campanhas kind=SANDBOX_EXPERIMENT (não há caminho para outras).
 * - Preço unitário vem do servidor (system_settings), nunca do cliente; total tem CHECK no banco.
 * - Provider único: MockPaymentProvider. Não há PIX, boleto, cartão, SDK ou redirecionamento.
 * - Não é rifa paga: valores não existem; o módulo não tem chave de produção (ver COMPLIANCE.md).
 */
const CreateBody = z.object({ campaignId: z.string().uuid(), quantity: z.number().int().min(1).max(50), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/) }).strict();
const PayBody = z.object({ scenario: z.enum(["approve", "decline", "expire"]) }).strict();

function participantOf(a: Actor | undefined): { actor: Actor; participantId: string } {
  if (!a || !a.mfaVerified) throw new AppError(401, "unauthenticated", "Faça login.");
  if (a.role !== "PARTICIPANT" || !a.participantId) throw new AppError(403, "participant_view_required", "Use o simulador como participante para testar o checkout.");
  return { actor: a, participantId: a.participantId };
}

export function orderRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  app.post("/api/v1/sandbox/orders", async (req) => {
    const { actor, participantId } = participantOf(req.actor);
    const b = CreateBody.parse(req.body);
    const [c] = await db.query<any[]>("SELECT id, tenant_id, kind, state FROM campaigns WHERE id=?", [b.campaignId]);
    if (!c[0] || c[0].kind !== "SANDBOX_EXPERIMENT") throw notFound("Campanha experimental");
    if (!["ACTIVE", "SANDBOX_TESTING"].includes(c[0].state)) throw new AppError(409, "campaign_closed", "Campanha não aceita participações.");
    const [s] = await db.query<any[]>("SELECT value FROM system_settings WHERE setting_key='sandbox.unit_price_cents'");
    const unit = Number(typeof s[0].value === "string" ? JSON.parse(s[0].value) : s[0].value);
    const now = await virtualNow(db);
    const id = uuid();
    try {
      await db.query("INSERT INTO sandbox_orders (id, tenant_id, campaign_id, participant_id, idempotency_key, quantity, unit_price_cents, total_cents, expires_at) VALUES (?,?,?,?,?,?,?,?,?)",
        [id, c[0].tenant_id, b.campaignId, participantId, b.idempotencyKey, b.quantity, unit, unit * b.quantity, new Date(now.getTime() + 15 * 60_000)]);
    } catch (e) {
      if (!isDup(e, "uq_order_idem")) throw e;
      const [o] = await db.query<any[]>("SELECT * FROM sandbox_orders WHERE participant_id=? AND idempotency_key=?", [participantId, b.idempotencyKey]);
      if (o[0].campaign_id !== b.campaignId || o[0].quantity !== b.quantity) throw new AppError(409, "idempotency_conflict", "Chave de idempotência já usada com outro pedido.");
      return { order: dto(o[0]), duplicate: true };
    }
    await audit(db, cfg.auditChainKey, { tenantId: c[0].tenant_id, actorId: actor.userId, actorKind: "user", action: "sandbox_order.created", targetType: "sandbox_order", targetId: id, detail: { quantity: b.quantity } });
    const [o] = await db.query<any[]>("SELECT * FROM sandbox_orders WHERE id=?", [id]);
    return { order: dto(o[0]), duplicate: false };
  });

  app.post("/api/v1/sandbox/orders/:id/pay", async (req) => {
    const { actor, participantId } = participantOf(req.actor);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { scenario } = PayBody.parse(req.body);
    const now = await virtualNow(db);
    return withTx(db, async (tx) => {
      const [o] = await tx.query<any[]>("SELECT * FROM sandbox_orders WHERE id=? AND participant_id=? FOR UPDATE", [id, participantId]);
      const order = o[0];
      if (!order) throw notFound("Pedido"); // pedido de outro participante = 404 (anti-IDOR)
      if (order.status !== "pending") return { order: dto(order), tickets: await ticketsOf(tx, id), already: true };
      const expired = new Date(order.expires_at) <= now || scenario === "expire";
      const auth = expired ? { ok: false, ref: "mock_expired", reason: "Pagamento fictício expirou" } : await MockPaymentProvider.authorize(id, order.total_cents, scenario);
      if (!auth.ok) {
        const st = expired ? "expired" : "declined";
        await tx.query("UPDATE sandbox_orders SET status=? WHERE id=?", [st, id]);
        await tx.query("INSERT INTO sandbox_transactions (id, order_id, kind, amount_cents, provider_ref) VALUES (?,?,?,?,?)", [uuid(), id, expired ? "expire" : "decline", order.total_cents, auth.ref]);
        await audit(tx, cfg.auditChainKey, { tenantId: order.tenant_id, actorId: actor.userId, actorKind: "user", action: `sandbox_order.${st}`, targetType: "sandbox_order", targetId: id });
        return { order: { ...dto(order), status: st }, tickets: [], reason: auth.reason };
      }
      const res = await TicketIssuanceEngine.issue(tx, {
        campaignId: order.campaign_id, tenantId: order.tenant_id, participantId, source: "sandbox_order", sourceRef: id, ruleTag: "lab_checkout",
        count: order.quantity, limits: { perParticipant: 200, perContract: 200 },
      });
      if (res.status === "limit_reached" || res.status === "campaign_closed") {
        await tx.query("UPDATE sandbox_orders SET status='declined' WHERE id=?", [id]);
        return { order: { ...dto(order), status: "declined" }, tickets: [], reason: res.reason };
      }
      for (const t of res.tickets) await tx.query("INSERT IGNORE INTO sandbox_order_items (order_id, ticket_id) VALUES (?,?)", [id, t.id]);
      await tx.query("UPDATE sandbox_orders SET status='approved' WHERE id=?", [id]);
      await tx.query("INSERT INTO sandbox_transactions (id, order_id, kind, amount_cents, provider_ref) VALUES (?,?, 'authorize', ?, ?)", [uuid(), id, order.total_cents, auth.ref]);
      await audit(tx, cfg.auditChainKey, { tenantId: order.tenant_id, actorId: actor.userId, actorKind: "user", action: "sandbox_order.approved", targetType: "sandbox_order", targetId: id, detail: { tickets: res.tickets.length } });
      return { order: { ...dto(order), status: "approved" }, tickets: res.tickets };
    });
  });

  app.post("/api/v1/sandbox/orders/:id/refund", async (req) => {
    const { actor, participantId } = participantOf(req.actor);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return withTx(db, async (tx) => {
      const [o] = await tx.query<any[]>("SELECT * FROM sandbox_orders WHERE id=? AND participant_id=? FOR UPDATE", [id, participantId]);
      const order = o[0];
      if (!order) throw notFound("Pedido");
      if (order.status !== "approved") throw new AppError(409, "not_refundable", "Só pedidos aprovados podem ser estornados.");
      const r = await TicketIssuanceEngine.cancelBySource(tx, order.tenant_id, [id], "sandbox_refund");
      if (r.blocked) throw new AppError(409, "snapshot_locked", "A campanha já congelou o snapshot; estorno bloqueado.");
      const ref = await MockPaymentProvider.refund(id, order.total_cents);
      await tx.query("UPDATE sandbox_orders SET status='refunded' WHERE id=?", [id]);
      await tx.query("INSERT INTO sandbox_transactions (id, order_id, kind, amount_cents, provider_ref) VALUES (?,?, 'refund', ?, ?)", [uuid(), id, order.total_cents, ref.ref]);
      await tx.query("INSERT INTO sandbox_refunds (id, order_id, amount_cents, reason) VALUES (?,?,?, 'Estorno fictício solicitado no Lab')", [uuid(), id, order.total_cents]);
      await audit(tx, cfg.auditChainKey, { tenantId: order.tenant_id, actorId: actor.userId, actorKind: "user", action: "sandbox_order.refunded", targetType: "sandbox_order", targetId: id, detail: r });
      return { order: { ...dto(order), status: "refunded" }, cancelled: r.cancelled };
    });
  });

  app.get("/api/v1/sandbox/orders", async (req) => {
    const { participantId } = participantOf(req.actor);
    const [o] = await db.query<any[]>("SELECT o.*, c.title FROM sandbox_orders o JOIN campaigns c ON c.id=o.campaign_id WHERE o.participant_id=? ORDER BY o.created_at DESC LIMIT 50", [participantId]);
    const [s] = await db.query<any[]>("SELECT value FROM system_settings WHERE setting_key='sandbox.unit_price_cents'");
    return { items: o.map((x) => ({ ...dto(x), campaignTitle: x.title })), unitPriceCents: Number(typeof s[0].value === "string" ? JSON.parse(s[0].value) : s[0].value) };
  });
}

function dto(o: any) {
  return { id: o.id, campaignId: o.campaign_id, quantity: o.quantity, unitPriceCents: o.unit_price_cents, totalCents: o.total_cents, status: o.status, expiresAt: o.expires_at, createdAt: o.created_at, fictitious: true };
}
async function ticketsOf(tx: any, orderId: string) {
  const [t] = await tx.query("SELECT t.id, t.lucky_number luckyNumber, t.verification_code verificationCode FROM sandbox_order_items i JOIN tickets t ON t.id=i.ticket_id WHERE i.order_id=?", [orderId]);
  return t;
}
