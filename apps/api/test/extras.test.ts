// Confira seu número, prova do sorteio, depoimentos de ganhadores e Indique um amigo.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, campaign, participant, session, tenant, type Ctx } from "./helpers.js";
import { DrawEngine } from "../src/modules/draw.js";
import { TicketIssuanceEngine } from "../src/modules/issuance.js";
import { withTx } from "../src/db/pool.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>;
let drawn: string, open: string;
let p1: string, p2: string;
const codes: string[] = [];
const get = (url: string) => ctx.app.inject({ method: "GET", url, headers: { host: "127.0.0.1" } });
const fmt = (c: string) => `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`.toLowerCase();

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "ext-a");
  p1 = await participant(ctx, A.id, "ext_p1");
  p2 = await participant(ctx, A.id, "ext_p2");
  drawn = await campaign(ctx, A.id, { state: "ACTIVE", winners: 2 });
  open = await campaign(ctx, A.id, { state: "ACTIVE" });
  for (const [i, p] of [p1, p2, p1, p2, p1].entries()) {
    const r = await withTx(ctx.db, (tx) => TicketIssuanceEngine.issue(tx, { campaignId: drawn, tenantId: A.id, participantId: p, source: "manual_grant", sourceRef: `t${i}`, ruleTag: "t", count: 1, limits: { perParticipant: 99, perContract: 99 } }));
    if (r.status === "issued") codes.push(r.tickets[0]!.verificationCode);
  }
  await ctx.db.query("UPDATE campaigns SET state='CLOSED' WHERE id=?", [drawn]);
  await DrawEngine.lockSnapshot(ctx.db, ctx.cfg, drawn, ctx.adminId);
  await DrawEngine.execute(ctx.db, ctx.cfg, drawn, ctx.adminId);
});
afterAll(async () => { await ctx.app.close(); });

describe("confira seu número", () => {
  it("acha pelo código, com traços e minúsculas, e diz se ganhou", async () => {
    const r = await get(`/api/v1/public/tickets/check?code=${encodeURIComponent(fmt(codes[0]!))}`);
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.found).toBe(true);
    expect(b.campaign.id).toBe(drawn);
    expect(b.result.drawn).toBe(true);
    expect(JSON.stringify(b)).not.toMatch(/participant|alias|ext_p|tenant/i);
  });
  it("código desconhecido: found=false; formato errado: 400", async () => {
    expect((await get("/api/v1/public/tickets/check?code=AAAAAAAAAAAA")).json().found).toBe(false);
    expect((await get("/api/v1/public/tickets/check?code=abc")).statusCode).toBe(400);
    expect((await get("/api/v1/public/tickets/check?code=AAAAAAAAAAA1")).statusCode).toBe(400); // "1" não existe no alfabeto
  });
});

describe("prova do sorteio", () => {
  it("lista congelada + bytes refazem exatamente os ganhadores", async () => {
    const r = await get(`/api/v1/public/draws/${drawn}/proof`);
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.numbers.length).toBe(5);
    expect(JSON.stringify(b)).not.toMatch(/ticket_id|participant/);
    const pool = [...b.numbers];
    for (const p of b.picks) {
      const v = parseInt(p.randomBytesHex.slice(0, 12), 16);
      const limit = 2 ** 48 - (2 ** 48 % pool.length);
      expect(v).toBeLessThan(limit);
      expect(pool.splice(v % pool.length, 1)[0]).toBe(p.luckyNumber);
    }
  });
  it("campanha não apurada: 404", async () => {
    expect((await get(`/api/v1/public/draws/${open}/proof`)).statusCode).toBe(404);
  });
});

describe("depoimento do ganhador", () => {
  it("exige autorização; aceita foto PNG; foto pública por token; tipo falso recusado", async () => {
    const admin = await session(ctx);
    const w = (await admin.call("GET", "/api/v1/winners")).body.items[0];
    expect(w).toBeTruthy();
    expect((await admin.call("PUT", `/api/v1/winners/${w.id}/story`, { consent: false, consentNote: "x".repeat(10) })).status).toBe(400);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const ok = await admin.call("PUT", `/api/v1/winners/${w.id}/story`, { consent: true, consentNote: "Termo assinado na entrega", quote: "Chegou certinho!", deliveredAt: "2027-02-10", photoBase64: png.toString("base64") });
    expect(ok.status).toBe(200);
    const pub = (await get("/api/v1/public/winner-stories")).json().items[0];
    expect(pub.quote).toBe("Chegou certinho!");
    expect(pub.photo).toMatch(/^\/api\/v1\/public\/winner-photos\/[A-Za-z0-9_-]{16}$/);
    const photo = await get(pub.photo);
    expect(photo.statusCode).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/png");
    const fake = await admin.call("PUT", `/api/v1/winners/${w.id}/story`, { consent: true, consentNote: "Termo assinado", photoBase64: Buffer.from("<svg onload=alert(1)>").toString("base64") });
    expect(fake.status).toBe(400);
  });
  it("participante e empresa não gerenciam depoimentos", async () => {
    const part = await session(ctx, { role: "PARTICIPANT", participantId: p1 });
    expect((await part.call("GET", "/api/v1/winners")).status).toBe(403);
    const partner = await session(ctx, { role: "PARTNER_ADMIN", tenantId: A.id });
    expect((await partner.call("GET", "/api/v1/winners")).status).toBe(403);
  });
});

describe("indique um amigo", () => {
  it("código estável; confirmação emite 1 número; contrato não vale duas vezes; não indica a si mesmo", async () => {
    const me = await session(ctx, { role: "PARTICIPANT", participantId: p1 });
    const c1 = (await me.call("GET", "/api/v1/me/referral")).body.code;
    expect(c1).toMatch(/^[2-9A-Z]{8}$/);
    expect((await me.call("GET", "/api/v1/me/referral")).body.code).toBe(c1);

    const admin = await session(ctx);
    expect((await admin.call("POST", "/api/v1/referrals", { code: c1, contractRef: "ext_p1", campaignId: open })).body.error).toBe("self_referral");
    const r = await admin.call("POST", "/api/v1/referrals", { code: c1.toLowerCase(), contractRef: "novo-123", campaignId: open });
    expect(r.status).toBe(200);
    expect((await admin.call("POST", "/api/v1/referrals", { code: c1, contractRef: "novo-123", campaignId: open })).body.error).toBe("already_referred");
    const d = await admin.call("POST", `/api/v1/referrals/${r.body.id}/decide`, { decision: "confirm" });
    expect(d.status).toBe(200);
    expect(d.body.luckyNumber).toBeTypeOf("number");
    expect((await admin.call("POST", `/api/v1/referrals/${r.body.id}/decide`, { decision: "confirm" })).body.error).toBe("already_decided");
    const mine = (await me.call("GET", "/api/v1/me/referral")).body.items;
    expect(mine[0].status).toBe("confirmed");
    expect(JSON.stringify(mine)).not.toContain("novo-123"); // quem indicou não vê o contrato do amigo
  });
  it("campanha encerrada não recebe indicação; participante não registra indicação", async () => {
    const me = await session(ctx, { role: "PARTICIPANT", participantId: p2 });
    const code = (await me.call("GET", "/api/v1/me/referral")).body.code;
    const admin = await session(ctx);
    expect((await admin.call("POST", "/api/v1/referrals", { code, contractRef: "novo-999", campaignId: drawn })).status).toBe(409);
    expect((await me.call("POST", "/api/v1/referrals", { code, contractRef: "novo-998", campaignId: open })).status).toBe(403);
  });
});
