import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, campaign, paidEvent, post, tenant, type Ctx } from "./helpers.js";
import { createPartnerKey } from "../src/modules/admin.js";
import { processPaymentEvent } from "../src/modules/integrations/payment-events.js";
import { signPartnerRequest } from "../src/modules/integrations/providers.js";
import { token } from "../src/lib/crypto.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>;
let keyA: { publicKey: string; secret: string }, keyB: { publicKey: string; secret: string };

async function call(url: string, key: { publicKey: string; secret: string }, body: unknown) {
  const raw = JSON.stringify(body);
  const s = signPartnerRequest(key.secret, raw);
  const r = await ctx.app.inject({ method: "POST", url, headers: { "content-type": "application/json", "x-pc-key": key.publicKey, "x-pc-timestamp": s.ts, "x-pc-signature": s.signature }, payload: raw });
  return { status: r.statusCode, body: r.json() as any };
}
const upsert = (k: typeof keyA, ext: string, extra: object = {}) => call("/api/v1/integrations/partners/customers", k, { externalCustomerId: ext, nonce: token(9), ...extra });
const tickets = (k: typeof keyA, ext: string) => call("/api/v1/integrations/partners/customer-tickets", k, { externalCustomerId: ext, nonce: token(9) });

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "parceiro-real-a");
  B = await tenant(ctx, "parceiro-real-b");
  keyA = await createPartnerKey(ctx.db, ctx.cfg, A.id, null, undefined, ["payment_events:write", "customers:write", "tickets:read"]);
  keyB = await createPartnerKey(ctx.db, ctx.cfg, B.id, null, undefined, ["payment_events:write", "customers:write", "tickets:read"]);
});
afterAll(async () => { await ctx.app.close(); });

describe("clientes reais do parceiro", () => {
  it("cadastra uma vez, sem nome nem documento, e repetir não duplica", async () => {
    expect((await upsert(keyA, "an_cli1")).body).toEqual({ created: true });
    expect((await upsert(keyA, "an_cli1")).body).toEqual({ created: false });
    const [r] = await ctx.db.query<any[]>("SELECT p.public_alias, p.is_synthetic, (SELECT COUNT(*) FROM participant_pii x WHERE x.participant_id = p.id) pii FROM participants p JOIN partner_customer_links l ON l.participant_id = p.id WHERE l.external_customer_id = 'an_cli1'");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ public_alias: "Cliente AcessaNet", is_synthetic: 0, pii: 0 });
  });

  it("recusa campo extra (nome, empresa) no corpo", async () => {
    expect((await upsert(keyA, "an_cli2", { name: "Fulano" })).status).toBe(400);
    expect((await upsert(keyA, "an_cli2", { tenantId: B.id })).status).toBe(400);
  });

  it("mesma assinatura repetida é recusada (replay)", async () => {
    const raw = JSON.stringify({ externalCustomerId: "an_cli1", nonce: "fixo123456" });
    const sg = signPartnerRequest(keyA.secret, raw);
    const send = () => ctx.app.inject({ method: "POST", url: "/api/v1/integrations/partners/customer-tickets", headers: { "content-type": "application/json", "x-pc-key": keyA.publicKey, "x-pc-timestamp": sg.ts, "x-pc-signature": sg.signature }, payload: raw });
    expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(409);
  });

  it("chave só de pagamentos não cadastra nem consulta (escopo)", async () => {
    expect((await upsert(A.key, "an_cli3")).status).toBe(401);
    expect((await tickets(A.key, "an_cli1")).status).toBe(401);
  });

  it("pagamento em dia vira bilhete e a consulta devolve só os da própria empresa", async () => {
    const campA = await campaign(ctx, A.id);
    await campaign(ctx, B.id);
    const ev = await post(ctx, A.key, paidEvent("an_cli1", "inv-real-1"));
    expect(ev.status).toBe(202);
    const sum = await processPaymentEvent(ctx.db, ctx.cfg, ev.body.id);
    expect(sum.issued).toBe(1);

    const r = await tickets(keyA, "an_cli1");
    expect(r.status).toBe(200);
    expect(r.body.linked).toBe(true);
    expect(r.body.tickets).toHaveLength(1);
    expect(r.body.tickets[0]).toMatchObject({ campaignId: campA, status: "valid" });
    expect(r.body.campaigns.map((c: any) => c.id)).toContain(campA);

    // Mesmo id externo na empresa B: outro cliente, nenhum bilhete da A aparece.
    const rb = await tickets(keyB, "an_cli1");
    expect(rb.body.linked).toBe(false);
    expect(rb.body.tickets).toHaveLength(0);
    expect(rb.body.campaigns.map((c: any) => c.id)).not.toContain(campA);
  });

  it("cliente sem cadastro: sem bilhetes, mas vê as campanhas abertas", async () => {
    const r = await tickets(keyA, "an_ninguem");
    expect(r.body.linked).toBe(false);
    expect(r.body.tickets).toEqual([]);
    expect(r.body.campaigns.length).toBeGreaterThan(0);
  });
});

describe("contagem de números por cliente (lembrete de sorteio)", () => {
  const counts = (k: typeof keyA, campaignId: string, ids: string[]) => call("/api/v1/integrations/partners/ticket-counts", k, { campaignId, externalCustomerIds: ids, nonce: token(9) });

  it("conta só os números válidos da campanha, só da própria empresa", async () => {
    await upsert(keyA, "an_cnt");
    for (const inv of ["cnt-1", "cnt-2"]) {
      const ev = await post(ctx, A.key, paidEvent("an_cnt", inv));
      await processPaymentEvent(ctx.db, ctx.cfg, ev.body.id);
    }
    // A empresa A já tem campanhas de outros testes: confere a que recebeu os números deste cliente.
    const [rows] = await ctx.db.query<any[]>(
      `SELECT t.campaign_id, COUNT(*) k FROM tickets t JOIN partner_customer_links l ON l.participant_id = t.participant_id
        WHERE l.tenant_id = ? AND l.external_customer_id = 'an_cnt' AND t.status = 'valid' GROUP BY t.campaign_id`, [A.id]);
    expect(rows.length).toBeGreaterThan(0);
    const campA = rows[0].campaign_id as string;
    const r = await counts(keyA, campA, ["an_cnt", "an_ninguem"]);
    expect(r.status).toBe(200);
    expect(r.body.counts).toEqual({ an_cnt: Number(rows[0].k) });
    expect((await counts(keyB, campA, ["an_cnt"])).status).toBe(404);
    expect((await counts(A.key, campA, ["an_cnt"])).status).toBe(401);
  });

  it("recusa lista vazia ou grande demais", async () => {
    const campA = await campaign(ctx, A.id);
    expect((await counts(keyA, campA, [])).status).toBe(400);
    expect((await counts(keyA, campA, Array.from({ length: 501 }, (_, i) => `an_${i}`))).status).toBe(400);
  });
});
