import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { CampaignState } from "@premiaclub/shared";
import type { AppConfig } from "../../config.js";
import { AppError, isDup, notFound } from "../../lib/errors.js";
import { sha256, uuid } from "../../lib/crypto.js";
import { audit } from "../../lib/audit.js";
import { withTx } from "../../db/pool.js";
import { transitionInTx } from "../campaigns.js";
import { DrawEngine } from "../draw.js";
import { authenticatePartner } from "./payment-events.js";

/**
 * Painel do parceiro (teste local da Acessanet, 11/12/2026): a empresa administra as PRÓPRIAS campanhas
 * pelo Workspace ou pelo admin do site dela, servidor a servidor, sem login no PremiaClub.
 *
 * - Assinatura HMAC com o escopo campaigns:manage; só enxerga campanhas em que a empresa da chave é dona.
 *   Campanha de outra empresa responde 404.
 * - Cria e edita campanhas (rascunho), prêmios e regulamento; muda o estado pelas mesmas transições do admin.
 * - Apura pelo DrawEngine (snapshot + CSPRNG). Não existe parâmetro para escolher, excluir ou reordenar ganhador.
 * - Ganhadores saem com o id externo do cliente e o contrato do bilhete; nome e telefone ficam do lado da empresa.
 * - "por" é o nome de quem clicou no painel da empresa: vai só para a auditoria.
 */
const SCOPE = "campaigns:manage";
const EDITABLE: CampaignState[] = ["DRAFT", "SANDBOX_TESTING"];
export const PRIZE_IMAGES = ["/prizes/tv.svg", "/prizes/console.svg", "/prizes/phone.svg", "/prizes/moto.svg", "/prizes/setup.svg", "/prizes/ticket.svg"] as const;

const nonce = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional();
const por = z.string().trim().min(1).max(80).optional();
const id = z.string().uuid();
const dt = z.string().datetime({ offset: true });
const image = z.enum(PRIZE_IMAGES);

const ListBody = z.object({ nonce, incluirArquivadas: z.boolean().default(false) }).strict();
const CampaignFields = z.object({
  title: z.string().trim().min(3).max(140),
  summary: z.string().trim().min(3).max(400),
  description: z.string().max(8000).optional(),
  startsAt: dt, endsAt: dt, drawAt: dt,
  winnersCount: z.number().int().min(1).max(20),
  maxTickets: z.number().int().min(1).max(1_000_000).default(200000),
  heroImage: image.optional(),
});
const CreateBody = CampaignFields.extend({ nonce, por }).strict();
const UpdateBody = CampaignFields.partial().extend({ campaignId: id, nonce, por }).strict();
const PrizeBody = z.object({
  campaignId: id, nonce, por,
  position: z.number().int().min(1).max(20),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(400).optional(),
  image: image.optional(),
  referenceValueCents: z.number().int().min(0).max(100_000_000).optional(),
}).strict();
const PrizeRemoveBody = z.object({ campaignId: id, position: z.number().int().min(1).max(20), nonce, por }).strict();
const RegulationBody = z.object({ campaignId: id, body: z.string().min(50).max(200_000), nonce, por }).strict();
export const ACTIONS = ["publicar", "abrir", "pausar", "encerrar", "apurar", "voltar_rascunho", "arquivar"] as const;
const Federal = z.object({
  contest: z.number().int().min(1).max(99999),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  numbers: z.array(z.number().int().min(0).max(99999)).min(1).max(5),
}).strict();
const ActionBody = z.object({ campaignId: id, action: z.enum(ACTIONS), federal: Federal.optional(), nonce, por }).strict();
const DeliveryBody = z.object({ winnerId: id, delivered: z.boolean(), note: z.string().trim().max(200).optional(), nonce, por }).strict();

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new AppError(400, "invalid_request", r.error.issues.map((i) => `${i.path.join(".") || "pedido"}: ${i.message}`).join("; "));
  return r.data;
}

/** Ações possíveis a partir do estado atual (o painel mostra só estes botões). */
export function actionsFor(state: CampaignState): (typeof ACTIONS)[number][] {
  switch (state) {
    case "DRAFT": case "SANDBOX_TESTING": return ["publicar", "arquivar"];
    case "SCHEDULED": return ["abrir", "voltar_rascunho", "arquivar"];
    case "ACTIVE": return ["pausar", "encerrar"];
    case "PAUSED": return ["abrir", "encerrar"];
    case "CLOSED": return ["apurar"];
    case "DRAWN": return ["arquivar"];
    default: return [];
  }
}

async function ownCampaign(db: Pool, tenantId: string, campaignId: string) {
  const [r] = await db.query<any[]>(
    "SELECT c.* FROM campaigns c JOIN campaign_partners cp ON cp.campaign_id = c.id AND cp.tenant_id = ? AND cp.role = 'owner' WHERE c.id = ? AND c.tenant_id = ?",
    [tenantId, campaignId, tenantId],
  );
  if (!r[0]) throw notFound("Campanha");
  return r[0];
}

function slugFrom(title: string) {
  const base = title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "campanha";
  return `${base}-${randomBytes(3).toString("hex")}`;
}

function checkDates(c: { startsAt?: string | Date | null; endsAt?: string | Date | null; drawAt?: string | Date | null }) {
  const s = c.startsAt ? new Date(c.startsAt) : null, e = c.endsAt ? new Date(c.endsAt) : null, d = c.drawAt ? new Date(c.drawAt) : null;
  if (s && e && e <= s) throw new AppError(400, "invalid_dates", "O fim das participações precisa ser depois do início.");
  if (e && d && d < e) throw new AppError(400, "invalid_dates", "A apuração precisa ser depois do fim das participações.");
}

function defaultRegulation(b: { title: string; startsAt: string; endsAt: string; drawAt: string }) {
  const f = (x: string) => new Date(x).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return [
    `Regulamento de TESTE — ${b.title} (sem validade comercial)`,
    `1. Participam clientes da empresa com fatura paga integralmente até o vencimento entre ${f(b.startsAt)} e ${f(b.endsAt)}.`,
    "2. Cada fatura paga em dia gera 1 número da sorte. Missões do clube também podem gerar números.",
    "3. Pagamento estornado ou cancelado cancela o número correspondente, se a apuração ainda não tiver começado.",
    `4. A apuração acontece em ${f(b.drawAt)}, com a lista de números congelada antes do sorteio e um gerador criptográfico. Ninguém escolhe o ganhador.`,
    "5. Este texto é um modelo de teste: substitua pelo regulamento aprovado antes de qualquer campanha real.",
  ].join("\n");
}

export async function partnerOverview(db: Pool, tenantId: string, incluirArquivadas = false) {
  const [camps] = await db.query<any[]>(
    `SELECT c.* FROM campaigns c JOIN campaign_partners cp ON cp.campaign_id = c.id AND cp.tenant_id = ? AND cp.role = 'owner'
      WHERE c.tenant_id = ? AND c.kind <> 'SANDBOX_EXPERIMENT' ${incluirArquivadas ? "" : "AND c.state <> 'ARCHIVED'"}
      ORDER BY FIELD(c.state,'ACTIVE','PAUSED','SCHEDULED','SANDBOX_TESTING','DRAFT','CLOSED','SNAPSHOT_LOCKED','DRAWN','ARCHIVED'), c.draw_at DESC LIMIT 100`,
    [tenantId, tenantId],
  );
  if (!camps.length) return { campaigns: [], prizeImages: PRIZE_IMAGES };
  const ids = camps.map((c) => c.id);
  const ph = ids.map(() => "?").join(",");
  const [prizes] = await db.query<any[]>(`SELECT campaign_id, position, name, description, image, reference_value_cents FROM campaign_prizes WHERE campaign_id IN (${ph}) ORDER BY position`, ids);
  const [counts] = await db.query<any[]>(
    `SELECT campaign_id, COUNT(*) numeros, COUNT(DISTINCT participant_id) participantes FROM tickets WHERE tenant_id = ? AND status = 'valid' AND campaign_id IN (${ph}) GROUP BY campaign_id`,
    [tenantId, ...ids],
  );
  const [regs] = await db.query<any[]>(`SELECT campaign_id, MAX(version) v FROM campaign_regulations WHERE campaign_id IN (${ph}) GROUP BY campaign_id`, ids);
  const [wins] = await db.query<any[]>(
    `SELECT w.id, w.campaign_id, wd.delivered_at, wd.note delivery_note, w.created_at, r.position, r.lucky_number, p.name prize,
            l.external_customer_id,
            COALESCE(t.external_contract_id,
              (SELECT t2.external_contract_id FROM tickets t2 WHERE t2.tenant_id = ? AND t2.participant_id = w.participant_id AND t2.external_contract_id IS NOT NULL ORDER BY t2.issued_at DESC LIMIT 1)) contract
       FROM winners w
       JOIN draw_results r ON r.id = w.draw_result_id
       JOIN tickets t ON t.id = r.ticket_id
       LEFT JOIN campaign_prizes p ON p.id = w.prize_id
       LEFT JOIN winner_deliveries wd ON wd.winner_id = w.id
       LEFT JOIN partner_customer_links l ON l.participant_id = w.participant_id AND l.tenant_id = ?
      WHERE w.campaign_id IN (${ph}) ORDER BY r.position`,
    [tenantId, tenantId, ...ids],
  );
  const [draws] = await db.query<any[]>(`SELECT d.campaign_id, d.executed_at, d.method, s.entries_count, s.canonical_sha256, f.contest, DATE_FORMAT(f.contest_date, '%Y-%m-%d') contest_day, f.prize_numbers FROM draws d JOIN draw_snapshots s ON s.id = d.snapshot_id LEFT JOIN draw_federal f ON f.draw_id = d.id WHERE d.campaign_id IN (${ph})`, ids);
  return {
    prizeImages: PRIZE_IMAGES,
    campaigns: camps.map((c) => {
      const n = counts.find((x) => x.campaign_id === c.id);
      const d = draws.find((x) => x.campaign_id === c.id);
      return {
        id: c.id, title: c.title, summary: c.summary, description: c.description, state: c.state, heroImage: c.hero_image,
        startsAt: c.starts_at, endsAt: c.ends_at, drawAt: c.draw_at, winnersCount: c.winners_count, maxTickets: c.max_tickets,
        editable: EDITABLE.includes(c.state), actions: actionsFor(c.state),
        numeros: Number(n?.numeros ?? 0), participantes: Number(n?.participantes ?? 0),
        regulationVersion: Number(regs.find((x) => x.campaign_id === c.id)?.v ?? 0),
        prizes: prizes.filter((p) => p.campaign_id === c.id).map((p) => ({ position: p.position, name: p.name, description: p.description, image: p.image, referenceValueCents: p.reference_value_cents })),
        draw: d ? { executedAt: d.executed_at, entries: d.entries_count, sha256: d.canonical_sha256, method: d.method, federal: d.contest ? { contest: d.contest, date: d.contest_day, numbers: String(d.prize_numbers).split(",").map(Number) } : null } : null,
        winners: wins.filter((w) => w.campaign_id === c.id).map((w) => ({
          id: w.id, position: w.position, luckyNumber: w.lucky_number, prize: w.prize, externalCustomerId: w.external_customer_id ?? null,
          contract: w.contract ?? null, drawnAt: w.created_at, deliveredAt: w.delivered_at, deliveryNote: w.delivery_note,
        })),
      };
    }),
  };
}

export function partnerAdminRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  const opts = { bodyLimit: 256 * 1024, config: { csrfExempt: true } };
  const base = "/api/v1/integrations/partners/admin";
  const auth = (req: any) => authenticatePartner(db, cfg, req, SCOPE);
  const log = (tx: any, tenantId: string, keyId: string, action: string, targetId: string, detail: Record<string, unknown>) =>
    audit(tx, cfg.auditChainKey, { tenantId, actorId: keyId, actorKind: "integration", action, targetType: "campaign", targetId, detail });

  app.post(`${base}/overview`, opts, async (req) => {
    const { tenantId } = await auth(req);
    const b = parse(ListBody, req.body);
    return partnerOverview(db, tenantId, b.incluirArquivadas);
  });

  app.post(`${base}/campaigns/create`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(CreateBody, req.body);
    checkDates(b);
    const cid = uuid();
    // Regra de emissão: a mesma da última campanha da empresa (fatura paga em dia), ou a padrão.
    const [last] = await db.query<any[]>("SELECT r.config FROM campaign_rules r JOIN campaigns c ON c.id = r.campaign_id WHERE r.tenant_id = ? AND r.rule_tag = 'em_dia' AND r.active = 1 ORDER BY c.created_at DESC LIMIT 1", [tenantId]);
    const rule = last[0]?.config
      ? typeof last[0].config === "string" ? last[0].config : JSON.stringify(last[0].config)
      : JSON.stringify({ paymentWindow: "on_or_before_due", earlyDays: 1, ticketsPerInvoice: 1, streakBonus: null, maxTicketsPerCustomer: 12, maxTicketsPerContract: 12, requireFullPayment: true, useClearingDate: false, eligibleContractPrefixes: [] });
    const reg = defaultRegulation(b);
    for (let tries = 0; ; tries++) {
      try {
        await withTx(db, async (tx) => {
          await tx.query(
            `INSERT INTO campaigns (id, tenant_id, slug, title, summary, description, kind, visual_theme, hero_image, starts_at, ends_at, draw_at, max_tickets, winners_count)
             VALUES (?,?,?,?,?,?, 'LOYALTY', 'midnight', ?,?,?,?,?,?)`,
            [cid, tenantId, slugFrom(b.title), b.title, b.summary, b.description ?? null, b.heroImage ?? "/prizes/ticket.svg", new Date(b.startsAt), new Date(b.endsAt), new Date(b.drawAt), b.maxTickets, b.winnersCount],
          );
          await tx.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue, can_view_participants) VALUES (?,?, 'owner', 1, 1)", [cid, tenantId]);
          await tx.query("INSERT INTO campaign_rules (id, campaign_id, tenant_id, rule_tag, source, config) VALUES (?,?,?, 'em_dia', 'partner_payment', ?)", [uuid(), cid, tenantId, rule]);
          await tx.query("INSERT INTO campaign_regulations (id, campaign_id, version, body, sha256) VALUES (?,?,1,?,?)", [uuid(), cid, reg, sha256(reg)]);
          await log(tx, tenantId, keyId, "campaign.created", cid, { title: b.title, por: b.por ?? null });
        });
        return { id: cid };
      } catch (e) {
        if (isDup(e, "uq_campaign_slug") && tries < 3) continue;
        throw e;
      }
    }
  });

  app.post(`${base}/campaigns/update`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(UpdateBody, req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    if (!EDITABLE.includes(c.state)) throw new AppError(409, "not_editable", "Volte a campanha para rascunho antes de editar.");
    checkDates({ startsAt: b.startsAt ?? c.starts_at, endsAt: b.endsAt ?? c.ends_at, drawAt: b.drawAt ?? c.draw_at });
    const map: Record<string, [string, (v: any) => unknown]> = {
      title: ["title", (v) => v], summary: ["summary", (v) => v], description: ["description", (v) => v], heroImage: ["hero_image", (v) => v],
      winnersCount: ["winners_count", (v) => v], maxTickets: ["max_tickets", (v) => v],
      startsAt: ["starts_at", (v) => new Date(v)], endsAt: ["ends_at", (v) => new Date(v)], drawAt: ["draw_at", (v) => new Date(v)],
    };
    const sets: string[] = [], vals: unknown[] = [];
    for (const [k, v] of Object.entries(b)) { const m = map[k]; if (m && v !== undefined) { sets.push(`${m[0]}=?`); vals.push(m[1](v)); } }
    if (!sets.length) return { ok: true };
    await withTx(db, async (tx) => {
      await tx.query(`UPDATE campaigns SET ${sets.join(",")}, version=version+1 WHERE id=?`, [...vals, c.id]);
      await log(tx, tenantId, keyId, "campaign.updated", c.id, { fields: Object.keys(b).filter((k) => map[k]), por: b.por ?? null });
    });
    return { ok: true };
  });

  app.post(`${base}/prizes/set`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(PrizeBody, req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    if (!EDITABLE.includes(c.state)) throw new AppError(409, "not_editable", "Volte a campanha para rascunho antes de mudar os prêmios.");
    if (b.position > c.winners_count) throw new AppError(400, "invalid_position", `A campanha sorteia ${c.winners_count} ganhador(es): aumente o número de ganhadores antes.`);
    await withTx(db, async (tx) => {
      await tx.query(
        `INSERT INTO campaign_prizes (id, campaign_id, tenant_id, position, name, description, image, reference_value_cents) VALUES (?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), image=VALUES(image), reference_value_cents=VALUES(reference_value_cents)`,
        [uuid(), c.id, tenantId, b.position, b.name, b.description ?? null, b.image ?? "/prizes/ticket.svg", b.referenceValueCents ?? null],
      );
      await log(tx, tenantId, keyId, "campaign.prize_set", c.id, { position: b.position, name: b.name, por: b.por ?? null });
    });
    return { ok: true };
  });

  app.post(`${base}/prizes/remove`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(PrizeRemoveBody, req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    if (!EDITABLE.includes(c.state)) throw new AppError(409, "not_editable", "Volte a campanha para rascunho antes de mudar os prêmios.");
    await withTx(db, async (tx) => {
      await tx.query("DELETE FROM campaign_prizes WHERE campaign_id = ? AND position = ?", [c.id, b.position]);
      await log(tx, tenantId, keyId, "campaign.prize_removed", c.id, { position: b.position, por: b.por ?? null });
    });
    return { ok: true };
  });

  app.post(`${base}/regulation`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(RegulationBody, req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    if (!EDITABLE.includes(c.state)) throw new AppError(409, "not_editable", "O regulamento fica congelado depois de publicado.");
    const version = await withTx(db, async (tx) => {
      const [[m]] = (await tx.query<any[]>("SELECT COALESCE(MAX(version),0)+1 v FROM campaign_regulations WHERE campaign_id=? FOR UPDATE", [c.id])) as any;
      await tx.query("INSERT INTO campaign_regulations (id, campaign_id, version, body, sha256) VALUES (?,?,?,?,?)", [uuid(), c.id, m.v, b.body, sha256(b.body)]);
      await log(tx, tenantId, keyId, "campaign.regulation_version", c.id, { version: m.v, sha256: sha256(b.body), por: b.por ?? null });
      return m.v as number;
    });
    return { version };
  });

  app.post(`${base}/regulation/current`, opts, async (req) => {
    const { tenantId } = await auth(req);
    const b = parse(z.object({ campaignId: id, nonce }).strict(), req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    const [r] = await db.query<any[]>("SELECT version, body FROM campaign_regulations WHERE campaign_id = ? ORDER BY version DESC LIMIT 1", [c.id]);
    return { version: r[0]?.version ?? 0, body: r[0]?.body ?? "" };
  });

  app.post(`${base}/campaigns/action`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(ActionBody, req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    if (!actionsFor(c.state).includes(b.action)) throw new AppError(409, "invalid_action", "Esta ação não vale para o estado atual da campanha.");
    const reason = `painel do parceiro: ${b.action}${b.por ? ` (${b.por})` : ""}`.slice(0, 300);
    const t = { actorKind: "integration" as const };
    if (b.action === "apurar") {
      if (b.federal) {
        // O concurso não pode estar no futuro nem ser anterior ao início da campanha.
        const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
        const fim = c.starts_at ? new Date(new Date(c.starts_at).getTime() - 3 * 3600_000).toISOString().slice(0, 10) : null;
        if (b.federal.date > hoje) throw new AppError(400, "federal_future", "A data do concurso da Loteria Federal ainda não chegou.");
        if (fim && b.federal.date < fim) throw new AppError(400, "federal_before_start", "O concurso informado é anterior ao início da campanha.");
        if (b.federal.numbers.length < Math.min(c.winners_count, 5)) throw new AppError(400, "federal_insufficient", `Informe os ${Math.min(c.winners_count, 5)} primeiros prêmios da Loteria Federal.`);
        if (c.winners_count > 5) throw new AppError(400, "federal_max_winners", "A Loteria Federal tem 5 prêmios: use no máximo 5 ganhadores.");
      }
      await DrawEngine.lockSnapshot(db, cfg, c.id, keyId, "integration");
      const r = await DrawEngine.execute(db, cfg, c.id, keyId, "integration", b.federal ? { ...b.federal, por: b.por ?? null } : undefined);
      return { ok: true, drawId: r.drawId, winners: r.report.results.length };
    }
    await withTx(db, async (tx) => {
      const go = (to: CampaignState) => transitionInTx(tx, cfg, c.id, to, keyId, reason, t);
      switch (b.action) {
        case "publicar":
          if (c.state === "DRAFT") await go("SANDBOX_TESTING");
          await go("SCHEDULED");
          if (c.starts_at && new Date(c.starts_at) <= new Date()) await go("ACTIVE");
          break;
        case "abrir": await go("ACTIVE"); break;
        case "pausar": await go("PAUSED"); break;
        case "encerrar": await go("CLOSED"); break;
        case "voltar_rascunho": await go("SANDBOX_TESTING"); await go("DRAFT"); break;
        case "arquivar": await go("ARCHIVED"); break;
      }
    });
    return { ok: true };
  });

  /** Participantes de uma campanha (um por pessoa): contrato e números válidos. Sem nome nem CPF: quem sabe o nome é o SGP. Para exportar a lista. */
  app.post(`${base}/campaigns/participants`, opts, async (req) => {
    const { tenantId } = await auth(req);
    const b = parse(z.object({ campaignId: id, nonce, por }).strict(), req.body);
    const c = await ownCampaign(db, tenantId, b.campaignId);
    const [rows] = await db.query<any[]>(
      `SELECT MAX(t.external_contract_id) contract, COUNT(*) numeros, GROUP_CONCAT(t.lucky_number ORDER BY t.lucky_number SEPARATOR ' ') lista,
              MIN(t.issued_at) primeiro, MAX(t.issued_at) ultimo
         FROM tickets t WHERE t.tenant_id = ? AND t.campaign_id = ? AND t.status = 'valid'
        GROUP BY t.participant_id ORDER BY MIN(t.issued_at) LIMIT 50000`,
      [tenantId, c.id],
    );
    return { title: c.title, items: rows.map((r) => ({ contract: r.contract ?? null, numeros: Number(r.numeros), lista: String(r.lista ?? ""), primeiro: r.primeiro, ultimo: r.ultimo })) };
  });

  app.post(`${base}/winners/delivery`, opts, async (req) => {
    const { tenantId, keyId } = await auth(req);
    const b = parse(DeliveryBody, req.body);
    const [w] = await db.query<any[]>("SELECT w.id, w.campaign_id FROM winners w JOIN campaigns c ON c.id = w.campaign_id AND c.tenant_id = ? WHERE w.id = ?", [tenantId, b.winnerId]);
    if (!w[0]) throw notFound("Ganhador");
    await withTx(db, async (tx) => {
      if (b.delivered) await tx.query("INSERT INTO winner_deliveries (winner_id, delivered_at, note) VALUES (?,?,?) ON DUPLICATE KEY UPDATE delivered_at=VALUES(delivered_at), note=VALUES(note)", [b.winnerId, new Date(), b.note ?? null]);
      else await tx.query("DELETE FROM winner_deliveries WHERE winner_id = ?", [b.winnerId]);
      await log(tx, tenantId, keyId, b.delivered ? "winner.delivered" : "winner.delivery_undone", w[0].campaign_id, { winnerId: b.winnerId, por: b.por ?? null });
    });
    return { ok: true };
  });
}
