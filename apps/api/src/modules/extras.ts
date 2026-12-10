import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError, isDup, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { token, uuid } from "../lib/crypto.js";
import { withTx } from "../db/pool.js";
import { requirePerm, type Actor } from "./auth.js";
import { TicketIssuanceEngine } from "./issuance.js";

/**
 * Recursos do site público e da carteira:
 * - Confira seu número: pelo código de verificação, sem login. Não devolve nada do participante.
 * - Prova do sorteio: lista congelada (só números, na ordem) + bytes sorteados, para o navegador refazer a conta.
 * - Ganhadores: depoimento e foto da entrega, só com autorização registrada (winner_stories).
 * - Indique um amigo: código do participante; o administrador confirma o contrato novo e o número extra sai pelo motor de emissão.
 */
const n = (x: unknown) => Number(x ?? 0);
const CODE_ALPH = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // o mesmo alfabeto do código de verificação dos bilhetes
const normCode = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "");
const REFERRAL_LIMIT_PER_CAMPAIGN = 5;

function participantOf(a: Actor | undefined): string {
  if (!a || !a.mfaVerified) throw new AppError(401, "unauthenticated", "Faça login.");
  if (a.role !== "PARTICIPANT" || !a.participantId) throw new AppError(403, "participant_view_required", "Ative o simulador como participante.");
  return a.participantId;
}

/** Foto: confere o tipo pelos primeiros bytes (não confia no que o navegador diz). */
function sniffImage(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

const StoryBody = z.object({
  consent: z.literal(true),
  consentNote: z.string().trim().min(5).max(200),
  quote: z.string().trim().max(400).nullable().optional(),
  deliveredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  photoBase64: z.string().max(2_900_000).nullable().optional(), // null apaga, ausente mantém
}).strict();

export function extraRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  /* --------------------------- Confira seu número --------------------------- */
  app.get("/api/v1/public/tickets/check", { config: { rate: "check" } }, async (req) => {
    const { code } = z.object({ code: z.string().max(40) }).parse(req.query);
    const c = normCode(code);
    if (c.length !== 12 || [...c].some((ch) => !CODE_ALPH.includes(ch))) throw new AppError(400, "bad_code", "O código tem 12 letras e números, como K7Q2-M9XA-3BHD.");
    const [r] = await db.query<any[]>(
      `SELECT t.lucky_number, t.status, t.issued_at, c.id cid, c.title, c.state, c.draw_at, c.kind,
              (SELECT dr.position FROM draws d JOIN draw_results dr ON dr.draw_id = d.id WHERE d.campaign_id = c.id AND dr.ticket_id = t.id) won_position
         FROM tickets t JOIN campaigns c ON c.id = t.campaign_id
        WHERE t.verification_code = ? AND c.state NOT IN ('DRAFT','ARCHIVED')`, [c]);
    if (!r[0]) return { found: false };
    const x = r[0];
    return {
      found: true,
      ticket: { luckyNumber: n(x.lucky_number), status: x.status, issuedAt: x.issued_at },
      campaign: { id: x.cid, title: x.title, state: x.state, drawAt: x.draw_at, experimental: x.kind === "SANDBOX_EXPERIMENT" },
      result: x.state === "DRAWN" ? { drawn: true, wonPosition: x.won_position == null ? null : n(x.won_position) } : { drawn: false, wonPosition: null },
    };
  });

  /* ----------------------------- Prova do sorteio ---------------------------- */
  app.get("/api/v1/public/draws/:campaignId/proof", async (req) => {
    const { campaignId } = z.object({ campaignId: z.string().uuid() }).parse(req.params);
    const [d] = await db.query<any[]>(
      `SELECT d.id, d.method, d.executed_at, s.id sid, s.canonical_sha256, s.entries_count, v.report_sha256, c.title
         FROM draws d JOIN draw_snapshots s ON s.id = d.snapshot_id JOIN campaigns c ON c.id = d.campaign_id
         JOIN verification_records v ON v.draw_id = d.id
        WHERE d.campaign_id = ? AND c.state = 'DRAWN'`, [campaignId]);
    if (!d[0]) throw notFound("Sorteio");
    const [entries] = await db.query<any[]>("SELECT lucky_number FROM draw_snapshot_entries WHERE snapshot_id=? ORDER BY ordinal", [d[0].sid]);
    const [picks] = await db.query<any[]>("SELECT position, lucky_number, random_bytes_hex FROM draw_results WHERE draw_id=? ORDER BY position", [d[0].id]);
    return {
      campaign: { id: campaignId, title: d[0].title }, algorithm: d[0].method, executedAt: d[0].executed_at,
      snapshot: { sha256: d[0].canonical_sha256, entries: n(d[0].entries_count) }, reportSha256: d[0].report_sha256,
      numbers: entries.map((e) => n(e.lucky_number)),
      picks: picks.map((p) => ({ position: n(p.position), luckyNumber: n(p.lucky_number), randomBytesHex: String(p.random_bytes_hex) })),
    };
  });

  /* ------------------------------- Ganhadores -------------------------------- */
  app.get("/api/v1/public/winner-stories", async () => {
    const [r] = await db.query<any[]>(
      `SELECT w.campaign_id, dr.position, s.quote, s.delivered_at, s.photo_token
         FROM winner_stories s JOIN winners w ON w.id = s.winner_id JOIN draw_results dr ON dr.id = w.draw_result_id`);
    return { items: r.map((x) => ({ campaignId: x.campaign_id, position: n(x.position), quote: x.quote, deliveredAt: x.delivered_at, photo: x.photo_token ? `/api/v1/public/winner-photos/${x.photo_token}` : null })) };
  });

  app.get("/api/v1/public/winner-photos/:token", async (req, reply) => {
    const { token: t } = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16}$/) }).parse(req.params);
    const [r] = await db.query<any[]>("SELECT photo, photo_mime FROM winner_stories WHERE photo_token=? AND photo IS NOT NULL", [t]);
    if (!r[0]) throw notFound("Foto");
    reply.header("content-type", r[0].photo_mime).header("cache-control", "public, max-age=300").header("x-content-type-options", "nosniff");
    return reply.send(r[0].photo);
  });

  app.get("/api/v1/winners", async (req) => {
    requirePerm(req, "winner.story");
    const [r] = await db.query<any[]>(
      `SELECT w.id, w.public_alias, c.title, dr.position, dr.lucky_number, p.name prize, d.executed_at,
              s.quote, s.delivered_at, s.consent_at, s.consent_note, s.photo_token
         FROM winners w JOIN campaigns c ON c.id = w.campaign_id JOIN draw_results dr ON dr.id = w.draw_result_id
         JOIN draws d ON d.id = dr.draw_id LEFT JOIN campaign_prizes p ON p.id = w.prize_id
         LEFT JOIN winner_stories s ON s.winner_id = w.id
        ORDER BY d.executed_at DESC, dr.position LIMIT 200`);
    return { items: r.map((x) => ({ id: x.id, alias: x.public_alias, campaign: x.title, position: n(x.position), luckyNumber: n(x.lucky_number), prize: x.prize, executedAt: x.executed_at,
      story: x.consent_at ? { quote: x.quote, deliveredAt: x.delivered_at, consentAt: x.consent_at, consentNote: x.consent_note, photo: x.photo_token ? `/api/v1/public/winner-photos/${x.photo_token}` : null } : null })) };
  });

  app.put("/api/v1/winners/:id/story", { bodyLimit: 3_200_000 }, async (req) => {
    const a = requirePerm(req, "winner.story");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = StoryBody.parse(req.body);
    let photo: { buf: Buffer; mime: string } | null | undefined;
    if (b.photoBase64 === null) photo = null;
    else if (b.photoBase64 !== undefined) {
      const buf = Buffer.from(b.photoBase64, "base64");
      if (buf.length > 2 * 1024 * 1024) throw new AppError(413, "photo_too_big", "A foto pode ter até 2 MB.");
      const mime = sniffImage(buf);
      if (!mime) throw new AppError(400, "bad_photo", "Use uma foto JPG, PNG ou WebP.");
      photo = { buf, mime };
    }
    return withTx(db, async (tx) => {
      const [w] = await tx.query<any[]>("SELECT w.id, w.campaign_id, c.tenant_id FROM winners w JOIN campaigns c ON c.id=w.campaign_id WHERE w.id=? FOR UPDATE", [id]);
      if (!w[0]) throw notFound("Ganhador");
      await tx.query(
        `INSERT INTO winner_stories (winner_id, quote, delivered_at, consent_at, consent_note, created_by) VALUES (?,?,?,CURRENT_TIMESTAMP(3),?,?)
         ON DUPLICATE KEY UPDATE quote=VALUES(quote), delivered_at=VALUES(delivered_at), consent_note=VALUES(consent_note)`,
        [id, b.quote || null, b.deliveredAt ?? null, b.consentNote, a.userId]);
      if (photo === null) await tx.query("UPDATE winner_stories SET photo=NULL, photo_mime=NULL, photo_token=NULL WHERE winner_id=?", [id]);
      else if (photo) await tx.query("UPDATE winner_stories SET photo=?, photo_mime=?, photo_token=? WHERE winner_id=?", [photo.buf, photo.mime, token(12), id]);
      await audit(tx, cfg.auditChainKey, { tenantId: w[0].tenant_id, actorId: a.userId, actorKind: "user", action: "winner.story_saved", targetType: "winner", targetId: id, detail: { quote: !!b.quote, photo: photo === undefined ? "kept" : photo ? "new" : "removed" } });
      return { ok: true };
    });
  });

  app.delete("/api/v1/winners/:id/story", async (req) => {
    const a = requirePerm(req, "winner.story");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const [r] = await db.query<any>("DELETE FROM winner_stories WHERE winner_id=?", [id]);
    if (!r.affectedRows) throw notFound("Depoimento");
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "winner.story_removed", targetType: "winner", targetId: id });
    return { ok: true };
  });

  /* ---------------------------- Indique um amigo ----------------------------- */
  app.get("/api/v1/me/referral", async (req) => {
    const pid = participantOf(req.actor);
    let [r] = await db.query<any[]>("SELECT code FROM referral_codes WHERE participant_id=?", [pid]);
    for (let i = 0; !r[0] && i < 5; i++) {
      const code = Array.from({ length: 8 }, () => CODE_ALPH[randomInt(CODE_ALPH.length)]).join("");
      try { await db.query("INSERT INTO referral_codes (participant_id, code) VALUES (?,?)", [pid, code]); } catch (e) { if (!isDup(e, "uq_referral_code") && !isDup(e, "PRIMARY")) throw e; }
      [r] = await db.query<any[]>("SELECT code FROM referral_codes WHERE participant_id=?", [pid]);
    }
    if (!r[0]) throw new AppError(503, "code_unavailable", "Tente de novo em instantes.");
    const [list] = await db.query<any[]>(
      `SELECT f.status, f.created_at, f.decided_at, c.title, t.lucky_number
         FROM referrals f JOIN campaigns c ON c.id=f.campaign_id LEFT JOIN tickets t ON t.id=f.ticket_id
        WHERE f.referrer_participant_id=? ORDER BY f.created_at DESC LIMIT 50`, [pid]);
    return { code: r[0].code, limitPerCampaign: REFERRAL_LIMIT_PER_CAMPAIGN, items: list.map((x) => ({ status: x.status, createdAt: x.created_at, decidedAt: x.decided_at, campaign: x.title, luckyNumber: x.lucky_number == null ? null : n(x.lucky_number) })) };
  });

  app.get("/api/v1/referrals", async (req) => {
    requirePerm(req, "referral.manage");
    const [r] = await db.query<any[]>(
      `SELECT f.id, f.status, f.referred_contract_ref, f.created_at, f.decided_at, c.title, p.public_alias, rc.code, t.lucky_number
         FROM referrals f JOIN campaigns c ON c.id=f.campaign_id JOIN participants p ON p.id=f.referrer_participant_id
         LEFT JOIN referral_codes rc ON rc.participant_id=p.id LEFT JOIN tickets t ON t.id=f.ticket_id
        ORDER BY f.created_at DESC LIMIT 200`);
    return { items: r.map((x) => ({ id: x.id, status: x.status, contractRef: x.referred_contract_ref, createdAt: x.created_at, decidedAt: x.decided_at, campaign: x.title, referrer: x.public_alias, code: x.code, luckyNumber: x.lucky_number == null ? null : n(x.lucky_number) })) };
  });

  app.post("/api/v1/referrals", async (req) => {
    const a = requirePerm(req, "referral.manage");
    const b = z.object({ code: z.string().max(20), contractRef: z.string().trim().regex(/^[A-Za-z0-9._-]{2,80}$/), campaignId: z.string().uuid() }).strict().parse(req.body);
    const code = normCode(b.code);
    const [rc] = await db.query<any[]>("SELECT participant_id FROM referral_codes WHERE code=?", [code]);
    if (!rc[0]) throw new AppError(404, "code_not_found", "Código de indicação não encontrado.");
    const [c] = await db.query<any[]>("SELECT id, tenant_id, state FROM campaigns WHERE id=?", [b.campaignId]);
    if (!c[0]) throw notFound("Campanha");
    if (c[0].state !== "ACTIVE") throw new AppError(409, "campaign_closed", "A campanha precisa estar com participações abertas.");
    const [link] = await db.query<any[]>("SELECT 1 FROM partner_customer_links WHERE tenant_id=? AND participant_id=?", [c[0].tenant_id, rc[0].participant_id]);
    if (!link[0]) throw new AppError(409, "not_customer", "Quem indicou não é cliente da empresa desta campanha.");
    const [own] = await db.query<any[]>("SELECT 1 FROM partner_customer_links WHERE tenant_id=? AND participant_id=? AND external_customer_id=?", [c[0].tenant_id, rc[0].participant_id, b.contractRef]);
    if (own[0]) throw new AppError(409, "self_referral", "O contrato é de quem indicou.");
    const id = uuid();
    try {
      await db.query("INSERT INTO referrals (id, tenant_id, campaign_id, referrer_participant_id, referred_contract_ref, created_by) VALUES (?,?,?,?,?,?)", [id, c[0].tenant_id, b.campaignId, rc[0].participant_id, b.contractRef, a.userId]);
    } catch (e) {
      if (isDup(e, "uq_referral_contract")) throw new AppError(409, "already_referred", "Este contrato já foi indicado por alguém.");
      throw e;
    }
    await audit(db, cfg.auditChainKey, { tenantId: c[0].tenant_id, actorId: a.userId, actorKind: "user", action: "referral.created", targetType: "referral", targetId: id });
    return { id, status: "pending" };
  });

  app.post("/api/v1/referrals/:id/decide", async (req) => {
    const a = requirePerm(req, "referral.manage");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { decision } = z.object({ decision: z.enum(["confirm", "reject"]) }).strict().parse(req.body);
    return withTx(db, async (tx) => {
      const [f] = await tx.query<any[]>("SELECT * FROM referrals WHERE id=? FOR UPDATE", [id]);
      const ref = f[0];
      if (!ref) throw notFound("Indicação");
      if (ref.status !== "pending") throw new AppError(409, "already_decided", "Esta indicação já foi decidida.");
      if (decision === "reject") {
        await tx.query("UPDATE referrals SET status='rejected', decided_by=?, decided_at=CURRENT_TIMESTAMP(3) WHERE id=?", [a.userId, id]);
        await audit(tx, cfg.auditChainKey, { tenantId: ref.tenant_id, actorId: a.userId, actorKind: "user", action: "referral.rejected", targetType: "referral", targetId: id });
        return { status: "rejected" };
      }
      const [[cnt]] = (await tx.query<any[]>("SELECT COUNT(*) k FROM referrals WHERE referrer_participant_id=? AND campaign_id=? AND status='confirmed'", [ref.referrer_participant_id, ref.campaign_id])) as any;
      if (n(cnt.k) >= REFERRAL_LIMIT_PER_CAMPAIGN) throw new AppError(409, "referral_limit", `Limite de ${REFERRAL_LIMIT_PER_CAMPAIGN} indicações premiadas por campanha.`);
      const res = await TicketIssuanceEngine.issue(tx, {
        campaignId: ref.campaign_id, tenantId: ref.tenant_id, participantId: ref.referrer_participant_id, source: "manual_grant", sourceRef: `referral_${id}`,
        ruleTag: "indicacao", count: 1, limits: { perParticipant: 10_000, perContract: 10_000 },
      });
      if (res.status === "limit_reached" || res.status === "campaign_closed") throw new AppError(409, res.status, res.reason);
      const t = res.tickets[0];
      await tx.query("UPDATE referrals SET status='confirmed', ticket_id=?, decided_by=?, decided_at=CURRENT_TIMESTAMP(3) WHERE id=?", [t?.id ?? null, a.userId, id]);
      await audit(tx, cfg.auditChainKey, { tenantId: ref.tenant_id, actorId: a.userId, actorKind: "user", action: "referral.confirmed", targetType: "referral", targetId: id, detail: { ticketId: t?.id ?? null } });
      return { status: "confirmed", luckyNumber: t?.luckyNumber ?? null };
    });
  });
}
