// Regressão dos achados da revisão red team (docs/SECURITY_REVIEW.md). Cada teste reproduz o ataque e espera a defesa.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, campaign, paidEvent, participant, session, tenant, type Ctx } from "./helpers.js";
import { ingestPaymentEvent, processPaymentEvent } from "../src/modules/integrations/payment-events.js";
import { audit, verifyAuditChain } from "../src/lib/audit.js";
import { signPartnerRequest } from "../src/modules/integrations/providers.js";
import { withTx } from "../src/db/pool.js";
import { transitionInTx } from "../src/modules/campaigns.js";
import { uuid } from "../src/lib/crypto.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>;
const count = async (sql: string, p: unknown[] = []) => { const [[r]] = (await ctx.db.query<any[]>(sql, p)) as any; return Number(Object.values(r)[0]); };

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "rt-a");
  B = await tenant(ctx, "rt-b");
});
afterAll(async () => { await ctx.app.close(); });

describe("achados da revisão red team", () => {
  it("A1: 40 auditorias simultâneas fora de transação mantêm a cadeia íntegra", async () => {
    await Promise.all(Array.from({ length: 40 }, (_, i) => audit(ctx.db, ctx.cfg.auditChainKey, { actorKind: "system", action: "test.parallel", detail: { i } })));
    const v = await verifyAuditChain(ctx.db, ctx.cfg.auditChainKey);
    expect(v.ok).toBe(true);
    expect(await count("SELECT COUNT(*) FROM audit_logs WHERE action='test.parallel'")).toBe(40);
  });

  it("A2: estorno devolve a capacidade; ciclos de compra+estorno não esgotam a campanha", async () => {
    const camp = await campaign(ctx, A.id, { kind: "SANDBOX_EXPERIMENT", state: "SANDBOX_TESTING", source: "sandbox_order", max: 3 });
    const pid = await participant(ctx, A.id, "rt_cycle");
    const s = await session(ctx, { role: "PARTICIPANT", participantId: pid });
    for (let i = 0; i < 4; i++) {
      const o = await s.call("POST", "/api/v1/sandbox/orders", { campaignId: camp, quantity: 3, idempotencyKey: `rt-cycle-${i}-xxxx` });
      const p = await s.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/pay`, { scenario: "approve" });
      expect(p.body.tickets.length).toBe(3); // ainda há capacidade em cada volta
      await s.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/refund`, {});
    }
    expect(await count("SELECT tickets_issued FROM campaigns WHERE id=?", [camp])).toBe(0);
  });

  it("A3: usuário com papéis diferentes em empresas diferentes não tem sessão aceita", async () => {
    const uid = uuid();
    await ctx.db.query("INSERT INTO users (id, email, display_name, password_hash, totp_enabled) VALUES (?,?,?,?,1)", [uid, `mix+${uid.slice(0, 6)}@test.invalid`, "Misto", "$argon2id$v=19$m=19456,t=2,p=1$x$x"]);
    await ctx.db.query("INSERT INTO tenant_memberships (user_id, tenant_id, role_code) VALUES (?,?,'PARTNER_ADMIN'), (?,?,'PARTNER_FINANCIAL')", [uid, A.id, uid, B.id]);
    const { sha256, token } = await import("../src/lib/crypto.js");
    const tok = token(32);
    await ctx.db.query("INSERT INTO sessions (id, user_id, csrf_hash, mfa_verified, ua_hash, expires_at) VALUES (?,?,?,1,?, NOW(3) + INTERVAL 1 HOUR)", [sha256(tok), uid, "x".repeat(64), sha256("vitest")]);
    const r = await ctx.app.inject({ method: "GET", url: "/api/v1/campaigns", headers: { cookie: `pc_sid=${tok}`, "user-agent": "vitest" } });
    expect(r.statusCode).toBe(401);
  });

  it("A4: exportar CSV de campanha de outra empresa = 404 e não suja a auditoria da vítima", async () => {
    const cA = await campaign(ctx, A.id);
    const sB = await session(ctx, { role: "PARTNER_ADMIN", tenantId: B.id });
    expect((await sB.call("GET", `/api/v1/exports/tickets.csv?campaignId=${cA}`)).status).toBe(404);
    expect(await count("SELECT COUNT(*) FROM audit_logs WHERE action='export.tickets' AND target_id=?", [cA])).toBe(0);
  });

  it("A5: perfil de uma empresa não verifica a cadeia global nem vê fila de outras empresas", async () => {
    const sB = await session(ctx, { role: "AUDITOR", tenantId: B.id });
    expect((await sB.call("GET", "/api/v1/audit/verify")).status).toBe(403);
    const pB = await session(ctx, { role: "PARTNER_ADMIN", tenantId: B.id });
    const ov = await pB.call("GET", "/api/v1/reports/overview");
    expect(ov.status).toBe(200);
    const jobs = Object.values(ov.body.jobs ?? {}).reduce((s: number, x: any) => s + Number(x), 0);
    expect(jobs).toBe(await count("SELECT COUNT(*) FROM integration_jobs WHERE tenant_id=?", [B.id]));
  });

  it("A7: webhook com Content-Type diferente de JSON = 415 (a assinatura precisa cobrir o corpo)", async () => {
    const raw = JSON.stringify(paidEvent("x", "inv_ct"));
    const s = signPartnerRequest(A.key.secret, "");
    const r = await ctx.app.inject({ method: "POST", url: "/api/v1/integrations/partners/payment-events", headers: { "content-type": "text/plain", "x-pc-key": A.key.publicKey, "x-pc-timestamp": s.ts, "x-pc-signature": s.signature }, payload: raw });
    expect(r.statusCode).toBe(415);
  });

  it("A8: teste de isolamento do Lab chega à autorização (nenhum vazamento, nenhum 'csrf')", async () => {
    await campaign(ctx, B.id);
    const s = await session(ctx);
    const r = await s.call("POST", "/api/v1/lab/isolation-test", { attackerTenantId: A.id, victimTenantId: B.id });
    expect(r.status).toBe(200);
    const rows: any[] = r.body.results;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((x) => !x.leaked)).toBe(true);
    expect(rows.filter((x) => x.code === "csrf")).toEqual([]); // nenhuma sonda parou no CSRF
  });

  it("A9: bilhetes emitidos em SANDBOX_TESTING são cancelados ao sair do teste", async () => {
    const c = await campaign(ctx, A.id, { state: "SANDBOX_TESTING" });
    await participant(ctx, A.id, "rt_test");
    const e = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("rt_test", "inv_rt_test") as any);
    await processPaymentEvent(ctx.db, ctx.cfg, e.id);
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=? AND status='valid'", [c])).toBe(1);
    await withTx(ctx.db, (tx) => transitionInTx(tx, ctx.cfg, c, "DRAFT", ctx.adminId, "teste", { skipCompliance: true }));
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=? AND status='valid'", [c])).toBe(0);
    expect(await count("SELECT tickets_issued FROM campaigns WHERE id=?", [c])).toBe(0);
  });

  it("A10: dois invoice.paid da mesma fatura emitem uma vez; estorno antes do pagamento impede a emissão", async () => {
    const c = await campaign(ctx, A.id);
    await participant(ctx, A.id, "rt_dup");
    const e1 = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("rt_dup", "inv_rt_dup", { eventId: "evt_rt_dup_1" }) as any);
    await processPaymentEvent(ctx.db, ctx.cfg, e1.id);
    const e2 = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("rt_dup", "inv_rt_dup", { eventId: "evt_rt_dup_2" }) as any);
    await processPaymentEvent(ctx.db, ctx.cfg, e2.id);
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=?", [c])).toBe(1);

    await participant(ctx, A.id, "rt_ooo");
    const rf = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, { ...paidEvent("rt_ooo", "inv_rt_ooo"), eventId: "evt_rt_ooo_ref", eventType: "invoice.refunded", status: "refunded", paidAt: null } as any);
    await processPaymentEvent(ctx.db, ctx.cfg, rf.id);
    const pd = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("rt_ooo", "inv_rt_ooo", { eventId: "evt_rt_ooo_paid" }) as any);
    await processPaymentEvent(ctx.db, ctx.cfg, pd.id);
    expect(await count("SELECT COUNT(*) FROM tickets t JOIN partner_customer_links l ON l.participant_id=t.participant_id WHERE l.external_customer_id='rt_ooo'")).toBe(0);
  });
});
