import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError, notFound } from "../lib/errors.js";
import { audit, verifyAuditChain } from "../lib/audit.js";
import { encrypt, sha256, token, uuid, decrypt } from "../lib/crypto.js";
import { withTx } from "../db/pool.js";
import { assertTenant, requirePerm, tenantScope } from "./auth.js";
import { DrawEngine } from "./draw.js";
import { loadCampaignFor } from "./campaigns.js";
import { assertMockUrl } from "./integrations/providers.js";

const Id = z.object({ id: z.string().uuid() });
const n = (v: any) => Number(v ?? 0);

export function adminRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  /* ------------------------------- Empresas ------------------------------- */
  app.get("/api/v1/tenants", async (req) => {
    const a = requirePerm(req, "tenant.read");
    const s = tenantScope(a, "t.id");
    const [r] = await db.query<any[]>(
      `SELECT t.*, (SELECT COUNT(*) FROM partner_customer_links l WHERE l.tenant_id=t.id) participants,
              (SELECT COUNT(*) FROM campaign_partners cp WHERE cp.tenant_id=t.id) campaigns,
              (SELECT COUNT(*) FROM tickets k WHERE k.tenant_id=t.id AND k.status='valid') tickets
         FROM tenants t WHERE ${s.sql} ORDER BY t.created_at`, s.params);
    return { items: r.map((t) => ({ id: t.id, slug: t.slug, name: t.trade_name, legalIdMasked: t.legal_id_masked, brandColor: t.brand_color, logoText: t.logo_text, status: t.status, participants: n(t.participants), campaigns: n(t.campaigns), tickets: n(t.tickets), sandbox: true })) };
  });

  app.post("/api/v1/tenants", async (req) => {
    const a = requirePerm(req, "platform.manage");
    const b = z.object({ slug: z.string().regex(/^[a-z0-9-]{3,64}$/), name: z.string().min(2).max(120), brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional() }).strict().parse(req.body);
    const id = uuid();
    await withTx(db, async (tx) => {
      await tx.query("INSERT INTO tenants (id, slug, trade_name, brand_color, logo_text, status) VALUES (?,?,?,?,?, 'demo')", [id, b.slug, b.name, b.brandColor ?? "#467BFF", b.name.slice(0, 2).toUpperCase()]);
      await audit(tx, cfg.auditChainKey, { tenantId: id, actorId: a.userId, actorKind: "user", action: "tenant.created", targetType: "tenant", targetId: id });
    });
    return { id };
  });

  /* ------------------------------- Participantes ------------------------------- */
  app.get("/api/v1/participants", async (req) => {
    const a = requirePerm(req, "participant.read");
    const q = z.object({ tenantId: z.string().uuid().optional(), q: z.string().max(60).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) }).parse(req.query);
    if (q.tenantId) assertTenant(a, q.tenantId);
    const s = tenantScope(a, "l.tenant_id");
    const params: unknown[] = [...s.params];
    let where = s.sql;
    if (q.tenantId) { where += " AND l.tenant_id=?"; params.push(q.tenantId); }
    if (q.q) { where += " AND (p.public_alias LIKE ? OR l.external_customer_id LIKE ?)"; const like = `%${q.q.replace(/[%_\\]/g, "\\$&")}%`; params.push(like, like); }
    const [[cnt]] = (await db.query<any[]>(`SELECT COUNT(*) c FROM partner_customer_links l JOIN participants p ON p.id=l.participant_id WHERE ${where}`, params)) as any;
    const [r] = await db.query<any[]>(
      `SELECT p.id, p.public_alias, p.city, pii.doc_masked, l.external_customer_id, t.trade_name, l.tenant_id,
              (SELECT COUNT(*) FROM tickets k WHERE k.participant_id=p.id AND k.tenant_id=l.tenant_id AND k.status='valid') tickets
         FROM partner_customer_links l JOIN participants p ON p.id=l.participant_id JOIN tenants t ON t.id=l.tenant_id
         LEFT JOIN participant_pii pii ON pii.participant_id=p.id
        WHERE ${where} ORDER BY p.public_alias LIMIT 50 OFFSET ?`, [...params, (q.page - 1) * 50]);
    return { total: n(cnt.c), page: q.page, pageSize: 50, items: r.map((x) => ({ id: x.id, alias: x.public_alias, city: x.city, docMasked: x.doc_masked, externalCustomerId: x.external_customer_id, tenant: x.trade_name, tenantId: x.tenant_id, tickets: n(x.tickets) })) };
  });

  /** LGPD: exportação dos dados pessoais (somente Super Admin real, auditado). */
  app.get("/api/v1/participants/:id/export", async (req) => {
    const a = requirePerm(req, "platform.manage");
    const { id } = Id.parse(req.params);
    const [p] = await db.query<any[]>("SELECT p.*, pii.full_name_enc, pii.doc_masked, pii.email_enc FROM participants p LEFT JOIN participant_pii pii ON pii.participant_id=p.id WHERE p.id=?", [id]);
    if (!p[0]) throw notFound("Participante");
    const [t] = await db.query<any[]>("SELECT lucky_number, status, issued_at, campaign_id FROM tickets WHERE participant_id=?", [id]);
    const [c] = await db.query<any[]>("SELECT purpose, legal_basis, granted, version, created_at FROM participant_consents WHERE participant_id=?", [id]);
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "lgpd.export", targetType: "participant", targetId: id });
    return { sandbox: true, participant: { alias: p[0].public_alias, city: p[0].city, fullName: p[0].full_name_enc ? decrypt(cfg.dataKey, p[0].full_name_enc) : null, docMasked: p[0].doc_masked, email: p[0].email_enc ? decrypt(cfg.dataKey, p[0].email_enc) : null }, tickets: t, consents: c };
  });

  app.post("/api/v1/participants/:id/anonymize", async (req) => {
    const a = requirePerm(req, "platform.manage");
    const { id } = Id.parse(req.params);
    await withTx(db, async (tx) => {
      const [p] = await tx.query<any[]>("SELECT id FROM participants WHERE id=? FOR UPDATE", [id]);
      if (!p[0]) throw notFound("Participante");
      await tx.query("UPDATE participants SET public_alias='Participante anonimizado', city=NULL, anonymized_at=NOW(3) WHERE id=?", [id]);
      await tx.query("DELETE FROM participant_pii WHERE participant_id=?", [id]);
      await audit(tx, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "lgpd.anonymize", targetType: "participant", targetId: id });
    });
    return { ok: true };
  });

  /* ------------------------------- Bilhetes ------------------------------- */
  app.get("/api/v1/tickets", async (req) => {
    const a = requirePerm(req, "ticket.read");
    const q = z.object({ campaignId: z.string().uuid().optional(), status: z.enum(["valid", "cancelled"]).optional(), number: z.coerce.number().int().min(0).max(9_999_999).optional(), page: z.coerce.number().int().min(1).max(100_000).default(1) }).parse(req.query);
    const s = tenantScope(a, "t.tenant_id");
    const params: unknown[] = [...s.params];
    let where = s.sql;
    if (q.campaignId) { where += " AND t.campaign_id=?"; params.push(q.campaignId); }
    if (q.status) { where += " AND t.status=?"; params.push(q.status); }
    if (q.number !== undefined) { where += " AND t.lucky_number=?"; params.push(q.number); }
    const [[cnt]] = (await db.query<any[]>(`SELECT COUNT(*) c FROM tickets t WHERE ${where}`, params)) as any;
    const [r] = await db.query<any[]>(
      `SELECT t.id, t.lucky_number, t.status, t.source, t.issued_at, t.verification_code, c.title campaign, tn.trade_name partner, p.public_alias
         FROM tickets t JOIN campaigns c ON c.id=t.campaign_id JOIN tenants tn ON tn.id=t.tenant_id JOIN participants p ON p.id=t.participant_id
        WHERE ${where} ORDER BY t.issued_at DESC LIMIT 50 OFFSET ?`, [...params, (q.page - 1) * 50]);
    return { total: n(cnt.c), page: q.page, pageSize: 50, items: r };
  });

  /* ------------------------------- Prêmios / Financeiro ------------------------------- */
  app.get("/api/v1/prizes", async (req) => {
    const a = requirePerm(req, "campaign.read");
    const s = tenantScope(a, "c.tenant_id");
    const [r] = await db.query<any[]>(`SELECT p.id, p.position, p.name, p.description, p.image, p.reference_value_cents, c.id campaign_id, c.title, c.state, c.draw_at, tn.trade_name,
        (SELECT w.public_alias FROM winners w WHERE w.prize_id = p.id LIMIT 1) winner
      FROM campaign_prizes p JOIN campaigns c ON c.id=p.campaign_id JOIN tenants tn ON tn.id=c.tenant_id WHERE ${s.sql} ORDER BY c.draw_at, p.position`, s.params);
    return { items: r };
  });
  app.get("/api/v1/finance/events", async (req) => {
    const a = requirePerm(req, "finance.read");
    const q = z.object({ decision: z.enum(["eligible", "ineligible", "limit_reached", "duplicate", "campaign_closed"]).optional(), page: z.coerce.number().int().min(1).max(10000).default(1) }).parse(req.query);
    const s = tenantScope(a, "e.tenant_id");
    const params: unknown[] = [...s.params]; let where = s.sql;
    if (q.decision) { where += " AND e.decision=?"; params.push(q.decision); }
    const [r] = await db.query<any[]>(`SELECT e.id, e.decision, e.reason, e.tickets_granted, e.created_at, c.title, pe.external_invoice_id, pe.due_date, pe.paid_at, pe.amount_cents, pe.event_type, tn.trade_name
      FROM eligibility_events e JOIN campaigns c ON c.id=e.campaign_id JOIN payment_events pe ON pe.id=e.payment_event_id JOIN tenants tn ON tn.id=e.tenant_id
      WHERE ${where} ORDER BY e.id DESC LIMIT 50 OFFSET ?`, [...params, (q.page - 1) * 50]);
    const [agg] = await db.query<any[]>(`SELECT e.decision, COUNT(*) c, SUM(e.tickets_granted) t FROM eligibility_events e WHERE ${s.sql} GROUP BY e.decision`, s.params);
    const so = tenantScope(a, "o.tenant_id");
    const [orders] = await db.query<any[]>(`SELECT o.status, COUNT(*) c, SUM(o.total_cents) total FROM sandbox_orders o WHERE ${so.sql} GROUP BY o.status`, so.params);
    return { items: r, decisions: agg.map((x) => ({ decision: x.decision, count: n(x.c), tickets: n(x.t) })), orders: orders.map((x) => ({ status: x.status, count: n(x.c), totalCents: n(x.total) })), page: q.page };
  });

  /* ------------------------------- Apuração ------------------------------- */
  app.post("/api/v1/campaigns/:id/snapshot", async (req) => {
    const a = requirePerm(req, "draw.execute");
    const { id } = Id.parse(req.params);
    return DrawEngine.lockSnapshot(db, cfg, id, a.userId);
  });
  app.post("/api/v1/campaigns/:id/draw", async (req) => {
    const a = requirePerm(req, "draw.execute");
    const { id } = Id.parse(req.params);
    z.object({}).strict().parse(req.body ?? {}); // não aceita parâmetros: ninguém escolhe contemplado
    return DrawEngine.execute(db, cfg, id, a.userId);
  });
  app.get("/api/v1/campaigns/:id/draw", async (req) => {
    const a = requirePerm(req, "draw.read");
    const { id } = Id.parse(req.params);
    const [c] = await db.query<any[]>("SELECT tenant_id FROM campaigns WHERE id=?", [id]);
    if (!c[0]) throw notFound("Campanha");
    assertTenant(a, c[0].tenant_id);
    const [d] = await db.query<any[]>("SELECT d.id, d.executed_at, v.report, v.report_sha256 FROM draws d JOIN verification_records v ON v.draw_id=d.id WHERE d.campaign_id=?", [id]);
    if (!d[0]) return { drawn: false };
    return { drawn: true, drawId: d[0].id, executedAt: d[0].executed_at, report: typeof d[0].report === "string" ? JSON.parse(d[0].report) : d[0].report, reportSha256: d[0].report_sha256 };
  });
  app.get("/api/v1/draws", async (req) => {
    const a = requirePerm(req, "draw.read");
    const s = tenantScope(a, "c.tenant_id");
    const [r] = await db.query<any[]>(
      `SELECT c.id campaign_id, c.title, c.state, c.draw_at, c.tickets_issued, d.id draw_id, d.executed_at, ds.canonical_sha256, ds.entries_count, tn.trade_name
         FROM campaigns c JOIN tenants tn ON tn.id=c.tenant_id LEFT JOIN draws d ON d.campaign_id=c.id LEFT JOIN draw_snapshots ds ON ds.campaign_id=c.id
        WHERE ${s.sql} AND c.state IN ('CLOSED','SNAPSHOT_LOCKED','DRAWN','ACTIVE','PAUSED') ORDER BY c.draw_at`, s.params);
    return { items: r };
  });

  /* ------------------------------- Relatórios ------------------------------- */
  app.get("/api/v1/reports/overview", async (req) => {
    const a = requirePerm(req, "tenant.read");
    const s = tenantScope(a);
    const q1 = async (sql: string) => { const [[r]] = (await db.query<any[]>(sql.replaceAll("$SCOPE", s.sql), s.params)) as any; return r; };
    const scopeTenants = a.tenantIds === "ALL" ? { sql: "1=1", params: [] } : tenantScope(a, "id");
    const [[ten]] = (await db.query<any[]>(`SELECT COUNT(*) total, SUM(status IN ('demo','active')) active FROM tenants WHERE ${scopeTenants.sql}`, scopeTenants.params)) as any;
    const tk = await q1("SELECT COUNT(*) total, SUM(status='valid') valid, SUM(status='cancelled') cancelled, COUNT(DISTINCT participant_id) participants FROM tickets WHERE $SCOPE");
    const pe = await q1("SELECT COUNT(*) total, SUM(processing='processed') processed, SUM(processing IN ('failed','dead')) failed FROM payment_events WHERE $SCOPE");
    const el = await q1("SELECT SUM(decision='eligible') eligible, COUNT(*) total FROM eligibility_events WHERE $SCOPE");
    const od = await q1("SELECT COUNT(*) total, SUM(status='approved') approved, SUM(CASE WHEN status='approved' THEN total_cents ELSE 0 END) revenue FROM sandbox_orders WHERE $SCOPE");
    const cp = await q1("SELECT COUNT(*) total, SUM(state IN ('ACTIVE','SANDBOX_TESTING')) active, SUM(state='DRAWN') drawn FROM campaigns WHERE $SCOPE");
    const lk = await q1("SELECT COUNT(*) total FROM partner_customer_links WHERE $SCOPE");
    const [[sec]] = (await db.query<any[]>(`SELECT COUNT(*) c FROM security_events WHERE ${s.sql} AND severity IN ('high','critical') AND created_at > NOW(3) - INTERVAL 7 DAY`, s.params)) as any;
    const [series] = await db.query<any[]>(`SELECT DATE(issued_at) d, COUNT(*) c FROM tickets WHERE ${s.sql} AND issued_at > NOW(3) - INTERVAL 30 DAY GROUP BY DATE(issued_at) ORDER BY d`, s.params);
    const [jobs] = await db.query<any[]>(`SELECT status, COUNT(*) c FROM integration_jobs WHERE ${s.sql} GROUP BY status`, s.params); // por empresa (achado A5)
    return {
      sandbox: true,
      tenants: { total: n(ten.total), active: n(ten.active) },
      participants: n(lk.total),
      tickets: { total: n(tk.total), valid: n(tk.valid), cancelled: n(tk.cancelled), holders: n(tk.participants) },
      campaigns: { total: n(cp.total), active: n(cp.active), drawn: n(cp.drawn) },
      paymentEvents: { total: n(pe.total), processed: n(pe.processed), failed: n(pe.failed) },
      eligibilityRate: n(el.total) ? n(el.eligible) / n(el.total) : 0,
      orders: { total: n(od.total), approved: n(od.approved), conversion: n(od.total) ? n(od.approved) / n(od.total) : 0, fictitiousRevenueCents: n(od.revenue) },
      securityAlerts7d: a.role === "SUPER_ADMIN" || a.role === "AUDITOR" ? n(sec.c) : null,
      ticketsPerDay: series.map((x) => ({ day: x.d, count: n(x.c) })),
      jobs: Object.fromEntries(jobs.map((j) => [j.status, n(j.c)])),
    };
  });

  /** Indicadores de pontualidade do parceiro (dados SINTÉTICOS do MockSGP). */
  app.get("/api/v1/reports/partner/:id", async (req) => {
    const a = requirePerm(req, "finance.read");
    const { id } = Id.parse(req.params);
    assertTenant(a, id);
    const [m] = await db.query<any[]>(
      `SELECT DATE_FORMAT(due_date, '%Y-%m') month, COUNT(*) invoices,
              SUM(status='paid' AND paid_at IS NOT NULL AND DATE(CONVERT_TZ(paid_at,'+00:00','-03:00')) <= due_date) on_time,
              SUM(status='paid' AND paid_at IS NOT NULL AND DATE(CONVERT_TZ(paid_at,'+00:00','-03:00')) > due_date) late,
              SUM(status IN ('open','partial')) open_or_partial
         FROM sandbox_invoices WHERE tenant_id=? GROUP BY month ORDER BY month`, [id]);
    const [[tk]] = (await db.query<any[]>("SELECT COUNT(*) issued, COUNT(DISTINCT participant_id) holders FROM tickets WHERE tenant_id=? AND status='valid'", [id])) as any;
    const [[campStart]] = (await db.query<any[]>("SELECT DATE_FORMAT(MIN(starts_at), '%Y-%m') m FROM campaigns c JOIN campaign_partners cp ON cp.campaign_id=c.id WHERE cp.tenant_id=? AND c.starts_at IS NOT NULL", [id])) as any;
    const [ie] = await db.query<any[]>("SELECT kind, outcome, http_status, created_at FROM integration_events WHERE tenant_id=? ORDER BY id DESC LIMIT 30", [id]);
    return {
      sandbox: true, syntheticData: true, campaignStartMonth: campStart?.m ?? null,
      months: m.map((x) => ({ month: x.month, invoices: n(x.invoices), onTime: n(x.on_time), late: n(x.late), openOrPartial: n(x.open_or_partial), onTimeRate: n(x.invoices) ? n(x.on_time) / n(x.invoices) : 0 })),
      tickets: { issued: n(tk.issued), holders: n(tk.holders) },
      integrationLog: ie,
      note: "Pontualidade antecipa recebimento, mas não equivale a aumento de faturamento ou lucro.",
    };
  });

  /* ------------------------------- Auditoria / Segurança ------------------------------- */
  app.get("/api/v1/audit", async (req) => {
    const a = requirePerm(req, "audit.read");
    const q = z.object({ action: z.string().max(64).optional(), before: z.coerce.number().int().optional() }).parse(req.query);
    const s = tenantScope(a);
    const params: unknown[] = [...s.params];
    let where = s.sql;
    if (q.action) { where += " AND action LIKE ?"; params.push(`${q.action.replace(/[%_\\]/g, "\\$&")}%`); }
    if (q.before) { where += " AND id < ?"; params.push(q.before); }
    const [r] = await db.query<any[]>(`SELECT id, tenant_id, actor_id, actor_kind, action, target_type, target_id, detail, hash, created_at FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT 100`, params);
    return { items: r };
  });
  app.get("/api/v1/audit/verify", async (req) => {
    const a = requirePerm(req, "audit.read");
    // A cadeia é global: só quem enxerga todas as empresas verifica (achado A5).
    if (a.tenantIds !== "ALL") throw new AppError(403, "forbidden", "Acesso negado.");
    return verifyAuditChain(db, cfg.auditChainKey);
  });
  app.get("/api/v1/security/events", async (req) => {
    const a = requirePerm(req, "audit.read");
    if (a.tenantIds !== "ALL") throw new AppError(403, "forbidden", "Acesso negado.");
    const [r] = await db.query<any[]>("SELECT id, kind, severity, tenant_id, detail, created_at FROM security_events ORDER BY id DESC LIMIT 100");
    const [flags] = await db.query<any[]>("SELECT flag, enabled, locked, description FROM feature_flags ORDER BY flag");
    return { items: r, flags };
  });

  /* ------------------------------- Integrações ------------------------------- */
  app.get("/api/v1/integrations", async (req) => {
    const a = requirePerm(req, "integration.manage");
    const s = tenantScope(a, "k.tenant_id");
    const [keys] = await db.query<any[]>(`SELECT k.id, k.tenant_id, t.trade_name, k.key_prefix, k.scopes, k.created_at, k.revoked_at, k.last_used_at FROM partner_api_keys k JOIN tenants t ON t.id=k.tenant_id WHERE ${s.sql} ORDER BY k.created_at DESC`, s.params);
    const s2 = tenantScope(a, "w.tenant_id");
    const [hooks] = await db.query<any[]>(`SELECT w.id, w.tenant_id, w.url, w.events, w.active FROM webhook_endpoints w WHERE ${s2.sql}`, s2.params);
    const s3 = tenantScope(a, "tenant_id");
    const [events] = await db.query<any[]>(`SELECT id, tenant_id, direction, kind, outcome, http_status, created_at FROM integration_events WHERE ${s3.sql} ORDER BY id DESC LIMIT 50`, s3.params);
    const [dead] = await db.query<any[]>(`SELECT id, kind, error, created_at FROM dead_letter_events WHERE ${s3.sql} ORDER BY id DESC LIMIT 20`, s3.params);
    return { keys, webhooks: hooks, events, deadLetters: dead, providers: ["MockSGPProvider", "PartnerPaymentEventProvider", "MockSSOProvider", "MockNotificationProvider", "MockPaymentProvider"] };
  });

  /** Cria (ou roda) uma chave de parceiro. O segredo aparece UMA vez na resposta. */
  app.post("/api/v1/tenants/:id/api-keys", async (req) => {
    const a = requirePerm(req, "integration.manage");
    const { id } = Id.parse(req.params);
    assertTenant(a, id);
    const b = z.object({ rotateFrom: z.string().uuid().optional() }).strict().parse(req.body ?? {});
    const created = await createPartnerKey(db, cfg, id, a.userId, b.rotateFrom);
    return { ...created, warning: "Guarde o segredo agora; ele não será exibido de novo. Apenas para o sandbox." };
  });
  app.post("/api/v1/api-keys/:id/revoke", async (req) => {
    const a = requirePerm(req, "integration.manage");
    const { id } = Id.parse(req.params);
    const [k] = await db.query<any[]>("SELECT tenant_id FROM partner_api_keys WHERE id=?", [id]);
    if (!k[0]) throw notFound("Chave");
    assertTenant(a, k[0].tenant_id);
    await db.query("UPDATE partner_api_keys SET revoked_at=NOW(3) WHERE id=? AND revoked_at IS NULL", [id]);
    await audit(db, cfg.auditChainKey, { tenantId: k[0].tenant_id, actorId: a.userId, actorKind: "user", action: "integration.key_revoked", targetType: "api_key", targetId: id });
    return { ok: true };
  });
  app.post("/api/v1/tenants/:id/webhooks", async (req) => {
    const a = requirePerm(req, "integration.manage");
    const { id } = Id.parse(req.params);
    assertTenant(a, id);
    const b = z.object({ url: z.string().max(300), events: z.array(z.enum(["ticket.issued", "draw.completed", "campaign.state_changed"])).min(1) }).strict().parse(req.body);
    try { assertMockUrl(b.url); } catch { throw new AppError(400, "mock_only", "No sandbox só são aceitas URLs mock:// (nenhuma chamada externa é feita)."); }
    const wid = uuid();
    await db.query("INSERT INTO webhook_endpoints (id, tenant_id, url, secret_enc, events) VALUES (?,?,?,?,?)", [wid, id, b.url, encrypt(cfg.dataKey, token(32)), JSON.stringify(b.events)]);
    await audit(db, cfg.auditChainKey, { tenantId: id, actorId: a.userId, actorKind: "user", action: "integration.webhook_created", targetType: "webhook", targetId: wid });
    return { id: wid };
  });

  /* ------------------------------- Notificações / CMS ------------------------------- */
  app.get("/api/v1/notifications", async (req) => {
    const a = requirePerm(req, "platform.manage");
    void a;
    const [r] = await db.query<any[]>("SELECT n.id, n.channel, n.title, n.body, n.created_at, p.public_alias FROM notifications n LEFT JOIN participants p ON p.id=n.participant_id ORDER BY n.created_at DESC LIMIT 100");
    return { items: r, externalDelivery: false };
  });
  app.get("/api/v1/content", async (req) => {
    requirePerm(req, "campaign.read");
    const [r] = await db.query<any[]>("SELECT slug, status, title, body, version, updated_at FROM content_pages ORDER BY slug, status");
    return { items: r };
  });
  app.put("/api/v1/content/:slug", async (req) => {
    const a = requirePerm(req, "platform.manage");
    const { slug } = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,64}$/) }).parse(req.params);
    const b = z.object({ title: z.string().min(1).max(140), body: z.record(z.string().max(40), z.union([z.string().max(4000), z.array(z.object({ q: z.string().max(300), a: z.string().max(2000) }).strict()).max(40)])), publish: z.boolean().default(false) }).strict().parse(req.body);
    const status = b.publish ? "published_sandbox" : "draft";
    await db.query("INSERT INTO content_pages (slug, status, title, body, updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title), body=VALUES(body), version=version+1, updated_by=VALUES(updated_by)",
      [slug, status, b.title, JSON.stringify(b.body), a.userId]);
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "content.saved", targetType: "content", targetId: slug, detail: { status } });
    return { ok: true, status };
  });

  /* ------------------------------- Busca global / exportação ------------------------------- */
  app.get("/api/v1/search", async (req) => {
    const a = requirePerm(req, "campaign.read");
    const { q } = z.object({ q: z.string().min(2).max(60) }).parse(req.query);
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    const s = tenantScope(a, "c.tenant_id");
    const [camps] = await db.query<any[]>(`SELECT c.id, c.title label, 'campaign' type FROM campaigns c WHERE ${s.sql} AND c.title LIKE ? LIMIT 8`, [...s.params, like]);
    const st = tenantScope(a, "t.id");
    const [tens] = await db.query<any[]>(`SELECT t.id, t.trade_name label, 'tenant' type FROM tenants t WHERE ${st.sql} AND t.trade_name LIKE ? LIMIT 5`, [...st.params, like]);
    const num = /^\d{1,7}$/.test(q.replace(".", "")) ? Number(q.replace(".", "")) : null;
    let tks: any[] = [];
    if (num !== null) { const sk = tenantScope(a, "t.tenant_id"); [tks] = await db.query<any[]>(`SELECT t.id, CONCAT('Bilhete ', LPAD(t.lucky_number,6,'0'), ' · ', c.title) label, 'ticket' type FROM tickets t JOIN campaigns c ON c.id=t.campaign_id WHERE ${sk.sql} AND t.lucky_number=? LIMIT 8`, [...sk.params, num]); }
    return { items: [...camps, ...tens, ...tks] };
  });

  app.get("/api/v1/exports/tickets.csv", async (req, reply) => {
    const a = requirePerm(req, "export.run");
    const q = z.object({ campaignId: z.string().uuid() }).parse(req.query);
    // Dono ou aderente; campanha de outra empresa = 404, sem registrar auditoria na empresa alheia (achado A4).
    const camp = await loadCampaignFor(db, a, q.campaignId);
    const s = tenantScope(a, "t.tenant_id");
    const [r] = await db.query<any[]>(`SELECT t.lucky_number, t.status, t.source, t.issued_at, t.verification_code, tn.trade_name, p.public_alias FROM tickets t JOIN tenants tn ON tn.id=t.tenant_id JOIN participants p ON p.id=t.participant_id WHERE t.campaign_id=? AND ${s.sql} ORDER BY t.lucky_number`, [q.campaignId, ...s.params]);
    await audit(db, cfg.auditChainKey, { tenantId: camp.tenant_id, actorId: a.userId, actorKind: "user", action: "export.tickets", targetType: "campaign", targetId: q.campaignId, detail: { rows: r.length } });
    const esc = (v: unknown) => { const s = String(v ?? ""); const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s; return `"${safe.replace(/"/g, '""')}"`; }; // anti CSV-injection
    const csv = ["numero,status,origem,emitido_em,verificacao,parceiro,participante", ...r.map((x) => [String(x.lucky_number).padStart(6, "0"), x.status, x.source, new Date(x.issued_at).toISOString(), x.verification_code, x.trade_name, x.public_alias].map(esc).join(","))].join("\n");
    reply.header("content-type", "text/csv; charset=utf-8").header("content-disposition", `attachment; filename="bilhetes-sandbox-${q.campaignId.slice(0, 8)}.csv"`);
    return "# SANDBOX — SEM VALIDADE COMERCIAL\n" + csv;
  });
}

export async function createPartnerKey(db: Pool, cfg: AppConfig, tenantId: string, actorId: string | null, rotateFrom?: string, scopes: string[] = ["payment_events:write"]) {
  const id = uuid();
  const publicKey = `pk_sbx_${token(18)}`;
  const secret = `whsec_sbx_${token(32)}`;
  await withTx(db, async (tx) => {
    if (rotateFrom) {
      const [old] = await tx.query<any[]>("SELECT tenant_id FROM partner_api_keys WHERE id=? FOR UPDATE", [rotateFrom]);
      if (!old[0] || old[0].tenant_id !== tenantId) throw notFound("Chave");
      await tx.query("UPDATE partner_api_keys SET revoked_at = NOW(3) WHERE id=?", [rotateFrom]);
    }
    await tx.query("INSERT INTO partner_api_keys (id, tenant_id, key_prefix, key_hash, hmac_secret_enc, scopes, rotated_from) VALUES (?,?,?,?,?,?,?)",
      [id, tenantId, publicKey.slice(0, 14), sha256(publicKey), encrypt(cfg.dataKey, secret), JSON.stringify(scopes), rotateFrom ?? null]);
    await audit(tx, cfg.auditChainKey, { tenantId, actorId, actorKind: actorId ? "user" : "system", action: rotateFrom ? "integration.key_rotated" : "integration.key_created", targetType: "api_key", targetId: id });
  });
  return { id, publicKey, secret };
}
