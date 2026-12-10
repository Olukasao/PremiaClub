import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { loadConfig, type AppConfig } from "../src/config.js";
import { createPool } from "../src/db/pool.js";
import { buildApp } from "../src/server.js";
import { migrate } from "../src/db/migrate.js";
import { sha256, token, uuid, encrypt, hmac } from "../src/lib/crypto.js";
import { csrfFor } from "../src/modules/auth.js";
import { createPartnerKey } from "../src/modules/admin.js";
import { signPartnerRequest } from "../src/modules/integrations/providers.js";

export type Ctx = { app: FastifyInstance; db: Pool; cfg: AppConfig; adminId: string };

export async function boot(): Promise<Ctx> {
  await migrate("premiaclub_test");
  const cfg = loadConfig();
  if (cfg.db.database !== "premiaclub_test") throw new Error("testes só rodam no banco de teste");
  const db = createPool(cfg.db, 30);
  await wipe(db);
  const adminId = uuid();
  await db.query("INSERT INTO users (id, email, display_name, password_hash, totp_enabled) VALUES (?,?,?,?,1)", [adminId, `admin+${token(4)}@test.invalid`, "Admin Teste", "$argon2id$v=19$m=19456,t=2,p=1$x$x"]);
  await db.query("INSERT INTO user_roles (user_id, role_code) VALUES (?, 'SUPER_ADMIN')", [adminId]);
  const app = await buildApp(cfg, db);
  return { app, db, cfg, adminId };
}

export async function wipe(db: Pool) {
  const c = await db.getConnection();
  await c.query("SET @pc_lab_reset = 1"); await c.query("SET FOREIGN_KEY_CHECKS = 0");
  const [t] = await c.query<any[]>("SELECT table_name n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name NOT IN ('schema_migrations','roles','permissions','role_permissions','feature_flags','system_settings','audit_chain_head')");
  for (const r of t) await c.query(`DELETE FROM \`${r.n}\``);
  await c.query("UPDATE audit_chain_head SET last_hash = REPEAT('0',64)");
  await c.query("SET FOREIGN_KEY_CHECKS = 1"); await c.query("SET @pc_lab_reset = NULL"); c.release();
}

/** Cria sessão já com MFA, opcionalmente simulando papel/empresa/participante. */
export async function session(ctx: Ctx, sim: { role?: string; tenantId?: string; participantId?: string } = {}, opts: { mfa?: boolean; ua?: string } = {}) {
  const tok = token(32); const ua = opts.ua ?? "vitest";
  await ctx.db.query("INSERT INTO sessions (id, user_id, csrf_hash, mfa_verified, ua_hash, expires_at, sim_role, sim_tenant_id, sim_participant_id) VALUES (?,?,?,?,?, NOW(3) + INTERVAL 1 HOUR, ?,?,?)",
    [sha256(tok), ctx.adminId, "x".repeat(64), opts.mfa === false ? 0 : 1, sha256(ua), sim.role ?? null, sim.tenantId ?? null, sim.participantId ?? null]);
  const csrf = csrfFor(ctx.cfg, sha256(tok));
  const call = async (method: string, url: string, payload?: unknown, extra: Record<string, string> = {}) => {
    const r = await ctx.app.inject({ method: method as any, url, headers: { cookie: `pc_sid=${tok}`, "user-agent": ua, "x-csrf-token": csrf, "content-type": "application/json", ...extra }, payload: payload === undefined ? undefined : JSON.stringify(payload) });
    let body: any; try { body = r.json(); } catch { body = r.body; }
    return { status: r.statusCode, body, raw: r.body };
  };
  return { tok, csrf, call };
}

export async function tenant(ctx: Ctx, slug: string) {
  const id = uuid();
  await ctx.db.query("INSERT INTO tenants (id, slug, trade_name) VALUES (?,?,?)", [id, slug, slug]);
  const key = await createPartnerKey(ctx.db, ctx.cfg, id, null);
  return { id, key };
}

export async function participant(ctx: Ctx, tenantId: string, ext: string) {
  const id = uuid();
  await ctx.db.query("INSERT INTO participants (id, public_alias) VALUES (?, ?)", [id, `P ${ext}`]);
  await ctx.db.query("INSERT INTO participant_pii (participant_id, full_name_enc, doc_enc, doc_hash, doc_masked) VALUES (?,?,?,?,?)", [id, encrypt(ctx.cfg.dataKey, "Fulano"), encrypt(ctx.cfg.dataKey, "SBX" + ext), hmac(ctx.cfg.dataKey, "SBX" + ext + id), "SBX•••"]);
  await ctx.db.query("INSERT INTO partner_customer_links (id, tenant_id, participant_id, external_customer_id) VALUES (?,?,?,?)", [uuid(), tenantId, id, ext]);
  return id;
}

export const RULE = { paymentWindow: "on_or_before_due", earlyDays: 1, ticketsPerInvoice: 1, streakBonus: null, maxTicketsPerCustomer: 12, maxTicketsPerContract: 12, requireFullPayment: true, useClearingDate: false, eligibleContractPrefixes: [] };

export async function campaign(ctx: Ctx, tenantId: string, opts: { state?: string; max?: number; rule?: object; kind?: string; winners?: number; source?: string } = {}) {
  const id = uuid();
  await ctx.db.query("INSERT INTO campaigns (id, tenant_id, slug, title, summary, kind, state, max_tickets, winners_count) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, tenantId, `c-${token(5).toLowerCase().replace(/[^a-z0-9]/g, "a")}`, "Campanha teste", "resumo", opts.kind ?? "LOYALTY", opts.state ?? "ACTIVE", opts.max ?? 100000, opts.winners ?? 1]);
  await ctx.db.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue) VALUES (?,?, 'owner', 1)", [id, tenantId]);
  await ctx.db.query("INSERT INTO campaign_rules (id, campaign_id, tenant_id, rule_tag, source, config) VALUES (?,?,?,?,?,?)", [uuid(), id, tenantId, "on_time", opts.source ?? "partner_payment", JSON.stringify({ ...RULE, ...(opts.rule ?? {}) })]);
  return id;
}

export function paidEvent(ext: string, inv: string, o: Partial<{ due: string; paidAt: string; amount: number; status: string; eventId: string }> = {}) {
  return { eventId: o.eventId ?? `evt_${inv}`, externalCustomerId: ext, externalContractId: `ctr_${ext}`, externalInvoiceId: inv, eventType: "invoice.paid", dueDate: o.due ?? "2027-01-10", paidAt: o.paidAt ?? "2027-01-09T10:00:00-03:00", amountInCents: o.amount ?? 12990, amountPaidInCents: o.amount ?? 12990, status: o.status ?? "paid" };
}

export async function post(ctx: Ctx, key: { publicKey: string; secret: string }, body: unknown, o: { ts?: number; sig?: string; raw?: string } = {}) {
  const raw = o.raw ?? JSON.stringify(body);
  const s = signPartnerRequest(key.secret, raw, o.ts);
  const r = await ctx.app.inject({ method: "POST", url: "/api/v1/integrations/partners/payment-events", headers: { "content-type": "application/json", "x-pc-key": key.publicKey, "x-pc-timestamp": s.ts, "x-pc-signature": o.sig ?? s.signature }, payload: raw });
  return { status: r.statusCode, body: r.json() as any, ts: s.ts, sig: s.signature };
}
