import type { FastifyInstance } from "fastify";
import type { Pool, PoolConnection } from "mysql2/promise";
import { z } from "zod";
import { CAMPAIGN_KINDS, CAMPAIGN_STATES, EligibilityRuleSchema, canTransition, type CampaignState } from "@premiaclub/shared";
import type { AppConfig } from "../config.js";
import { AppError, isDup, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { sha256, uuid } from "../lib/crypto.js";
import { withTx } from "../db/pool.js";
import { assertTenant, requirePerm, tenantScope, type Actor } from "./auth.js";

/* ============================ ComplianceGate ============================ */

export const COMPLIANCE_ITEMS = [
  ["legal_modality", "Modalidade jurídica definida (ex.: promoção comercial autorizada)"],
  ["responsible_company", "Empresa responsável identificada"],
  ["adhering_companies", "Empresas aderentes formalizadas"],
  ["regulation", "Regulamento aprovado"],
  ["documentation", "Documentação do processo"],
  ["authorization_certificate", "Certificado de autorização, quando exigido"],
  ["authorized_period", "Período autorizado"],
  ["prizes", "Prêmios descritos e garantidos"],
  ["draw_rules", "Regras de apuração aprovadas"],
  ["privacy_policy", "Política de privacidade"],
  ["legal_review", "Revisão jurídica"],
  ["operational_review", "Revisão operacional"],
  ["security_review", "Revisão de segurança"],
] as const;

/**
 * Avalia a campanha. Nesta versão:
 *  - productionAllowed é SEMPRE false (não existe caminho de produção no código; is_sandbox=1 tem CHECK no banco).
 *  - sandboxValidation lista o que falta para a campanha poder sair de SANDBOX_TESTING (validação técnica).
 */
export async function complianceGate(db: Pool | PoolConnection, campaignId: string) {
  const [c] = await db.query<any[]>("SELECT * FROM campaigns WHERE id=?", [campaignId]);
  const camp = c[0];
  if (!camp) throw notFound("Campanha");
  const [checks] = await db.query<any[]>("SELECT item, status, note FROM compliance_checks WHERE campaign_id=?", [campaignId]);
  const [[prizes]] = (await db.query<any[]>("SELECT COUNT(*) n FROM campaign_prizes WHERE campaign_id=?", [campaignId])) as any;
  const [[regs]] = (await db.query<any[]>("SELECT COUNT(*) n FROM campaign_regulations WHERE campaign_id=?", [campaignId])) as any;
  const [[rules]] = (await db.query<any[]>("SELECT COUNT(*) n FROM campaign_rules WHERE campaign_id=? AND active=1", [campaignId])) as any;
  const missing: string[] = [];
  if (!prizes.n) missing.push("Cadastre ao menos um prêmio.");
  if (!regs.n) missing.push("Publique uma versão do regulamento.");
  if (!rules.n) missing.push("Defina ao menos uma regra de emissão.");
  if (!camp.draw_at) missing.push("Defina a data da apuração.");
  if (!camp.starts_at || !camp.ends_at) missing.push("Defina o período de participação.");
  if (camp.starts_at && camp.ends_at && new Date(camp.ends_at) <= new Date(camp.starts_at)) missing.push("O fim precisa ser depois do início.");
  return {
    sandboxValidation: { ok: missing.length === 0, missing },
    productionAllowed: false as const,
    productionBlockedReason: "Versão sandbox: publicação real não existe. Exige autorização expressa, revisão jurídica, autorização regulatória da modalidade e revisão de segurança.",
    items: COMPLIANCE_ITEMS.map(([item, label]) => {
      const row = checks.find((x) => x.item === item);
      return { item, label, status: (row?.status ?? "pending") as string, note: row?.note ?? null };
    }),
  };
}

/* ============================ Transições ============================ */

export async function transitionInTx(tx: PoolConnection, cfg: AppConfig, campaignId: string, to: CampaignState, actorId: string | null, reason: string, opts: { skipCompliance?: boolean; actorKind?: "user" | "integration" } = {}) {
  const [c] = await tx.query<any[]>("SELECT id, tenant_id, state FROM campaigns WHERE id=? FOR UPDATE", [campaignId]);
  if (!c[0]) throw notFound("Campanha");
  const from = c[0].state as CampaignState;
  if (!canTransition(from, to)) throw new AppError(409, "invalid_transition", `Transição ${from} → ${to} não é permitida.`);
  if (!opts.skipCompliance && ["SCHEDULED", "ACTIVE"].includes(to)) {
    const g = await complianceGate(tx, campaignId);
    if (!g.sandboxValidation.ok) throw new AppError(409, "validation_failed", "A campanha ainda não passou na validação: " + g.sandboxValidation.missing.join(" "));
  }
  let testTicketsCancelled = 0;
  if (from === "SANDBOX_TESTING" && to !== "SANDBOX_TESTING") {
    // Bilhetes emitidos durante o teste não entram na apuração real (achado A9): cancela e zera a contagem.
    const [tt] = await tx.query<any[]>("SELECT id FROM tickets WHERE campaign_id=? AND status='valid' FOR UPDATE", [campaignId]);
    for (const row of tt) await tx.query("INSERT INTO ticket_events (ticket_id, kind, detail) VALUES (?, 'cancelled', ?)", [row.id, JSON.stringify({ reason: "fim do período de teste" })]);
    await tx.query("UPDATE tickets SET status='cancelled', cancelled_at=NOW(3) WHERE campaign_id=? AND status='valid'", [campaignId]);
    await tx.query("UPDATE ticket_allocations SET issued=0 WHERE campaign_id=?", [campaignId]);
    await tx.query("UPDATE campaigns SET tickets_issued=0 WHERE id=?", [campaignId]);
    testTicketsCancelled = tt.length;
  }
  await tx.query("UPDATE campaigns SET state=?, version=version+1 WHERE id=?", [to, campaignId]);
  await tx.query("INSERT INTO campaign_state_events (campaign_id, from_state, to_state, actor_id, reason) VALUES (?,?,?,?,?)", [campaignId, from, to, actorId, reason.slice(0, 300)]);
  await audit(tx, cfg.auditChainKey, { tenantId: c[0].tenant_id, actorId, actorKind: opts.actorKind ?? (actorId ? "user" : "system"), action: "campaign.transition", targetType: "campaign", targetId: campaignId, detail: { from, to, testTicketsCancelled } });
  return { from, to, testTicketsCancelled };
}

/* ============================ Schemas ============================ */

const dt = z.string().datetime({ offset: true }).nullable().optional();
const DraftBody = z
  .object({
    tenantId: z.string().uuid(),
    slug: z.string().regex(/^[a-z0-9-]{3,80}$/),
    title: z.string().min(3).max(140),
    summary: z.string().min(3).max(400),
    description: z.string().max(8000).optional(),
    kind: z.enum(CAMPAIGN_KINDS),
    visualTheme: z.enum(["champagne", "electric", "midnight", "aurora"]).default("champagne"),
    heroImage: z.string().regex(/^\/[a-z0-9/_-]+\.(webp|png|jpg|svg)$/).nullable().optional(),
    startsAt: dt, endsAt: dt, drawAt: dt,
    maxTickets: z.number().int().min(1).max(1_000_000).default(100000),
    winnersCount: z.number().int().min(1).max(20).default(1),
  })
  .strict();
// Campos editáveis num rascunho. tenant, estado, contadores e is_sandbox NÃO estão aqui (mass assignment).
const PatchBody = DraftBody.omit({ tenantId: true, slug: true }).partial().strict();
const PrizeBody = z.object({ position: z.number().int().min(1).max(20), name: z.string().min(2).max(140), description: z.string().max(400).optional(), image: z.string().regex(/^\/[a-z0-9/_-]+\.(webp|png|jpg|svg)$/).optional(), referenceValueCents: z.number().int().min(0).max(100_000_000).optional() }).strict();
const RuleBody = z.object({ ruleTag: z.string().regex(/^[a-z0-9_]{2,32}$/), tenantId: z.string().uuid(), source: z.enum(["partner_payment", "sandbox_order"]), config: EligibilityRuleSchema }).strict();
const TransitionBody = z.object({ to: z.enum(CAMPAIGN_STATES), reason: z.string().max(300).default("") }).strict();
const ComplianceBody = z.object({ item: z.enum(COMPLIANCE_ITEMS.map((x) => x[0]) as [string, ...string[]]), status: z.enum(["pending", "ok", "not_applicable", "blocked"]), note: z.string().max(400).optional() }).strict();

const EDITABLE_STATES: CampaignState[] = ["DRAFT", "SANDBOX_TESTING"];

export function campaignDto(r: any) {
  return {
    id: r.id, tenantId: r.tenant_id, tenantName: r.trade_name ?? null, slug: r.slug, title: r.title, summary: r.summary, description: r.description,
    kind: r.kind, state: r.state, visualTheme: r.visual_theme, heroImage: r.hero_image, startsAt: r.starts_at, endsAt: r.ends_at, drawAt: r.draw_at,
    maxTickets: r.max_tickets, ticketsIssued: r.tickets_issued, winnersCount: r.winners_count, drawMethod: r.draw_method, version: r.version, sandbox: true,
  };
}

export async function loadCampaignFor(db: Pool, actor: Actor, id: string) {
  const [r] = await db.query<any[]>("SELECT c.*, t.trade_name FROM campaigns c JOIN tenants t ON t.id=c.tenant_id WHERE c.id=?", [id]);
  const c = r[0];
  if (!c) throw notFound("Campanha");
  if (actor.tenantIds !== "ALL") {
    // dono OU aderente
    const [p] = await db.query<any[]>(`SELECT 1 FROM campaign_partners WHERE campaign_id=? AND tenant_id IN (${actor.tenantIds.map(() => "?").join(",") || "NULL"})`, [id, ...actor.tenantIds]);
    if (!p.length) throw notFound("Campanha");
  }
  return c;
}

/* ============================ Rotas ============================ */

export function campaignRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  app.get("/api/v1/campaigns", async (req) => {
    const a = requirePerm(req, "campaign.read");
    const q = z.object({ state: z.enum(CAMPAIGN_STATES).optional(), q: z.string().max(80).optional() }).parse(req.query);
    const scope = a.tenantIds === "ALL" ? { sql: "1=1", params: [] as string[] } : tenantScope(a, "cp.tenant_id");
    const params: unknown[] = [...scope.params];
    let where = scope.sql;
    if (q.state) { where += " AND c.state=?"; params.push(q.state); }
    if (q.q) { where += " AND c.title LIKE ?"; params.push(`%${q.q.replace(/[%_\\]/g, "\\$&")}%`); }
    const [r] = await db.query<any[]>(
      `SELECT DISTINCT c.*, t.trade_name FROM campaigns c JOIN tenants t ON t.id=c.tenant_id
         LEFT JOIN campaign_partners cp ON cp.campaign_id=c.id WHERE ${where} ORDER BY c.created_at DESC LIMIT 200`, params);
    return { items: r.map(campaignDto) };
  });

  app.get("/api/v1/campaigns/:id", async (req) => {
    const a = requirePerm(req, "campaign.read");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    const [prizes] = await db.query<any[]>("SELECT id, position, name, description, image, reference_value_cents FROM campaign_prizes WHERE campaign_id=? ORDER BY position", [id]);
    const [partners] = await db.query<any[]>("SELECT cp.tenant_id, cp.role, t.trade_name FROM campaign_partners cp JOIN tenants t ON t.id=cp.tenant_id WHERE cp.campaign_id=?", [id]);
    const [rules] = await db.query<any[]>(`SELECT rule_tag, tenant_id, source, config, version FROM campaign_rules WHERE campaign_id=? AND (${tenantScope(a).sql})`, [id, ...tenantScope(a).params]);
    const [regs] = await db.query<any[]>("SELECT version, sha256, created_at FROM campaign_regulations WHERE campaign_id=? ORDER BY version DESC", [id]);
    const [states] = await db.query<any[]>("SELECT from_state, to_state, reason, created_at FROM campaign_state_events WHERE campaign_id=? ORDER BY id DESC LIMIT 50", [id]);
    return {
      campaign: campaignDto(c), prizes, partners, rules: rules.map((r) => ({ ...r, config: typeof r.config === "string" ? JSON.parse(r.config) : r.config })),
      regulations: regs, stateHistory: states, compliance: await complianceGate(db, id),
    };
  });

  app.post("/api/v1/campaigns", async (req) => {
    const a = requirePerm(req, "campaign.draft");
    const b = DraftBody.parse(req.body);
    assertTenant(a, b.tenantId);
    const id = uuid();
    try {
      await withTx(db, async (tx) => {
        await tx.query(
          `INSERT INTO campaigns (id, tenant_id, slug, title, summary, description, kind, visual_theme, hero_image, starts_at, ends_at, draw_at, max_tickets, winners_count, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id, b.tenantId, b.slug, b.title, b.summary, b.description ?? null, b.kind, b.visualTheme, b.heroImage ?? null,
            b.startsAt ? new Date(b.startsAt) : null, b.endsAt ? new Date(b.endsAt) : null, b.drawAt ? new Date(b.drawAt) : null, b.maxTickets, b.winnersCount, a.userId]);
        await tx.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue, can_view_participants) VALUES (?,?, 'owner', 1, 1)", [id, b.tenantId]);
        await audit(tx, cfg.auditChainKey, { tenantId: b.tenantId, actorId: a.userId, actorKind: "user", action: "campaign.created", targetType: "campaign", targetId: id, detail: { title: b.title } });
      });
    } catch (e) { if (isDup(e, "uq_campaign_slug")) throw new AppError(409, "slug_taken", "Já existe uma campanha com este endereço."); throw e; }
    return { id };
  });

  app.patch("/api/v1/campaigns/:id", async (req) => {
    const a = requirePerm(req, "campaign.draft");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    assertTenant(a, c.tenant_id); // aderente não edita campanha do dono
    if (!EDITABLE_STATES.includes(c.state)) throw new AppError(409, "not_editable", "Só rascunhos e campanhas em teste podem ser editados.");
    const b = PatchBody.parse(req.body);
    const map: Record<string, [string, (v: any) => unknown]> = {
      title: ["title", (v) => v], summary: ["summary", (v) => v], description: ["description", (v) => v], kind: ["kind", (v) => v],
      visualTheme: ["visual_theme", (v) => v], heroImage: ["hero_image", (v) => v], maxTickets: ["max_tickets", (v) => v], winnersCount: ["winners_count", (v) => v],
      startsAt: ["starts_at", (v) => (v ? new Date(v) : null)], endsAt: ["ends_at", (v) => (v ? new Date(v) : null)], drawAt: ["draw_at", (v) => (v ? new Date(v) : null)],
    };
    const sets: string[] = [], vals: unknown[] = [];
    for (const [k, v] of Object.entries(b)) { const m = map[k]; if (m && v !== undefined) { sets.push(`${m[0]}=?`); vals.push(m[1](v)); } }
    if (!sets.length) return { ok: true };
    await withTx(db, async (tx) => {
      await tx.query(`UPDATE campaigns SET ${sets.join(",")}, version=version+1 WHERE id=?`, [...vals, id]);
      await audit(tx, cfg.auditChainKey, { tenantId: c.tenant_id, actorId: a.userId, actorKind: "user", action: "campaign.updated", targetType: "campaign", targetId: id, detail: { fields: Object.keys(b) } });
    });
    return { ok: true };
  });

  app.post("/api/v1/campaigns/:id/prizes", async (req) => {
    const a = requirePerm(req, "campaign.draft");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    assertTenant(a, c.tenant_id);
    if (!EDITABLE_STATES.includes(c.state)) throw new AppError(409, "not_editable", "Campanha não editável.");
    const b = PrizeBody.parse(req.body);
    await db.query(`INSERT INTO campaign_prizes (id, campaign_id, tenant_id, position, name, description, image, reference_value_cents) VALUES (?,?,?,?,?,?,?,?)
                    ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), image=VALUES(image), reference_value_cents=VALUES(reference_value_cents)`,
      [uuid(), id, c.tenant_id, b.position, b.name, b.description ?? null, b.image ?? null, b.referenceValueCents ?? null]);
    await audit(db, cfg.auditChainKey, { tenantId: c.tenant_id, actorId: a.userId, actorKind: "user", action: "campaign.prize_set", targetType: "campaign", targetId: id, detail: { position: b.position } });
    return { ok: true };
  });

  app.post("/api/v1/campaigns/:id/rules", async (req) => {
    const a = requirePerm(req, "campaign.draft");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    const b = RuleBody.parse(req.body);
    assertTenant(a, b.tenantId);
    if (!EDITABLE_STATES.includes(c.state)) throw new AppError(409, "not_editable", "Regras só mudam em rascunho/teste.");
    const [p] = await db.query<any[]>("SELECT 1 FROM campaign_partners WHERE campaign_id=? AND tenant_id=?", [id, b.tenantId]);
    if (!p.length) throw new AppError(400, "not_partner", "Esta empresa não participa da campanha.");
    await db.query(`INSERT INTO campaign_rules (id, campaign_id, tenant_id, rule_tag, source, config) VALUES (?,?,?,?,?,?)
                    ON DUPLICATE KEY UPDATE config=VALUES(config), source=VALUES(source), version=version+1`,
      [uuid(), id, b.tenantId, b.ruleTag, b.source, JSON.stringify(b.config)]);
    await audit(db, cfg.auditChainKey, { tenantId: b.tenantId, actorId: a.userId, actorKind: "user", action: "campaign.rule_set", targetType: "campaign", targetId: id, detail: { ruleTag: b.ruleTag } });
    return { ok: true };
  });

  /** Empresas aderentes (campanha coletiva). Só o dono da campanha (ou Super Admin) adiciona. */
  app.post("/api/v1/campaigns/:id/partners", async (req) => {
    const a = requirePerm(req, "campaign.draft");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    assertTenant(a, c.tenant_id);
    if (!EDITABLE_STATES.includes(c.state)) throw new AppError(409, "not_editable", "Aderentes só mudam em rascunho/teste.");
    const b = z.object({ tenantId: z.string().uuid(), canViewParticipants: z.boolean().default(false) }).strict().parse(req.body);
    if (a.tenantIds !== "ALL") throw new AppError(403, "forbidden", "Somente o Super Admin associa outras empresas nesta versão.");
    const [t] = await db.query<any[]>("SELECT id FROM tenants WHERE id=?", [b.tenantId]);
    if (!t[0]) throw notFound("Empresa");
    await db.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue, can_view_participants) VALUES (?,?, 'participant', 1, ?) ON DUPLICATE KEY UPDATE can_view_participants=VALUES(can_view_participants)", [id, b.tenantId, b.canViewParticipants ? 1 : 0]);
    await audit(db, cfg.auditChainKey, { tenantId: c.tenant_id, actorId: a.userId, actorKind: "user", action: "campaign.partner_added", targetType: "campaign", targetId: id, detail: { partner: b.tenantId } });
    return { ok: true };
  });

  app.post("/api/v1/campaigns/:id/regulations", async (req) => {
    const a = requirePerm(req, "campaign.draft");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    assertTenant(a, c.tenant_id);
    if (!EDITABLE_STATES.includes(c.state)) throw new AppError(409, "not_editable", "Regulamento congelado após agendamento.");
    const { body } = z.object({ body: z.string().min(50).max(200_000) }).strict().parse(req.body);
    const v = await withTx(db, async (tx) => {
      const [[m]] = (await tx.query<any[]>("SELECT COALESCE(MAX(version),0)+1 v FROM campaign_regulations WHERE campaign_id=? FOR UPDATE", [id])) as any;
      await tx.query("INSERT INTO campaign_regulations (id, campaign_id, version, body, sha256, created_by) VALUES (?,?,?,?,?,?)", [uuid(), id, m.v, body, sha256(body), a.userId]);
      await audit(tx, cfg.auditChainKey, { tenantId: c.tenant_id, actorId: a.userId, actorKind: "user", action: "campaign.regulation_version", targetType: "campaign", targetId: id, detail: { version: m.v, sha256: sha256(body) } });
      return m.v;
    });
    return { version: v };
  });

  app.get("/api/v1/campaigns/:id/regulations/:version", async (req) => {
    const a = requirePerm(req, "campaign.read");
    const p = z.object({ id: z.string().uuid(), version: z.coerce.number().int().min(1) }).parse(req.params);
    await loadCampaignFor(db, a, p.id);
    const [r] = await db.query<any[]>("SELECT version, body, sha256, created_at FROM campaign_regulations WHERE campaign_id=? AND version=?", [p.id, p.version]);
    if (!r[0]) throw notFound("Regulamento");
    return r[0];
  });

  app.post("/api/v1/campaigns/:id/compliance", async (req) => {
    const a = requirePerm(req, "campaign.transition");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    assertTenant(a, c.tenant_id);
    const b = ComplianceBody.parse(req.body);
    await db.query("INSERT INTO compliance_checks (campaign_id, item, status, note, updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status), note=VALUES(note), updated_by=VALUES(updated_by)",
      [id, b.item, b.status, b.note ?? null, a.userId]);
    await audit(db, cfg.auditChainKey, { tenantId: c.tenant_id, actorId: a.userId, actorKind: "user", action: "compliance.item_set", targetType: "campaign", targetId: id, detail: { item: b.item, status: b.status } });
    return complianceGate(db, id);
  });

  app.post("/api/v1/campaigns/:id/transition", async (req) => {
    const a = requirePerm(req, "campaign.transition");
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await loadCampaignFor(db, a, id);
    assertTenant(a, c.tenant_id);
    const b = TransitionBody.parse(req.body);
    if (["SNAPSHOT_LOCKED", "DRAWN"].includes(b.to)) throw new AppError(409, "use_draw_engine", "Snapshot e apuração só pelo motor de apuração.");
    return withTx(db, (tx) => transitionInTx(tx, cfg, id, b.to, a.userId, b.reason || "manual"));
  });
}
