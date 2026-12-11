import type { FastifyInstance } from "fastify";
import type { Pool, PoolConnection } from "mysql2/promise";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { AppError, isDup } from "../../lib/errors.js";
import { uuid } from "../../lib/crypto.js";
import { audit } from "../../lib/audit.js";
import { withTx } from "../../db/pool.js";
import { TicketIssuanceEngine } from "../issuance.js";
import { authenticatePartner } from "./payment-events.js";
import { upsertPartnerCustomer } from "./partner-customers.js";

/**
 * Missões do parceiro (teste local da Acessanet, 11/12/2026).
 *
 * O parceiro decide quais missões existem e quando uma foi cumprida (seguir no Instagram, avaliar no Google,
 * quitar a conta, indicar um amigo). Aqui fica só o registro por cliente e a emissão dos números:
 *  - uma linha por (empresa, cliente, missão), UNIQUE: a mesma missão nunca paga duas vezes;
 *  - "start" marca a missão como pendente (ex.: abriu o link do Instagram, ou tinha conta em atraso);
 *  - "complete" emite os números na campanha aberta da empresa, dentro de uma transação com a linha travada;
 *  - "referral" confirma uma indicação pelo código de quem indicou (um contrato novo vale uma indicação só).
 * Todas exigem a assinatura HMAC do parceiro com o escopo missions:write, e só enxergam a empresa da chave.
 */
const SCOPE = "missions:write";
const CODE_ALPH = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const MISSION_REFERRAL_LIMIT = 10; // indicações premiadas por cliente em cada campanha

const extId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/);
const nonce = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional();
const missionKey = z.string().regex(/^[a-z0-9][a-z0-9:_-]{1,63}$/);
const ListBody = z.object({ externalCustomerId: extId, nonce }).strict();
const StartBody = z.object({ externalCustomerId: extId, missionKey, nonce }).strict();
const CompleteBody = z.object({
  externalCustomerId: extId, missionKey, nonce,
  tickets: z.number().int().min(1).max(5),
  requirePending: z.boolean().default(false),
  minPendingSeconds: z.number().int().min(0).max(3600).default(0),
}).strict();
const ReferralBody = z.object({
  referralCode: z.string().regex(/^[A-Za-z0-9-]{8,12}$/),
  contractRef: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/),
  referredCustomerId: extId.optional(),
  leadRef: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/).optional(),
  tickets: z.number().int().min(1).max(5),
  nonce,
}).strict();
const StatsBody = z.object({ nonce }).strict();

async function participantOf(db: Pool | PoolConnection, tenantId: string, ext: string): Promise<string | null> {
  const [r] = await db.query<any[]>("SELECT participant_id FROM partner_customer_links WHERE tenant_id = ? AND external_customer_id = ?", [tenantId, ext]);
  return r[0]?.participant_id ?? null;
}

async function ensureParticipant(db: Pool, cfg: AppConfig, tenantId: string, ext: string) {
  await upsertPartnerCustomer(db, cfg, tenantId, ext);
  const pid = await participantOf(db, tenantId, ext);
  if (!pid) throw new AppError(503, "customer_unavailable", "Tente de novo em instantes.");
  return pid;
}

async function referralCode(db: Pool, participantId: string) {
  let [r] = await db.query<any[]>("SELECT code FROM referral_codes WHERE participant_id = ?", [participantId]);
  for (let i = 0; !r[0] && i < 5; i++) {
    const code = Array.from({ length: 8 }, () => CODE_ALPH[randomInt(CODE_ALPH.length)]).join("");
    try { await db.query("INSERT INTO referral_codes (participant_id, code) VALUES (?,?)", [participantId, code]); } catch (e) { if (!isDup(e, "uq_referral_code") && !isDup(e, "PRIMARY")) throw e; }
    [r] = await db.query<any[]>("SELECT code FROM referral_codes WHERE participant_id = ?", [participantId]);
  }
  return (r[0]?.code as string | undefined) ?? null;
}

async function listMissions(db: Pool, tenantId: string, participantId: string) {
  const [m] = await db.query<any[]>(
    `SELECT m.mission_key, m.status, m.tickets_granted, m.created_at, m.completed_at,
            (SELECT GROUP_CONCAT(t.lucky_number ORDER BY t.lucky_number) FROM tickets t WHERE t.source = 'partner_mission' AND t.source_ref = m.id AND t.status = 'valid') AS numbers
       FROM participant_missions m WHERE m.tenant_id = ? AND m.participant_id = ? ORDER BY m.created_at`,
    [tenantId, participantId],
  );
  return m.map((x) => ({
    key: x.mission_key as string, status: x.status as "pending" | "done", tickets: Number(x.tickets_granted),
    startedAt: x.created_at, completedAt: x.completed_at,
    luckyNumbers: x.numbers ? String(x.numbers).split(",").map(Number) : [],
  }));
}

/** Campanha que recebe os números das missões: a aberta da empresa que sorteia primeiro. */
async function openCampaign(tx: PoolConnection, tenantId: string) {
  const [c] = await tx.query<any[]>(
    `SELECT c.id FROM campaigns c JOIN campaign_partners cp ON cp.campaign_id = c.id AND cp.tenant_id = ? AND cp.can_issue = 1
      WHERE c.state = 'ACTIVE' AND c.kind <> 'SANDBOX_EXPERIMENT' ORDER BY c.draw_at LIMIT 1`, [tenantId]);
  if (!c[0]) throw new AppError(409, "no_campaign", "Nenhuma campanha aberta agora.");
  return c[0].id as string;
}

async function completeMission(db: Pool, cfg: AppConfig, tenantId: string, participantId: string, b: { missionKey: string; tickets: number; requirePending: boolean; minPendingSeconds: number }) {
  return withTx(db, async (tx) => {
    if (!b.requirePending) await tx.query("INSERT IGNORE INTO participant_missions (id, tenant_id, participant_id, mission_key) VALUES (?,?,?,?)", [uuid(), tenantId, participantId, b.missionKey]);
    const [r] = await tx.query<any[]>(
      "SELECT id, status, TIMESTAMPDIFF(SECOND, created_at, CURRENT_TIMESTAMP(3)) AS age FROM participant_missions WHERE tenant_id = ? AND participant_id = ? AND mission_key = ? FOR UPDATE",
      [tenantId, participantId, b.missionKey]);
    const row = r[0];
    if (!row) throw new AppError(409, "not_started", "Esta missão ainda não foi iniciada.");
    if (row.status === "done") return { status: "duplicate" as const };
    if (b.requirePending && Number(row.age) < b.minPendingSeconds) throw new AppError(409, "too_soon", "Conclua a missão e tente de novo em alguns segundos.");
    const campaignId = await openCampaign(tx, tenantId);
    const res = await TicketIssuanceEngine.issue(tx, {
      campaignId, tenantId, participantId, source: "partner_mission", sourceRef: row.id, ruleTag: "missao",
      count: b.tickets, limits: { perParticipant: 10_000, perContract: 10_000 },
    });
    if (res.status === "limit_reached" || res.status === "campaign_closed") throw new AppError(409, res.status, res.reason);
    await tx.query("UPDATE participant_missions SET status = 'done', campaign_id = ?, tickets_granted = ?, completed_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [campaignId, res.tickets.length, row.id]);
    await audit(tx, cfg.auditChainKey, { tenantId, actorKind: "integration", action: "mission.completed", targetType: "participant", targetId: participantId, detail: { mission: b.missionKey, tickets: res.tickets.length } });
    return { status: "issued" as const, luckyNumbers: res.tickets.map((t) => t.luckyNumber) };
  });
}

export function partnerMissionRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  const opts = { bodyLimit: 4 * 1024, config: { csrfExempt: true } };

  app.post("/api/v1/integrations/partners/missions", opts, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, SCOPE);
    const b = ListBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_mission", "Pedido inválido.");
    const pid = await ensureParticipant(db, cfg, tenantId, b.data.externalCustomerId);
    return { items: await listMissions(db, tenantId, pid), referralCode: await referralCode(db, pid) };
  });

  app.post("/api/v1/integrations/partners/missions/start", opts, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, SCOPE);
    const b = StartBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_mission", "Pedido inválido.");
    const pid = await ensureParticipant(db, cfg, tenantId, b.data.externalCustomerId);
    await db.query("INSERT IGNORE INTO participant_missions (id, tenant_id, participant_id, mission_key) VALUES (?,?,?,?)", [uuid(), tenantId, pid, b.data.missionKey]);
    return { items: await listMissions(db, tenantId, pid) };
  });

  app.post("/api/v1/integrations/partners/missions/complete", opts, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, SCOPE);
    const b = CompleteBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_mission", "Pedido inválido.");
    if (b.data.missionKey.startsWith("indicacao:")) throw new AppError(400, "invalid_mission", "Indicação usa a rota própria.");
    const pid = await ensureParticipant(db, cfg, tenantId, b.data.externalCustomerId);
    return completeMission(db, cfg, tenantId, pid, b.data);
  });

  app.post("/api/v1/integrations/partners/missions/referral", opts, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, SCOPE);
    const b = ReferralBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_referral", "Indicação inválida.");
    const code = b.data.referralCode.toUpperCase().replace(/[^0-9A-Z]/g, "");
    const [rc] = await db.query<any[]>(
      `SELECT rc.participant_id FROM referral_codes rc JOIN partner_customer_links l ON l.participant_id = rc.participant_id AND l.tenant_id = ? WHERE rc.code = ?`, [tenantId, code]);
    const referrer: string | undefined = rc[0]?.participant_id;
    if (!referrer) throw new AppError(404, "code_not_found", "Código de indicação não encontrado.");
    if (b.data.referredCustomerId && (await participantOf(db, tenantId, b.data.referredCustomerId)) === referrer)
      throw new AppError(409, "self_referral", "O contrato novo é de quem indicou.");
    const missionKey = `indicacao:${b.data.contractRef}`;
    const [done] = await db.query<any[]>("SELECT COUNT(*) k FROM participant_missions WHERE tenant_id = ? AND participant_id = ? AND mission_key LIKE 'indicacao:%' AND status = 'done'", [tenantId, referrer]);
    if (Number(done[0].k) >= MISSION_REFERRAL_LIMIT) throw new AppError(409, "referral_limit", `Limite de ${MISSION_REFERRAL_LIMIT} indicações premiadas.`);
    const id = uuid();
    const campaignId = await withTx(db, (tx) => openCampaign(tx, tenantId));
    try {
      await db.query("INSERT INTO referrals (id, tenant_id, campaign_id, referrer_participant_id, referred_contract_ref, lead_ref, status, created_by, decided_at) VALUES (?,?,?,?,?,?, 'confirmed', ?, CURRENT_TIMESTAMP(3))",
        [id, tenantId, campaignId, referrer, b.data.contractRef, b.data.leadRef ?? null, tenantId]);
    } catch (e) {
      if (isDup(e, "uq_referral_contract")) throw new AppError(409, "already_referred", "Este contrato já foi indicado por alguém.");
      if (isDup(e, "uq_referral_lead")) throw new AppError(409, "lead_already_used", "Este pedido já teve a indicação confirmada.");
      throw e;
    }
    try {
      const res = await completeMission(db, cfg, tenantId, referrer, { missionKey, tickets: b.data.tickets, requirePending: false, minPendingSeconds: 0 });
      return { referralId: id, ...res };
    } catch (e) {
      await db.query("DELETE FROM referrals WHERE id = ?", [id]); // sem números emitidos, a indicação não fica confirmada
      throw e;
    }
  });

  /** Números do Clube para o painel do parceiro: participantes, números por origem, missões e indicações. Sem nome nem CPF. */
  app.post("/api/v1/integrations/partners/missions/stats", opts, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, SCOPE);
    if (!StatsBody.safeParse(req.body).success) throw new AppError(400, "invalid_stats", "Pedido inválido.");
    const [[part]] = (await db.query<any[]>(
      `SELECT COUNT(DISTINCT t.participant_id) k FROM tickets t JOIN partner_customer_links l ON l.participant_id = t.participant_id AND l.tenant_id = ?
        WHERE t.tenant_id = ? AND t.status = 'valid'`, [tenantId, tenantId])) as any;
    const [bySource] = await db.query<any[]>("SELECT source, COUNT(*) k FROM tickets WHERE tenant_id = ? AND status = 'valid' GROUP BY source", [tenantId]);
    const [missions] = await db.query<any[]>(
      `SELECT CASE WHEN mission_key LIKE 'indicacao:%' THEN 'indicacao' ELSE mission_key END k, status, COUNT(*) n, COUNT(DISTINCT participant_id) p
         FROM participant_missions WHERE tenant_id = ? GROUP BY k, status`, [tenantId]);
    const [refs] = await db.query<any[]>(
      `SELECT f.referred_contract_ref, f.lead_ref, f.created_at, rc.code, m.tickets_granted
         FROM referrals f LEFT JOIN referral_codes rc ON rc.participant_id = f.referrer_participant_id
         LEFT JOIN participant_missions m ON m.tenant_id = f.tenant_id AND m.participant_id = f.referrer_participant_id AND m.mission_key = CONCAT('indicacao:', f.referred_contract_ref)
        WHERE f.tenant_id = ? AND f.status = 'confirmed' ORDER BY f.created_at DESC LIMIT 200`, [tenantId]);
    const porMissao: Record<string, { feitas: number; pendentes: number }> = {};
    for (const m of missions) {
      const r = (porMissao[m.k] ??= { feitas: 0, pendentes: 0 });
      if (m.status === "done") r.feitas += Number(m.n);
      else r.pendentes += Number(m.n);
    }
    const src = Object.fromEntries(bySource.map((x) => [x.source, Number(x.k)]));
    return {
      participantes: Number(part.k),
      numeros: { pagamentoEmDia: src.partner_payment ?? 0, missoes: src.partner_mission ?? 0, total: Object.values(src).reduce((a: number, b) => a + Number(b), 0) },
      missoes: porMissao,
      indicacoes: refs.map((x) => ({ codigo: x.code, contrato: x.referred_contract_ref, pedido: x.lead_ref, numeros: Number(x.tickets_granted ?? 0), confirmadaEm: x.created_at })),
    };
  });
}
