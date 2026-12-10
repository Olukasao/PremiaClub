// Vitrine pública (/api/v1/public/*): abre sem login, só leitura, sem rascunhos e sem dados sensíveis.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, campaign, participant, tenant, type Ctx } from "./helpers.js";
import { uuid } from "../src/lib/crypto.js";

let ctx: Ctx;
let A: Awaited<ReturnType<typeof tenant>>;
let live: string, draft: string, testing: string;
const get = (url: string) => ctx.app.inject({ method: "GET", url, headers: { host: "127.0.0.1" } });

beforeAll(async () => {
  ctx = await boot();
  A = await tenant(ctx, "pub-a");
  live = await campaign(ctx, A.id, { state: "ACTIVE" });
  draft = await campaign(ctx, A.id, { state: "DRAFT" });
  testing = await campaign(ctx, A.id, { state: "SANDBOX_TESTING", kind: "SANDBOX_EXPERIMENT" });
  await participant(ctx, A.id, "pub_p1");
  await ctx.db.query("INSERT INTO campaign_regulations (id, campaign_id, version, body, sha256, created_by) VALUES (?,?,1,'texto','" + "a".repeat(64) + "',?)", [uuid(), draft, ctx.adminId]);
});
afterAll(async () => { await ctx.app.close(); });

describe("vitrine pública", () => {
  it("lista campanhas sem sessão, só as publicadas", async () => {
    const r = await get("/api/v1/public/campaigns");
    expect(r.statusCode).toBe(200);
    const ids = r.json().items.map((c: any) => c.id);
    expect(ids).toContain(live);
    expect(ids).not.toContain(draft);
    expect(ids).not.toContain(testing);
  });

  it("loja lista só campanha experimental aberta, com preço do servidor", async () => {
    const r = await get("/api/v1/public/shop");
    expect(r.statusCode).toBe(200);
    const b = r.json();
    const ids = b.items.map((c: any) => c.id);
    expect(ids).toContain(testing);
    expect(ids).not.toContain(live);
    expect(ids).not.toContain(draft);
    expect(b.fictitious).toBe(true);
    expect(b.maxPerOrder).toBe(50);
    expect(JSON.stringify(b)).not.toMatch(/tenant_id|participant|ticket_id/);
  });

  it("rascunho responde 404 no detalhe e no regulamento", async () => {
    expect((await get(`/api/v1/public/campaigns/${draft}`)).statusCode).toBe(404);
    expect((await get(`/api/v1/public/campaigns/${draft}/regulations/1`)).statusCode).toBe(404);
    expect((await get(`/api/v1/public/campaigns/${live}`)).statusCode).toBe(200);
  });

  it("não expõe ids de empresa, regras, bilhetes nem participantes", async () => {
    const bodies = await Promise.all(["campaigns", `campaigns/${live}`, "draws", "winners", "stats"].map(async (p) => (await get(`/api/v1/public/${p}`)).body));
    for (const b of bodies) {
      expect(b).not.toMatch(/tenant_id|tenantId|participant|external_|cpf|email|password|max_tickets|rule/i);
      expect(b).not.toContain(A.id);
    }
  });

  it("página de conteúdo em rascunho não aparece", async () => {
    await ctx.db.query("INSERT INTO content_pages (slug, status, title, body) VALUES ('rascunho-x', 'draft', 'R', '{}'), ('publicada-x', 'published_sandbox', 'P', '{\"text\":\"ok\"}')");
    const d = await get("/api/v1/public/content/rascunho-x");
    expect(d.statusCode).toBe(200);
    expect(d.json().page).toBeNull();
    expect(d.body).not.toContain("draft");
    const ok = await get("/api/v1/public/content/publicada-x");
    expect(ok.json().page.body.text).toBe("ok");
  });

  it("não aceita escrita", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/api/v1/public/campaigns", headers: { host: "127.0.0.1", "content-type": "application/json" }, payload: "{}" });
    expect([403, 404, 405]).toContain(r.statusCode);
  });
});
