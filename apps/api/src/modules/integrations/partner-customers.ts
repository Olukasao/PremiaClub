import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { AppError, isDup } from "../../lib/errors.js";
import { uuid } from "../../lib/crypto.js";
import { audit } from "../../lib/audit.js";
import { withTx } from "../../db/pool.js";
import { authenticatePartner } from "./payment-events.js";

/**
 * Clientes reais de um parceiro (teste local da Acessanet, autorizado pelo dono em 11/12/2026).
 *
 * - O parceiro cadastra o cliente pelo id externo (HMAC do documento, calculado do lado dele).
 *   Nenhum nome, CPF ou contato chega aqui: o participante fica com um apelido genérico.
 * - O parceiro consulta os bilhetes de um cliente seu (servidor a servidor, para a Central do Assinante).
 *
 * As duas rotas usam a mesma assinatura HMAC das payment-events, cada uma com o seu escopo,
 * e só enxergam a empresa da chave: o corpo não escolhe empresa (schema .strict()).
 */
const extId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/);
// nonce: valor aleatório por chamada. A trava de replay recusa assinatura repetida, e duas consultas
// iguais no mesmo segundo teriam a mesma assinatura sem ele.
const CustomerBody = z.object({ externalCustomerId: extId, nonce: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional() }).strict();
export const REAL_CUSTOMER_ALIAS = "Cliente AcessaNet";

export async function upsertPartnerCustomer(db: Pool, cfg: AppConfig, tenantId: string, externalCustomerId: string) {
  const [ex] = await db.query<any[]>("SELECT participant_id FROM partner_customer_links WHERE tenant_id = ? AND external_customer_id = ?", [tenantId, externalCustomerId]);
  if (ex[0]) return { created: false };
  const participantId = uuid();
  try {
    await withTx(db, async (tx) => {
      await tx.query("INSERT INTO participants (id, public_alias, city, is_synthetic) VALUES (?, ?, NULL, 0)", [participantId, REAL_CUSTOMER_ALIAS]);
      await tx.query("INSERT INTO partner_customer_links (id, tenant_id, participant_id, external_customer_id) VALUES (?,?,?,?)", [uuid(), tenantId, participantId, externalCustomerId]);
      await audit(tx, cfg.auditChainKey, { tenantId, actorKind: "integration", action: "participant.linked", targetType: "participant", targetId: participantId });
    });
  } catch (e) {
    if (isDup(e, "uq_pcl_ext")) return { created: false }; // outro envio cadastrou ao mesmo tempo
    throw e;
  }
  return { created: true };
}

export async function partnerCustomerTickets(db: Pool, tenantId: string, externalCustomerId: string) {
  const [link] = await db.query<any[]>("SELECT participant_id FROM partner_customer_links WHERE tenant_id = ? AND external_customer_id = ?", [tenantId, externalCustomerId]);
  const participantId: string | undefined = link[0]?.participant_id;
  const [camps] = await db.query<any[]>(
    `SELECT c.id, c.title, c.summary, c.state, c.draw_at, c.ends_at, c.hero_image,
            (SELECT p.name FROM campaign_prizes p WHERE p.campaign_id = c.id ORDER BY p.position LIMIT 1) AS main_prize
       FROM campaigns c JOIN campaign_partners cp ON cp.campaign_id = c.id AND cp.tenant_id = ?
      WHERE c.state IN ('ACTIVE','CLOSED','SNAPSHOT_LOCKED','DRAWN') AND c.kind <> 'SANDBOX_EXPERIMENT'
      ORDER BY c.draw_at`,
    [tenantId],
  );
  const campaign = (c: any) => ({ id: c.id, title: c.title, summary: c.summary, state: c.state, drawAt: c.draw_at, endsAt: c.ends_at, heroImage: c.hero_image, mainPrize: c.main_prize });
  if (!participantId) return { linked: false, tickets: [], campaigns: camps.map(campaign) };
  const [t] = await db.query<any[]>(
    `SELECT t.lucky_number, t.status, t.issued_at, t.verification_code, t.campaign_id, t.external_contract_id
       FROM tickets t WHERE t.tenant_id = ? AND t.participant_id = ? ORDER BY t.issued_at DESC LIMIT 500`,
    [tenantId, participantId],
  );
  const byId = new Map(camps.map((c) => [c.id, c]));
  return {
    linked: true,
    tickets: t.filter((x) => byId.has(x.campaign_id)).map((x) => ({
      luckyNumber: x.lucky_number, status: x.status, issuedAt: x.issued_at, verificationCode: x.verification_code,
      campaignId: x.campaign_id, contract: x.external_contract_id,
    })),
    campaigns: camps.map(campaign),
  };
}

// Contagem de números válidos por cliente numa campanha (lembrete de sorteio do parceiro). Até 500 clientes por chamada.
const CountsBody = z.object({ campaignId: z.string().uuid(), externalCustomerIds: z.array(extId).min(1).max(500), nonce: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional() }).strict();

export async function partnerTicketCounts(db: Pool, tenantId: string, campaignId: string, externalCustomerIds: string[]) {
  const [c] = await db.query<any[]>("SELECT 1 FROM campaign_partners WHERE campaign_id = ? AND tenant_id = ?", [campaignId, tenantId]);
  if (!c[0]) throw new AppError(404, "not_found", "Campanha não encontrada para este parceiro.");
  const ids = [...new Set(externalCustomerIds)];
  const [r] = await db.query<any[]>(
    `SELECT l.external_customer_id ext, COUNT(t.id) k
       FROM partner_customer_links l
       JOIN tickets t ON t.participant_id = l.participant_id AND t.campaign_id = ? AND t.tenant_id = ? AND t.status = 'valid'
      WHERE l.tenant_id = ? AND l.external_customer_id IN (${ids.map(() => "?").join(",")})
      GROUP BY l.external_customer_id`,
    [campaignId, tenantId, tenantId, ...ids],
  );
  return { counts: Object.fromEntries(r.map((x) => [x.ext, Number(x.k)])) as Record<string, number> };
}

export function partnerCustomerRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  app.post("/api/v1/integrations/partners/customers", { bodyLimit: 4 * 1024, config: { csrfExempt: true } }, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, "customers:write");
    const b = CustomerBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_customer", "Cliente inválido.");
    return upsertPartnerCustomer(db, cfg, tenantId, b.data.externalCustomerId);
  });

  app.post("/api/v1/integrations/partners/customer-tickets", { bodyLimit: 4 * 1024, config: { csrfExempt: true } }, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, "tickets:read");
    const b = CustomerBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_customer", "Cliente inválido.");
    return partnerCustomerTickets(db, tenantId, b.data.externalCustomerId);
  });

  app.post("/api/v1/integrations/partners/ticket-counts", { bodyLimit: 64 * 1024, config: { csrfExempt: true } }, async (req) => {
    const { tenantId } = await authenticatePartner(db, cfg, req as any, "tickets:read");
    const b = CountsBody.safeParse(req.body);
    if (!b.success) throw new AppError(400, "invalid_counts", "Pedido inválido.");
    return partnerTicketCounts(db, tenantId, b.data.campaignId, b.data.externalCustomerIds);
  });
}
