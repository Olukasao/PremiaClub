import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError, notFound } from "../lib/errors.js";
import type { Actor } from "./auth.js";

function me(a: Actor | undefined) {
  if (!a || !a.mfaVerified) throw new AppError(401, "unauthenticated", "Faça login.");
  if (a.role !== "PARTICIPANT" || !a.participantId) throw new AppError(403, "participant_view_required", "Ative o simulador como participante.");
  return a.participantId;
}

/** Área do participante. Tudo é filtrado pelo participante da sessão — nunca por id vindo do cliente. */
export function participantRoutes(app: FastifyInstance, db: Pool, _cfg: AppConfig) {
  app.get("/api/v1/me/overview", async (req) => {
    const pid = me(req.actor);
    const [p] = await db.query<any[]>("SELECT p.id, p.public_alias, p.city, pii.doc_masked FROM participants p LEFT JOIN participant_pii pii ON pii.participant_id=p.id WHERE p.id=?", [pid]);
    if (!p[0]) throw notFound("Participante");
    const [links] = await db.query<any[]>("SELECT t.trade_name, t.brand_color, t.slug FROM partner_customer_links l JOIN tenants t ON t.id=l.tenant_id WHERE l.participant_id=?", [pid]);
    const [[counts]] = (await db.query<any[]>("SELECT SUM(status='valid') valid, SUM(status='cancelled') cancelled, COUNT(DISTINCT campaign_id) campaigns FROM tickets WHERE participant_id=?", [pid])) as any;
    const [notif] = await db.query<any[]>("SELECT id, title, body, channel, created_at FROM notifications WHERE participant_id=? ORDER BY created_at DESC LIMIT 20", [pid]);
    const [camps] = await db.query<any[]>(
      `SELECT DISTINCT c.id, c.title, c.summary, c.state, c.draw_at, c.kind, c.visual_theme, t.trade_name
         FROM campaigns c JOIN tenants t ON t.id=c.tenant_id
         LEFT JOIN campaign_partners cp ON cp.campaign_id=c.id
         LEFT JOIN partner_customer_links l ON l.tenant_id=cp.tenant_id AND l.participant_id=?
        WHERE c.state IN ('ACTIVE','SANDBOX_TESTING','CLOSED','SNAPSHOT_LOCKED','DRAWN') AND (l.id IS NOT NULL OR c.kind IN ('FREE_PROMO','SANDBOX_EXPERIMENT','COLLECTIVE'))
        ORDER BY c.draw_at`, [pid]);
    return {
      participant: { alias: p[0].public_alias, city: p[0].city, docMasked: p[0].doc_masked, synthetic: true },
      partners: links, counts: { valid: Number(counts.valid ?? 0), cancelled: Number(counts.cancelled ?? 0), campaigns: Number(counts.campaigns ?? 0) },
      notifications: notif, campaigns: camps,
    };
  });

  app.get("/api/v1/me/tickets", async (req) => {
    const pid = me(req.actor);
    const q = z.object({ campaignId: z.string().uuid().optional() }).parse(req.query);
    const [t] = await db.query<any[]>(
      `SELECT t.id, t.lucky_number, t.status, t.source, t.issued_at, t.verification_code, t.external_contract_id,
              c.id campaign_id, c.title campaign_title, c.state campaign_state, c.draw_at, c.visual_theme, tn.trade_name partner
         FROM tickets t JOIN campaigns c ON c.id=t.campaign_id JOIN tenants tn ON tn.id=t.tenant_id
        WHERE t.participant_id=? ${q.campaignId ? "AND t.campaign_id=?" : ""} ORDER BY t.issued_at DESC LIMIT 300`,
      q.campaignId ? [pid, q.campaignId] : [pid]);
    return { items: t };
  });

  app.get("/api/v1/me/tickets/:id", async (req) => {
    const pid = me(req.actor);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const [t] = await db.query<any[]>(
      `SELECT t.*, c.title campaign_title, c.state campaign_state, c.draw_at, tn.trade_name partner FROM tickets t
         JOIN campaigns c ON c.id=t.campaign_id JOIN tenants tn ON tn.id=t.tenant_id WHERE t.id=? AND t.participant_id=?`, [id, pid]);
    if (!t[0]) throw notFound("Bilhete"); // bilhete de outra pessoa = 404 (anti-IDOR)
    const [ev] = await db.query<any[]>("SELECT kind, detail, created_at FROM ticket_events WHERE ticket_id=? ORDER BY id", [id]);
    const x = t[0];
    return {
      ticket: { id: x.id, luckyNumber: x.lucky_number, status: x.status, source: x.source, issuedAt: x.issued_at, verificationCode: x.verification_code,
        campaign: { id: x.campaign_id, title: x.campaign_title, state: x.campaign_state, drawAt: x.draw_at }, partner: x.partner,
        // QR interno: só o código de verificação, que não abre nada sem login e não contém dado pessoal.
        qrPayload: `PREMIACLUB-SBX:${x.verification_code}` },
      events: ev,
    };
  });
}
