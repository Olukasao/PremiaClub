import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, tenant, type Ctx } from "./helpers.js";
import { createPartnerKey } from "../src/modules/admin.js";
import { signPartnerRequest } from "../src/modules/integrations/providers.js";
import { token } from "../src/lib/crypto.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>;
type Key = { publicKey: string; secret: string };
let keyA: Key, keyB: Key, keySemPainel: Key;
let camp: string;

async function call(path: string, key: Key, body: Record<string, unknown> = {}, base = "/api/v1/integrations/partners/admin") {
  const raw = JSON.stringify({ nonce: token(9), ...body });
  const s = signPartnerRequest(key.secret, raw);
  const r = await ctx.app.inject({ method: "POST", url: `${base}${path}`, headers: { "content-type": "application/json", "x-pc-key": key.publicKey, "x-pc-timestamp": s.ts, "x-pc-signature": s.signature }, payload: raw });
  return { status: r.statusCode, body: r.json() as any };
}
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const overview = async (key = keyA) => (await call("/overview", key)).body.campaigns as any[];

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "painel-a");
  B = await tenant(ctx, "painel-b");
  const all = ["customers:write", "tickets:read", "missions:write", "campaigns:manage"];
  keyA = await createPartnerKey(ctx.db, ctx.cfg, A.id, null, undefined, all);
  keyB = await createPartnerKey(ctx.db, ctx.cfg, B.id, null, undefined, all);
  keySemPainel = await createPartnerKey(ctx.db, ctx.cfg, A.id, null, undefined, ["missions:write"]);
});
afterAll(async () => { await ctx.app.close(); });

describe("painel do parceiro", () => {
  it("sem o escopo campaigns:manage é recusado", async () => {
    expect((await call("/overview", keySemPainel)).status).toBe(401);
  });

  it("cria rascunho com regra e regulamento, e recusa datas trocadas", async () => {
    const ruim = await call("/campaigns/create", keyA, { title: "Natal", summary: "Teste", startsAt: dia(5), endsAt: dia(1), drawAt: dia(10), winnersCount: 2 });
    expect(ruim.status).toBe(400);
    const r = await call("/campaigns/create", keyA, { title: "Sorteio de Natal", summary: "Pague em dia e concorra", startsAt: dia(-1), endsAt: dia(20), drawAt: dia(25), winnersCount: 2, por: "Lucas" });
    expect(r.status).toBe(200);
    camp = r.body.id;
    const c = (await overview()).find((x) => x.id === camp);
    expect(c).toMatchObject({ state: "DRAFT", editable: true, regulationVersion: 1, actions: ["publicar", "arquivar"] });
    const [rules] = await ctx.db.query<any[]>("SELECT COUNT(*) n FROM campaign_rules WHERE campaign_id = ?", [camp]);
    expect(Number(rules[0].n)).toBe(1);
  });

  it("outra empresa não enxerga nem mexe na campanha", async () => {
    expect((await overview(keyB)).some((x) => x.id === camp)).toBe(false);
    const r = await call("/prizes/set", keyB, { campaignId: camp, position: 1, name: "TV" });
    expect(r.status).toBe(404);
    expect((await call("/campaigns/action", keyB, { campaignId: camp, action: "publicar" })).status).toBe(404);
  });

  it("prêmios: só até o número de ganhadores, e publicar sem prêmio falha", async () => {
    expect((await call("/campaigns/action", keyA, { campaignId: camp, action: "publicar" })).status).toBe(409);
    expect((await call("/prizes/set", keyA, { campaignId: camp, position: 3, name: "Fone" })).status).toBe(400);
    expect((await call("/prizes/set", keyA, { campaignId: camp, position: 1, name: "Smart TV", image: "/prizes/tv.svg", referenceValueCents: 250000 })).status).toBe(200);
    expect((await call("/prizes/set", keyA, { campaignId: camp, position: 2, name: "Celular", image: "/prizes/phone.svg" })).status).toBe(200);
    expect((await call("/prizes/set", keyA, { campaignId: camp, position: 2, name: "x", image: "/etc/passwd" })).status).toBe(400);
    const c = (await overview()).find((x) => x.id === camp);
    expect(c.prizes.map((p: any) => p.name)).toEqual(["Smart TV", "Celular"]);
  });

  it("publicar com início no passado abre a campanha; aberta não edita", async () => {
    const r = await call("/campaigns/action", keyA, { campaignId: camp, action: "publicar", por: "Lucas" });
    expect(r.status).toBe(200);
    const c = (await overview()).find((x) => x.id === camp);
    expect(c).toMatchObject({ state: "ACTIVE", editable: false, actions: ["pausar", "encerrar"] });
    expect((await call("/prizes/set", keyA, { campaignId: camp, position: 1, name: "Outra" })).status).toBe(409);
    expect((await call("/campaigns/action", keyA, { campaignId: camp, action: "apurar" })).status).toBe(409);
  });

  it("encerrar, apurar pelo motor e listar ganhadores com contrato; não apura duas vezes", async () => {
    for (const ext of ["an_p1", "an_p2", "an_p3"]) {
      const m = await call("/complete", keyA, { externalCustomerId: ext, missionKey: "instagram", tickets: 2 }, "/api/v1/integrations/partners/missions");
      expect(m.body.status).toBe("issued");
    }
    await ctx.db.query("UPDATE tickets SET external_contract_id = '777' WHERE campaign_id = ?", [camp]);
    expect((await call("/campaigns/action", keyA, { campaignId: camp, action: "encerrar" })).status).toBe(200);
    const ap = await call("/campaigns/action", keyA, { campaignId: camp, action: "apurar", por: "Lucas" });
    expect(ap.status).toBe(200);
    expect(ap.body.winners).toBe(2);
    const c = (await overview()).find((x) => x.id === camp);
    expect(c.state).toBe("DRAWN");
    expect(c.draw.entries).toBe(6);
    expect(c.winners).toHaveLength(2);
    expect(c.winners[0]).toMatchObject({ position: 1, prize: "Smart TV", contract: "777", deliveredAt: null });
    expect(["an_p1", "an_p2", "an_p3"]).toContain(c.winners[0].externalCustomerId);
    expect((await call("/campaigns/action", keyA, { campaignId: camp, action: "apurar" })).status).toBe(409);
    const [a] = await ctx.db.query<any[]>("SELECT actor_kind FROM audit_logs WHERE target_id = ? AND action = 'draw.executed'", [camp]);
    expect(a[0].actor_kind).toBe("integration");
  });

  it("apuração pela Loteria Federal: valida, usa o resultado e guarda o concurso", async () => {
    const r = await call("/campaigns/create", keyA, { title: "Sorteio Federal", summary: "Teste da Federal", startsAt: dia(-3), endsAt: dia(10), drawAt: dia(12), winnersCount: 2 });
    const id = r.body.id;
    await call("/prizes/set", keyA, { campaignId: id, position: 1, name: "Smart TV", image: "/prizes/tv.svg" });
    await call("/prizes/set", keyA, { campaignId: id, position: 2, name: "Celular", image: "/prizes/phone.svg" });
    expect((await call("/campaigns/action", keyA, { campaignId: id, action: "publicar" })).status).toBe(200);
    for (const ext of ["an_f1", "an_f2", "an_f3", "an_f4"]) await call("/complete", keyA, { externalCustomerId: ext, missionKey: "instagram", tickets: 1 }, "/api/v1/integrations/partners/missions");
    expect((await call("/campaigns/action", keyA, { campaignId: id, action: "encerrar" })).status).toBe(200);
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const amanha = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const pouco = await call("/campaigns/action", keyA, { campaignId: id, action: "apurar", federal: { contest: 6000, date: hoje, numbers: [12345] } });
    expect(pouco.body, JSON.stringify(pouco.body)).toMatchObject({ error: "federal_insufficient" });
    const futuro = await call("/campaigns/action", keyA, { campaignId: id, action: "apurar", federal: { contest: 6000, date: amanha, numbers: [12345, 67890] } });
    expect(futuro.status).toBe(400);
    expect((await overview()).find((x) => x.id === id).state).toBe("CLOSED");
    const ok = await call("/campaigns/action", keyA, { campaignId: id, action: "apurar", por: "Lucas", federal: { contest: 6000, date: hoje, numbers: [12345, 67890, 11111, 22222, 33333] } });
    expect(ok.status).toBe(200);
    const c = (await overview()).find((x) => x.id === id);
    expect(c.draw.method).toBe("FEDERAL_LOTTERY_V1");
    expect(c.draw.federal).toEqual({ contest: 6000, date: hoje, numbers: [12345, 67890, 11111, 22222, 33333] });
    // Refaz a conta: posição 1 = lista[12345 % 4]; posição 2 = lista restante[67890 % 3].
    const [lista] = await ctx.db.query<any[]>("SELECT e.lucky_number FROM draw_snapshot_entries e JOIN draw_snapshots s ON s.id = e.snapshot_id WHERE s.campaign_id = ? ORDER BY e.ordinal", [id]);
    const pool = lista.map((x) => x.lucky_number as number);
    const p1 = pool.splice(12345 % 4, 1)[0];
    const p2 = pool.splice(67890 % 3, 1)[0];
    expect(c.winners.map((w: any) => w.luckyNumber)).toEqual([p1, p2]);
    const part = await call("/campaigns/participants", keyA, { campaignId: id });
    expect(part.status).toBe(200);
    expect(part.body.items).toHaveLength(4);
    expect(part.body.items[0]).toMatchObject({ numeros: 1 });
    expect((await call("/campaigns/participants", keyB, { campaignId: id })).status).toBe(404);
  });

  it("marca e desmarca a entrega; ganhador de outra empresa dá 404", async () => {
    const w = (await overview()).find((x) => x.id === camp).winners[0];
    expect((await call("/winners/delivery", keyB, { winnerId: w.id, delivered: true })).status).toBe(404);
    expect((await call("/winners/delivery", keyA, { winnerId: w.id, delivered: true, note: "Retirou na loja" })).status).toBe(200);
    let x = (await overview()).find((c) => c.id === camp).winners[0];
    expect(x.deliveredAt).not.toBeNull();
    expect(x.deliveryNote).toBe("Retirou na loja");
    expect((await call("/winners/delivery", keyA, { winnerId: w.id, delivered: false })).status).toBe(200);
    x = (await overview()).find((c) => c.id === camp).winners[0];
    expect(x.deliveredAt).toBeNull();
  });

  it("não existe campo para escolher ganhador", async () => {
    const r = await call("/campaigns/action", keyA, { campaignId: camp, action: "apurar", winnerTicketId: "x" });
    expect(r.status).toBe(400);
  });
});
