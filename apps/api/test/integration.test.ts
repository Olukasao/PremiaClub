import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, campaign, paidEvent, participant, post, session, tenant, type Ctx } from "./helpers.js";
import { ingestPaymentEvent, processPaymentEvent } from "../src/modules/integrations/payment-events.js";
import { DrawEngine } from "../src/modules/draw.js";
import { verifyAuditChain } from "../src/lib/audit.js";
import { withTx } from "../src/db/pool.js";
import { TicketIssuanceEngine } from "../src/modules/issuance.js";
import { uuid } from "../src/lib/crypto.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>;
const count = async (sql: string, p: unknown[] = []) => { const [[r]] = (await ctx.db.query<any[]>(sql, p)) as any; return Number(Object.values(r)[0]); };

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "empresa-a");
  B = await tenant(ctx, "empresa-b");
});
afterAll(async () => { await ctx.app.close(); });

/* ------------------------------------------------------------------ */
describe("webhook de pagamentos (HMAC, replay, idempotência)", () => {
  it("aceita evento assinado e processa um bilhete", async () => {
    const c = await campaign(ctx, A.id);
    await participant(ctx, A.id, "cust_ok");
    const r = await post(ctx, A.key, paidEvent("cust_ok", "inv_ok"));
    expect(r.status).toBe(202);
    const s = await processPaymentEvent(ctx.db, ctx.cfg, r.body.id);
    expect(s.issued).toBe(1);
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=?", [c])).toBe(1);
  });
  it("assinatura inválida → 401", async () => {
    expect((await post(ctx, A.key, paidEvent("x", "inv_bad"), { sig: "0".repeat(64) })).status).toBe(401);
  });
  it("corpo adulterado depois de assinado → 401", async () => {
    const body = paidEvent("x", "inv_tamper"); const raw = JSON.stringify(body);
    const signed = await import("../src/modules/integrations/providers.js").then((m) => m.signPartnerRequest(A.key.secret, raw));
    const r = await ctx.app.inject({ method: "POST", url: "/api/v1/integrations/partners/payment-events", headers: { "content-type": "application/json", "x-pc-key": A.key.publicKey, "x-pc-timestamp": signed.ts, "x-pc-signature": signed.signature }, payload: raw.replace("12990", "1") });
    expect(r.statusCode).toBe(401);
  });
  it("timestamp fora da janela → 401", async () => {
    expect((await post(ctx, A.key, paidEvent("x", "inv_old"), { ts: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(401);
  });
  it("replay da mesma assinatura → 409", async () => {
    const body = paidEvent("x", "inv_replay"); const raw = JSON.stringify(body);
    const first = await post(ctx, A.key, body, { raw });
    expect(first.status).toBe(202);
    const r = await ctx.app.inject({ method: "POST", url: "/api/v1/integrations/partners/payment-events", headers: { "content-type": "application/json", "x-pc-key": A.key.publicKey, "x-pc-timestamp": first.ts, "x-pc-signature": first.sig }, payload: raw });
    expect(r.statusCode).toBe(409);
  });
  it("tenant vem da credencial: tenantId no corpo é rejeitado (422)", async () => {
    expect((await post(ctx, A.key, { ...paidEvent("x", "inv_mass"), tenantId: B.id })).status).toBe(422);
  });
  it("mesmo eventId reenviado = duplicado; com conteúdo diferente = 409", async () => {
    const e = paidEvent("x", "inv_dup");
    const now = Math.floor(Date.now() / 1000);
    const r1 = await post(ctx, A.key, e, { ts: now }); const r2 = await post(ctx, A.key, e, { ts: now + 1 }); // reenvio legítimo = timestamp novo
    expect(r1.body.id).toBe(r2.body.id); expect(r2.body.duplicate).toBe(true);
    expect((await post(ctx, A.key, { ...e, amountInCents: 1 }, { ts: now + 2 })).status).toBe(409);
  });
  it("chave revogada → 401", async () => {
    await ctx.db.query("UPDATE partner_api_keys SET revoked_at=NOW(3) WHERE tenant_id=?", [B.id]);
    expect((await post(ctx, B.key, paidEvent("x", "inv_rev"))).status).toBe(401);
    const { createPartnerKey } = await import("../src/modules/admin.js");
    B.key = await createPartnerKey(ctx.db, ctx.cfg, B.id, null);
  });
});

/* ------------------------------------------------------------------ */
describe("TicketIssuanceEngine sob concorrência", () => {
  it("o mesmo evento processado por 20 workers ao mesmo tempo gera exatamente 1 bilhete", async () => {
    const c = await campaign(ctx, A.id);
    await participant(ctx, A.id, "cust_race");
    const { id } = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("cust_race", "inv_race") as any);
    await Promise.all(Array.from({ length: 20 }, () => processPaymentEvent(ctx.db, ctx.cfg, id)));
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=?", [c])).toBe(1);
  });
  it("1.000 eventos distintos em paralelo (cada um 3×): nenhum número ou origem duplicados", async () => {
    const c = await campaign(ctx, A.id);
    const exts = Array.from({ length: 1000 }, (_, i) => `bulk_${i}`);
    for (let i = 0; i < exts.length; i += 100) await Promise.all(exts.slice(i, i + 100).map((e) => participant(ctx, A.id, e)));
    const ids: string[] = [];
    for (let i = 0; i < exts.length; i += 100) ids.push(...(await Promise.all(exts.slice(i, i + 100).map((e) => ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent(e, `inv_${e}`) as any)))).map((r) => r.id));
    for (let i = 0; i < ids.length; i += 50) await Promise.all(ids.slice(i, i + 50).flatMap((id) => [1, 2, 3].map(() => processPaymentEvent(ctx.db, ctx.cfg, id))));
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=?", [c])).toBe(1000);
    expect(await count("SELECT COUNT(*) FROM (SELECT lucky_number FROM tickets WHERE campaign_id=? GROUP BY lucky_number HAVING COUNT(*)>1) x", [c])).toBe(0);
    expect(await count("SELECT COUNT(*) FROM (SELECT source_key FROM tickets GROUP BY source_key HAVING COUNT(*)>1) x")).toBe(0);
  });
  it("limite da campanha (max_tickets) nunca é ultrapassado em corrida", async () => {
    const c = await campaign(ctx, A.id, { max: 5 });
    const exts = Array.from({ length: 30 }, (_, i) => `cap_${i}`);
    for (const e of exts) await participant(ctx, A.id, e);
    const ids = await Promise.all(exts.map((e) => ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent(e, `inv_${e}`) as any)));
    await Promise.all(ids.map((r) => processPaymentEvent(ctx.db, ctx.cfg, r.id)));
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=?", [c])).toBe(5);
    expect(await count("SELECT tickets_issued FROM campaigns WHERE id=?", [c])).toBe(5);
  });
  it("limite por participante é respeitado", async () => {
    const c = await campaign(ctx, A.id, { rule: { maxTicketsPerCustomer: 2, maxTicketsPerContract: 50 } });
    await participant(ctx, A.id, "cust_lim");
    for (const m of ["01", "02", "03", "04"]) {
      const r = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("cust_lim", `inv_lim_${m}`, { due: `2027-${m}-10`, paidAt: `2027-${m}-09T10:00:00-03:00` }) as any);
      await processPaymentEvent(ctx.db, ctx.cfg, r.id);
    }
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=?", [c])).toBe(2);
  });
  it("campanha encerrada não aceita novos bilhetes", async () => {
    const c = await campaign(ctx, A.id, { state: "CLOSED" });
    const p = await participant(ctx, A.id, "cust_closed");
    const r = await withTx(ctx.db, (tx) => TicketIssuanceEngine.issue(tx, { campaignId: c, tenantId: A.id, participantId: p, source: "manual_grant", sourceRef: "x", ruleTag: "t", count: 1, limits: { perParticipant: 9, perContract: 9 } }));
    expect(r.status).toBe("campaign_closed");
  });
  it("parceiro que não participa da campanha não emite (404)", async () => {
    const c = await campaign(ctx, A.id);
    const p = await participant(ctx, B.id, "cust_b_issue");
    await expect(withTx(ctx.db, (tx) => TicketIssuanceEngine.issue(tx, { campaignId: c, tenantId: B.id, participantId: p, source: "manual_grant", sourceRef: "y", ruleTag: "t", count: 1, limits: { perParticipant: 9, perContract: 9 } }))).rejects.toThrow();
  });
  it("pagamento atrasado registra decisão inelegível e não emite", async () => {
    const c = await campaign(ctx, A.id);
    await participant(ctx, A.id, "cust_late");
    const r = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("cust_late", "inv_late", { paidAt: "2027-01-12T10:00:00-03:00" }) as any);
    const s = await processPaymentEvent(ctx.db, ctx.cfg, r.id);
    expect(s.issued).toBe(0);
    expect(await count("SELECT COUNT(*) FROM eligibility_events WHERE campaign_id=? AND decision='ineligible'", [c])).toBe(1);
  });
  it("estorno cancela o bilhete; estorno depois do snapshot é bloqueado e gera alerta", async () => {
    const c = await campaign(ctx, A.id);
    await participant(ctx, A.id, "cust_ref");
    const r = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("cust_ref", "inv_ref") as any);
    await processPaymentEvent(ctx.db, ctx.cfg, r.id);
    const ref = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, { ...paidEvent("cust_ref", "inv_ref"), eventId: "evt_ref_refund", eventType: "invoice.refunded", status: "refunded", paidAt: null } as any);
    await processPaymentEvent(ctx.db, ctx.cfg, ref.id);
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=? AND status='cancelled'", [c])).toBe(1);

    const c2 = await campaign(ctx, A.id);
    await participant(ctx, A.id, "cust_ref2");
    const r2 = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("cust_ref2", "inv_ref2") as any);
    await processPaymentEvent(ctx.db, ctx.cfg, r2.id);
    await ctx.db.query("UPDATE campaigns SET state='CLOSED' WHERE id=?", [c2]);
    await DrawEngine.lockSnapshot(ctx.db, ctx.cfg, c2, ctx.adminId);
    const ref2 = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, { ...paidEvent("cust_ref2", "inv_ref2"), eventId: "evt_ref2_refund", eventType: "invoice.refunded", status: "refunded", paidAt: null } as any);
    await processPaymentEvent(ctx.db, ctx.cfg, ref2.id);
    expect(await count("SELECT COUNT(*) FROM tickets WHERE campaign_id=? AND status='valid'", [c2])).toBe(1);
    expect(await count("SELECT COUNT(*) FROM security_events WHERE kind='refund_after_snapshot'")).toBeGreaterThan(0);
  });
  it("número do bilhete não pode ser alterado no banco (trigger)", async () => {
    await expect(ctx.db.query("UPDATE tickets SET lucky_number = lucky_number + 1 LIMIT 1")).rejects.toThrow(/imutável/);
  });
});

/* ------------------------------------------------------------------ */
describe("DrawEngine", () => {
  let c: string;
  beforeAll(async () => {
    c = await campaign(ctx, A.id, { winners: 3 });
    for (let i = 0; i < 40; i++) {
      await participant(ctx, A.id, `draw_${i}`);
      const r = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent(`draw_${i}`, `inv_draw_${i}`) as any);
      await processPaymentEvent(ctx.db, ctx.cfg, r.id);
    }
  });
  it("não apura sem snapshot e não congela campanha ativa", async () => {
    await expect(DrawEngine.execute(ctx.db, ctx.cfg, c, ctx.adminId)).rejects.toThrow(/snapshot/);
    await expect(DrawEngine.lockSnapshot(ctx.db, ctx.cfg, c, ctx.adminId)).rejects.toThrow(/CLOSED/);
  });
  it("snapshot + apuração única, 3 contemplados distintos, relatório com hash", async () => {
    const admin = await session(ctx);
    expect((await admin.call("POST", `/api/v1/campaigns/${c}/transition`, { to: "CLOSED" })).status).toBe(200);
    const snap = await admin.call("POST", `/api/v1/campaigns/${c}/snapshot`, {});
    expect(snap.status).toBe(200); expect(snap.body.entries).toBe(40); expect(snap.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    const d = await admin.call("POST", `/api/v1/campaigns/${c}/draw`, {});
    expect(d.status).toBe(200);
    const nums = d.body.report.results.map((r: any) => r.luckyNumber);
    expect(new Set(nums).size).toBe(3);
    expect((await admin.call("POST", `/api/v1/campaigns/${c}/draw`, {})).status).toBe(409);
  });
  it("não aceita parâmetro para escolher vencedor", async () => {
    const admin = await session(ctx);
    expect((await admin.call("POST", `/api/v1/campaigns/${c}/draw`, { winnerTicketId: uuid() })).status).toBe(400);
  });
  it("resultado, snapshot e contemplados são imutáveis no banco", async () => {
    await expect(ctx.db.query("UPDATE draw_results SET lucky_number = 1")).rejects.toThrow(/imutável/);
    await expect(ctx.db.query("DELETE FROM winners")).rejects.toThrow(/imutável/);
    await expect(ctx.db.query("UPDATE draw_snapshots SET canonical_sha256 = REPEAT('a',64)")).rejects.toThrow(/imutável/);
  });
  it("snapshot adulterado (entrada inserida) bloqueia a apuração", async () => {
    const c2 = await campaign(ctx, A.id);
    for (let i = 0; i < 3; i++) { await participant(ctx, A.id, `tam_${i}`); const r = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent(`tam_${i}`, `inv_tam_${i}`) as any); await processPaymentEvent(ctx.db, ctx.cfg, r.id); }
    await ctx.db.query("UPDATE campaigns SET state='CLOSED' WHERE id=?", [c2]);
    const s = await DrawEngine.lockSnapshot(ctx.db, ctx.cfg, c2, ctx.adminId);
    await ctx.db.query("INSERT INTO draw_snapshot_entries (snapshot_id, ordinal, ticket_id, lucky_number) VALUES (?, 99, ?, 1)", [s.snapshotId, uuid()]);
    await expect(DrawEngine.execute(ctx.db, ctx.cfg, c2, ctx.adminId)).rejects.toThrow(/hash/);
  });
});

/* ------------------------------------------------------------------ */
describe("autenticação, sessão e CSRF", () => {
  it("rotas protegidas exigem login", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/campaigns" })).statusCode).toBe(401);
  });
  it("sessão sem MFA não acessa dados", async () => {
    const s = await session(ctx, {}, { mfa: false });
    expect((await s.call("GET", "/api/v1/campaigns")).status).toBe(401);
  });
  it("sem token CSRF → 403; origem estranha → 403", async () => {
    const s = await session(ctx);
    const r = await ctx.app.inject({ method: "POST", url: "/api/v1/tenants", headers: { cookie: `pc_sid=${s.tok}`, "user-agent": "vitest", "content-type": "application/json" }, payload: JSON.stringify({ slug: "x-y-z", name: "X" }) });
    expect(r.statusCode).toBe(403);
    expect((await s.call("POST", "/api/v1/tenants", { slug: "x-y-z", name: "X" }, { origin: "http://evil.example" })).status).toBe(403);
  });
  it("cookie roubado usado em outro navegador (User-Agent diferente) não vale", async () => {
    const s = await session(ctx);
    const r = await ctx.app.inject({ method: "GET", url: "/api/v1/campaigns", headers: { cookie: `pc_sid=${s.tok}`, "user-agent": "outro-navegador" } });
    expect(r.statusCode).toBe(401);
  });
  it("login: mesma resposta para e-mail inexistente e senha errada", async () => {
    const a = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email: "naoexiste@test.invalid", password: "x" }) });
    const [[u]] = (await ctx.db.query<any[]>("SELECT email FROM users LIMIT 1")) as any;
    const b = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email: u.email, password: "errada" }) });
    expect(a.statusCode).toBe(401); expect(b.statusCode).toBe(401);
    expect(a.json().message).toBe(b.json().message);
  });
  it("força bruta: bloqueia após várias tentativas", async () => {
    let last = 0;
    for (let i = 0; i < 8; i++) last = (await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email: "alvo@test.invalid", password: "x" + i }) })).statusCode;
    expect(last).toBe(429);
  });
  it("Host externo é recusado (anti DNS rebinding)", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/health", headers: { host: "evil.example" } })).statusCode).toBe(421);
  });
});

/* ------------------------------------------------------------------ */
describe("isolamento multi-tenant (IDOR/BOLA)", () => {
  let campA: string, ticketA: string, partA: string;
  beforeAll(async () => {
    campA = await campaign(ctx, A.id);
    partA = await participant(ctx, A.id, "iso_a");
    const r = await ingestPaymentEvent(ctx.db, ctx.cfg, A.id, paidEvent("iso_a", "inv_iso_a") as any);
    await processPaymentEvent(ctx.db, ctx.cfg, r.id);
    const [[t]] = (await ctx.db.query<any[]>("SELECT id FROM tickets WHERE campaign_id=?", [campA])) as any;
    ticketA = t.id;
  });
  const asB = () => session(ctx, { role: "PARTNER_ADMIN", tenantId: B.id });
  it("B não lê nem edita campanha de A (404, sem revelar existência)", async () => {
    const s = await asB();
    expect((await s.call("GET", `/api/v1/campaigns/${campA}`)).status).toBe(404);
    expect((await s.call("PATCH", `/api/v1/campaigns/${campA}`, { title: "x" })).status).toBe(404);
    expect((await s.call("POST", `/api/v1/campaigns/${campA}/transition`, { to: "PAUSED" })).status).toBe(404);
  });
  it("listas, filtros, relatórios, exportação e chaves de A ficam invisíveis para B", async () => {
    const s = await asB();
    expect((await s.call("GET", "/api/v1/campaigns")).raw).not.toContain(campA);
    expect((await s.call("GET", `/api/v1/tickets?campaignId=${campA}`)).body.total).toBe(0);
    expect((await s.call("GET", `/api/v1/participants?tenantId=${A.id}`)).status).toBe(404);
    expect((await s.call("GET", "/api/v1/participants")).raw).not.toContain(partA);
    expect((await s.call("GET", `/api/v1/reports/partner/${A.id}`)).status).toBe(404);
    const csv = await s.call("GET", `/api/v1/exports/tickets.csv?campaignId=${campA}`);
    expect(csv.raw.split("\n").length).toBeLessThanOrEqual(2);
    expect((await s.call("POST", `/api/v1/tenants/${A.id}/api-keys`, {})).status).toBe(404);
    expect((await s.call("GET", "/api/v1/integrations")).raw).not.toContain(A.id);
    expect((await s.call("GET", `/api/v1/campaigns/${campA}/draw`)).status).toBe(404);
    expect((await s.call("POST", "/api/v1/campaigns", { tenantId: A.id, slug: "invasao", title: "Inv", summary: "xxx", kind: "LOYALTY" })).status).toBe(404);
  });
  it("Partner Admin não executa apuração, Lab, auditoria global nem escala o simulador", async () => {
    const s = await asB();
    expect((await s.call("POST", `/api/v1/campaigns/${campA}/draw`, {})).status).toBe(403);
    expect((await s.call("GET", "/api/v1/lab/status")).status).toBe(403);
    expect((await s.call("GET", "/api/v1/audit")).status).toBe(403);
    expect((await s.call("POST", "/api/v1/tenants", { slug: "nova-empresa", name: "Nova" })).status).toBe(403);
  });
  it("um usuário que É Partner Admin (fixture de teste) não usa o simulador nem vira Super Admin", async () => {
    const { sha256, token, uuid } = await import("../src/lib/crypto.js");
    const { csrfFor } = await import("../src/modules/auth.js");
    const uid = uuid(); const tok = token(32);
    await ctx.db.query("INSERT INTO users (id, email, display_name, password_hash, totp_enabled) VALUES (?,?,?,?,1)", [uid, `pa+${token(4)}@test.invalid`, "PA", "x"]);
    await ctx.db.query("INSERT INTO tenant_memberships (user_id, tenant_id, role_code) VALUES (?,?, 'PARTNER_ADMIN')", [uid, B.id]);
    await ctx.db.query("INSERT INTO sessions (id, user_id, csrf_hash, mfa_verified, ua_hash, expires_at) VALUES (?,?,?,1,?, NOW(3) + INTERVAL 1 HOUR)", [sha256(tok), uid, "x".repeat(64), sha256("vitest")]);
    const h = { cookie: `pc_sid=${tok}`, "user-agent": "vitest", "x-csrf-token": csrfFor(ctx.cfg, sha256(tok)), "content-type": "application/json" };
    for (const role of [null, "SUPER_ADMIN", "AUDITOR"]) {
      const r = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/simulate", headers: h, payload: JSON.stringify({ role }) });
      expect(r.statusCode).toBe(403);
    }
    const me = await ctx.app.inject({ method: "GET", url: "/api/v1/auth/me", headers: h });
    expect(me.json().view.role).toBe("PARTNER_ADMIN");
    expect(me.json().view.tenantIds).toEqual([B.id]);
    expect((await ctx.app.inject({ method: "GET", url: `/api/v1/campaigns/${campA}`, headers: h })).statusCode).toBe(404);
  });
  it("Partner Marketing cria rascunho mas não muda estado", async () => {
    const s = await session(ctx, { role: "PARTNER_MARKETING", tenantId: B.id });
    expect((await s.call("POST", "/api/v1/campaigns", { tenantId: B.id, slug: "mkt-draft", title: "Rascunho", summary: "resumo ok", kind: "LOYALTY" })).status).toBe(200);
    const [[c]] = (await ctx.db.query<any[]>("SELECT id FROM campaigns WHERE slug='mkt-draft'")) as any;
    expect((await s.call("POST", `/api/v1/campaigns/${c.id}/transition`, { to: "SANDBOX_TESTING" })).status).toBe(403);
  });
  it("mass assignment: PATCH não aceita tenantId/state/tickets_issued", async () => {
    const s = await session(ctx);
    const c = await campaign(ctx, A.id, { state: "DRAFT" });
    expect((await s.call("PATCH", `/api/v1/campaigns/${c}`, { state: "ACTIVE" })).status).toBe(400);
    expect((await s.call("PATCH", `/api/v1/campaigns/${c}`, { tenantId: B.id })).status).toBe(400);
    expect((await s.call("PATCH", `/api/v1/campaigns/${c}`, { ticketsIssued: 0 })).status).toBe(400);
  });
  it("participante não vê bilhete de outro participante", async () => {
    const other = await participant(ctx, A.id, "iso_other");
    const s = await session(ctx, { role: "PARTICIPANT", participantId: other });
    expect((await s.call("GET", `/api/v1/me/tickets/${ticketA}`)).status).toBe(404);
    expect((await s.call("GET", "/api/v1/me/tickets")).raw).not.toContain(ticketA);
    const owner = await session(ctx, { role: "PARTICIPANT", participantId: partA });
    expect((await owner.call("GET", `/api/v1/me/tickets/${ticketA}`)).status).toBe(200);
  });
});

/* ------------------------------------------------------------------ */
describe("checkout fictício", () => {
  let camp: string, pid: string;
  beforeAll(async () => {
    camp = await campaign(ctx, A.id, { kind: "SANDBOX_EXPERIMENT", state: "SANDBOX_TESTING", source: "sandbox_order" });
    pid = await participant(ctx, A.id, "buyer");
  });
  it("preço vem do servidor; cliente não consegue mandar valor", async () => {
    const s = await session(ctx, { role: "PARTICIPANT", participantId: pid });
    expect((await s.call("POST", "/api/v1/sandbox/orders", { campaignId: camp, quantity: 2, idempotencyKey: "k-aaaaaaaa", totalCents: 1 })).status).toBe(400);
    const r = await s.call("POST", "/api/v1/sandbox/orders", { campaignId: camp, quantity: 2, idempotencyKey: "k-bbbbbbbb" });
    expect(r.body.order.totalCents).toBe(2 * r.body.order.unitPriceCents);
  });
  it("aprovado emite bilhetes; pagar de novo não emite de novo; estorno cancela", async () => {
    const s = await session(ctx, { role: "PARTICIPANT", participantId: pid });
    const o = await s.call("POST", "/api/v1/sandbox/orders", { campaignId: camp, quantity: 3, idempotencyKey: "k-cccccccc" });
    const [p1, p2] = await Promise.all([s.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/pay`, { scenario: "approve" }), s.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/pay`, { scenario: "approve" })]);
    expect([p1.status, p2.status]).toEqual([200, 200]);
    expect(await count("SELECT COUNT(*) FROM sandbox_order_items WHERE order_id=?", [o.body.order.id])).toBe(3);
    const rf = await s.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/refund`, {});
    expect(rf.body.cancelled).toBe(3);
  });
  it("recusado e expirado não emitem", async () => {
    const s = await session(ctx, { role: "PARTICIPANT", participantId: pid });
    for (const sc of ["decline", "expire"]) {
      const o = await s.call("POST", "/api/v1/sandbox/orders", { campaignId: camp, quantity: 1, idempotencyKey: `k-${sc}-12345` });
      const p = await s.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/pay`, { scenario: sc });
      expect(p.body.tickets.length).toBe(0);
    }
  });
  it("pedido de outro participante = 404", async () => {
    const s = await session(ctx, { role: "PARTICIPANT", participantId: pid });
    const o = await s.call("POST", "/api/v1/sandbox/orders", { campaignId: camp, quantity: 1, idempotencyKey: "k-dddddddd" });
    const other = await participant(ctx, A.id, "thief");
    const t = await session(ctx, { role: "PARTICIPANT", participantId: other });
    expect((await t.call("POST", `/api/v1/sandbox/orders/${o.body.order.id}/pay`, { scenario: "approve" })).status).toBe(404);
  });
});

/* ------------------------------------------------------------------ */
describe("bloqueios de sandbox no banco e auditoria", () => {
  it("banco recusa tenant/campanha/bilhete não-sandbox e notificação externa", async () => {
    await expect(ctx.db.query("INSERT INTO tenants (id, slug, trade_name, is_sandbox) VALUES (UUID(), 'prod', 'Prod', 0)")).rejects.toThrow();
    await expect(ctx.db.query("INSERT INTO notifications (id, channel, title, body, delivered_externally) VALUES (UUID(), 'email_mock', 't', 'b', 1)")).rejects.toThrow();
    await expect(ctx.db.query("INSERT INTO webhook_endpoints (id, tenant_id, url, secret_enc, events) VALUES (UUID(), ?, 'https://exemplo.com', 'x', '[]')", [A.id])).rejects.toThrow();
    await expect(ctx.db.query("UPDATE feature_flags SET enabled = 1 WHERE flag='REAL_PAYMENTS_ENABLED'")).rejects.toThrow();
  });
  it("API recusa webhook com URL real", async () => {
    const s = await session(ctx);
    expect((await s.call("POST", `/api/v1/tenants/${A.id}/webhooks`, { url: "https://exemplo.com/x", events: ["ticket.issued"] })).status).toBe(400);
  });
  it("usuário da aplicação não tem DDL (não cria/derruba tabela)", async () => {
    await expect(ctx.db.query("DROP TABLE tickets")).rejects.toThrow();
  });
  it("trilha de auditoria encadeada confere e não aceita UPDATE", async () => {
    const v = await verifyAuditChain(ctx.db, ctx.cfg.auditChainKey);
    expect(v.ok).toBe(true); expect(v.checked).toBeGreaterThan(10);
    await expect(ctx.db.query("UPDATE audit_logs SET action='x' LIMIT 1")).rejects.toThrow(/somente-inclusão/);
  });
  it("logs de auditoria não guardam segredo nem dado pessoal", async () => {
    const [r] = await ctx.db.query<any[]>("SELECT detail FROM audit_logs WHERE detail IS NOT NULL");
    const all = JSON.stringify(r);
    expect(all).not.toMatch(/whsec_|pk_sbx_|SBX\d{6}/);
  });
});
