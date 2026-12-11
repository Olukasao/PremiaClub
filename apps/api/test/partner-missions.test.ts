import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, campaign, tenant, type Ctx } from "./helpers.js";
import { createPartnerKey } from "../src/modules/admin.js";
import { signPartnerRequest } from "../src/modules/integrations/providers.js";
import { token } from "../src/lib/crypto.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>;
type Key = { publicKey: string; secret: string };
let keyA: Key, keyB: Key, keySemMissao: Key;
let campA: string;

async function call(path: string, key: Key, body: Record<string, unknown>) {
  const raw = JSON.stringify({ nonce: token(9), ...body });
  const s = signPartnerRequest(key.secret, raw);
  const r = await ctx.app.inject({ method: "POST", url: `/api/v1/integrations/partners/missions${path}`, headers: { "content-type": "application/json", "x-pc-key": key.publicKey, "x-pc-timestamp": s.ts, "x-pc-signature": s.signature }, payload: raw });
  return { status: r.statusCode, body: r.json() as any };
}

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "missoes-a");
  B = await tenant(ctx, "missoes-b");
  const all = ["payment_events:write", "customers:write", "tickets:read", "missions:write"];
  keyA = await createPartnerKey(ctx.db, ctx.cfg, A.id, null, undefined, all);
  keyB = await createPartnerKey(ctx.db, ctx.cfg, B.id, null, undefined, all);
  keySemMissao = await createPartnerKey(ctx.db, ctx.cfg, A.id, null, undefined, ["customers:write", "tickets:read"]);
  campA = await campaign(ctx, A.id);
});
afterAll(async () => { await ctx.app.close(); });

describe("missões do parceiro", () => {
  it("lista vazia e código de indicação estável", async () => {
    const r1 = await call("", keyA, { externalCustomerId: "an_m1" });
    expect(r1.status).toBe(200);
    expect(r1.body.items).toEqual([]);
    expect(r1.body.referralCode).toMatch(/^[2-9A-Z]{8}$/);
    const r2 = await call("", keyA, { externalCustomerId: "an_m1" });
    expect(r2.body.referralCode).toBe(r1.body.referralCode);
  });

  it("concluir emite os números uma vez só", async () => {
    const c1 = await call("/complete", keyA, { externalCustomerId: "an_m1", missionKey: "avaliacao-google", tickets: 1 });
    expect(c1.status).toBe(200);
    expect(c1.body.status).toBe("issued");
    expect(c1.body.luckyNumbers).toHaveLength(1);
    const c2 = await call("/complete", keyA, { externalCustomerId: "an_m1", missionKey: "avaliacao-google", tickets: 1 });
    expect(c2.body.status).toBe("duplicate");
    const [t] = await ctx.db.query<any[]>("SELECT COUNT(*) k FROM tickets WHERE campaign_id = ? AND source = 'partner_mission'", [campA]);
    expect(Number(t[0].k)).toBe(1);
    const l = await call("", keyA, { externalCustomerId: "an_m1" });
    expect(l.body.items[0]).toMatchObject({ key: "avaliacao-google", status: "done", tickets: 1 });
  });

  it("missão que exige início: recusa sem início e antes do tempo mínimo", async () => {
    const sem = await call("/complete", keyA, { externalCustomerId: "an_m2", missionKey: "conta-em-dia", tickets: 1, requirePending: true });
    expect(sem.status).toBe(409);
    expect((await call("/start", keyA, { externalCustomerId: "an_m2", missionKey: "conta-em-dia" })).status).toBe(200);
    const cedo = await call("/complete", keyA, { externalCustomerId: "an_m2", missionKey: "conta-em-dia", tickets: 1, requirePending: true, minPendingSeconds: 60 });
    expect(cedo.status).toBe(409);
    expect(cedo.body.error).toBe("too_soon");
    const ok = await call("/complete", keyA, { externalCustomerId: "an_m2", missionKey: "conta-em-dia", tickets: 1, requirePending: true });
    expect(ok.body.status).toBe("issued");
  });

  it("indicação: 5 números para quem indicou, o mesmo contrato não vale duas vezes", async () => {
    const { body } = await call("", keyA, { externalCustomerId: "an_m1" });
    const r = await call("/referral", keyA, { referralCode: body.referralCode, contractRef: "9001", tickets: 5 });
    expect(r.status).toBe(200);
    expect(r.body.luckyNumbers).toHaveLength(5);
    const de2 = await call("/referral", keyA, { referralCode: body.referralCode, contractRef: "9001", tickets: 5 });
    expect(de2.status).toBe(409);
    expect(de2.body.error).toBe("already_referred");
  });

  it("indicação de si mesmo é recusada", async () => {
    const { body } = await call("", keyA, { externalCustomerId: "an_m1" });
    const r = await call("/referral", keyA, { referralCode: body.referralCode, contractRef: "9002", referredCustomerId: "an_m1", tickets: 5 });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("self_referral");
  });

  it("indicação não passa por /complete", async () => {
    expect((await call("/complete", keyA, { externalCustomerId: "an_m1", missionKey: "indicacao:123", tickets: 5 })).status).toBe(400);
  });

  it("outra empresa não usa o código nem vê as missões; sem campanha aberta não emite", async () => {
    const { body } = await call("", keyA, { externalCustomerId: "an_m1" });
    expect((await call("/referral", keyB, { referralCode: body.referralCode, contractRef: "9003", tickets: 5 })).status).toBe(404);
    const lb = await call("", keyB, { externalCustomerId: "an_m1" });
    expect(lb.body.items).toEqual([]);
    const cb = await call("/complete", keyB, { externalCustomerId: "an_m1", missionKey: "avaliacao-google", tickets: 1 });
    expect(cb.status).toBe(409);
    expect(cb.body.error).toBe("no_campaign");
  });

  it("chave sem escopo de missões é recusada; campo extra é recusado; até 5 números por missão", async () => {
    expect((await call("", keySemMissao, { externalCustomerId: "an_m1" })).status).toBe(401);
    expect((await call("/complete", keyA, { externalCustomerId: "an_m3", missionKey: "x-y", tickets: 1, tenantId: B.id })).status).toBe(400);
    expect((await call("/complete", keyA, { externalCustomerId: "an_m3", missionKey: "x-y", tickets: 6 })).status).toBe(400);
  });
});

describe("painel do parceiro", () => {
  it("devolve participantes, números por origem, missões e indicações com o protocolo do pedido", async () => {
    const { body } = await call("", keyA, { externalCustomerId: "an_m1" });
    const r = await call("/referral", keyA, { referralCode: body.referralCode, contractRef: "9100", leadRef: "AC-2026-0001", tickets: 5 });
    expect(r.status).toBe(200);
    expect((await call("/referral", keyA, { referralCode: body.referralCode, contractRef: "9101", leadRef: "AC-2026-0001", tickets: 5 })).body.error).toBe("lead_already_used");
    const s = await call("/stats", keyA, {});
    expect(s.status).toBe(200);
    expect(s.body.participantes).toBeGreaterThan(0);
    expect(s.body.numeros.missoes).toBeGreaterThan(0);
    expect(s.body.missoes["avaliacao-google"].feitas).toBe(1);
    expect(s.body.missoes.indicacao.feitas).toBeGreaterThanOrEqual(2);
    expect(s.body.indicacoes.find((x: any) => x.pedido === "AC-2026-0001")).toMatchObject({ contrato: "9100", numeros: 5 });
    const sb = await call("/stats", keyB, {});
    expect(sb.body.indicacoes).toEqual([]);
  });
});
