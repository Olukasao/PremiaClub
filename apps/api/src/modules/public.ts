import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { notFound } from "../lib/errors.js";

/**
 * Vitrine pública (sem login): campanhas, sorteios, ganhadores e páginas institucionais.
 * Somente leitura. Nunca expõe bilhetes, participantes, faturas, chaves nem dados internos das empresas.
 * Rascunhos e campanhas em teste (DRAFT, SANDBOX_TESTING) e arquivadas não aparecem.
 * Ganhadores aparecem só pelo apelido público e cidade (já é o que o relatório de apuração guarda).
 */
const PUBLIC_STATES = ["SCHEDULED", "ACTIVE", "PAUSED", "CLOSED", "SNAPSHOT_LOCKED", "DRAWN"] as const;
const IN_STATES = `c.state IN (${PUBLIC_STATES.map((s) => `'${s}'`).join(",")})`; // lista fixa, sem entrada do usuário

const n = (x: unknown) => Number(x ?? 0);
const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

function campaignPublic(r: any) {
  return {
    id: r.id, slug: r.slug, title: r.title, summary: r.summary, description: r.description, kind: r.kind, state: r.state,
    visualTheme: r.visual_theme, heroImage: r.hero_image, startsAt: r.starts_at, endsAt: r.ends_at, drawAt: r.draw_at,
    ticketsIssued: n(r.tickets_issued), winnersCount: n(r.winners_count), partner: r.trade_name, sandbox: true,
    mainPrize: r.prize_name ? { name: r.prize_name, image: r.prize_image, referenceValueCents: r.prize_value == null ? null : n(r.prize_value) } : null,
  };
}

const CAMPAIGN_SELECT = `
  SELECT c.*, t.trade_name, p.name prize_name, p.image prize_image, p.reference_value_cents prize_value
    FROM campaigns c JOIN tenants t ON t.id = c.tenant_id
    LEFT JOIN campaign_prizes p ON p.campaign_id = c.id AND p.position = 1`;

export function publicRoutes(app: FastifyInstance, db: Pool, _cfg: AppConfig) {
  app.get("/api/v1/public/campaigns", async () => {
    const [r] = await db.query<any[]>(`${CAMPAIGN_SELECT} WHERE ${IN_STATES} ORDER BY FIELD(c.state,'ACTIVE','SCHEDULED','PAUSED','CLOSED','SNAPSHOT_LOCKED','DRAWN'), c.draw_at`);
    return { items: r.map(campaignPublic) };
  });

  app.get("/api/v1/public/campaigns/:id", async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const [r] = await db.query<any[]>(`${CAMPAIGN_SELECT} WHERE c.id = ? AND ${IN_STATES}`, [id]);
    if (!r[0]) throw notFound("Campanha");
    const [prizes] = await db.query<any[]>("SELECT position, name, description, image, reference_value_cents FROM campaign_prizes WHERE campaign_id=? ORDER BY position", [id]);
    const [partners] = await db.query<any[]>("SELECT t.trade_name name, cp.role FROM campaign_partners cp JOIN tenants t ON t.id=cp.tenant_id WHERE cp.campaign_id=?", [id]);
    const [regs] = await db.query<any[]>("SELECT version, sha256, created_at FROM campaign_regulations WHERE campaign_id=? ORDER BY version DESC", [id]);
    const [d] = await db.query<any[]>("SELECT v.report, v.report_sha256 FROM draws dr JOIN verification_records v ON v.draw_id = dr.id WHERE dr.campaign_id=?", [id]);
    const report = d[0] ? parse(d[0].report) : null;
    return {
      campaign: campaignPublic(r[0]),
      prizes: prizes.map((p) => ({ position: p.position, name: p.name, description: p.description, image: p.image, referenceValueCents: p.reference_value_cents == null ? null : n(p.reference_value_cents) })),
      partners, regulations: regs,
      draw: report ? publicDraw(report, d[0].report_sha256) : null,
    };
  });

  app.get("/api/v1/public/campaigns/:id/regulations/:version", async (req) => {
    const p = z.object({ id: z.string().uuid(), version: z.coerce.number().int().min(1) }).parse(req.params);
    const [c] = await db.query<any[]>(`SELECT 1 FROM campaigns c WHERE c.id=? AND ${IN_STATES}`, [p.id]);
    if (!c[0]) throw notFound("Campanha");
    const [r] = await db.query<any[]>("SELECT version, body, sha256, created_at FROM campaign_regulations WHERE campaign_id=? AND version=?", [p.id, p.version]);
    if (!r[0]) throw notFound("Regulamento");
    return r[0];
  });

  /** Sorteios: próximos (pela data de apuração) e realizados (com as provas de verificação). */
  /**
   * Loja de bilhetes (vitrine): campanhas experimentais que aceitam pedido FICTÍCIO e o preço unitário do servidor.
   * Só leitura e só SANDBOX_EXPERIMENT (é o único tipo que o checkout aceita, ver orders.ts). Apurações descartáveis do Lab ficam de fora.
   */
  app.get("/api/v1/public/shop", async () => {
    const [r] = await db.query<any[]>(`${CAMPAIGN_SELECT} WHERE c.kind = 'SANDBOX_EXPERIMENT' AND c.state IN ('ACTIVE','SANDBOX_TESTING') AND c.slug NOT LIKE 'demo-apuracao-%' ORDER BY c.draw_at`);
    const [s] = await db.query<any[]>("SELECT value FROM system_settings WHERE setting_key='sandbox.unit_price_cents'");
    return { items: r.map(campaignPublic), unitPriceCents: s[0] ? n(parse(s[0].value)) : null, maxPerOrder: 50, fictitious: true };
  });

  app.get("/api/v1/public/draws", async () => {
    const [r] = await db.query<any[]>(
      `${CAMPAIGN_SELECT.replace("SELECT c.*,", "SELECT c.*, ds.canonical_sha256 snap_sha, ds.entries_count snap_entries, dr.executed_at, v.report, v.report_sha256,")}
        LEFT JOIN draw_snapshots ds ON ds.campaign_id = c.id
        LEFT JOIN draws dr ON dr.campaign_id = c.id
        LEFT JOIN verification_records v ON v.draw_id = dr.id
       WHERE ${IN_STATES} ORDER BY c.draw_at`);
    return {
      items: r.map((x) => ({
        campaign: campaignPublic(x),
        snapshot: x.snap_sha ? { sha256: x.snap_sha, entries: n(x.snap_entries) } : null,
        draw: x.report ? publicDraw(parse(x.report), x.report_sha256) : null,
      })),
    };
  });

  app.get("/api/v1/public/winners", async () => {
    const [r] = await db.query<any[]>(
      `SELECT c.id, c.title, t.trade_name, v.report, v.report_sha256 FROM draws dr
         JOIN campaigns c ON c.id = dr.campaign_id JOIN tenants t ON t.id = c.tenant_id
         JOIN verification_records v ON v.draw_id = dr.id
        ORDER BY dr.executed_at DESC LIMIT 100`);
    const items = r.flatMap((x) => {
      const d = publicDraw(parse(x.report), x.report_sha256);
      return d.results.map((w) => ({ ...w, campaignId: x.id, campaign: x.title, partner: x.trade_name, executedAt: d.executedAt }));
    });
    return { items };
  });

  app.get("/api/v1/public/stats", async () => {
    const [[s]] = (await db.query<any[]>(
      `SELECT (SELECT COUNT(*) FROM campaigns c WHERE c.state IN ('ACTIVE','SCHEDULED')) open_campaigns,
              (SELECT COUNT(*) FROM campaigns c WHERE c.state = 'DRAWN') drawn,
              (SELECT COUNT(*) FROM winners) winners,
              (SELECT COUNT(*) FROM tenants WHERE status IN ('demo','active')) partners`)) as any;
    return { openCampaigns: n(s.open_campaigns), drawnCampaigns: n(s.drawn), winners: n(s.winners), partners: n(s.partners), sandbox: true };
  });

  /** Páginas institucionais publicadas no CMS. */
  app.get("/api/v1/public/content/:slug", async (req) => {
    const { slug } = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,64}$/) }).parse(req.params);
    const [r] = await db.query<any[]>("SELECT slug, title, body, version, updated_at FROM content_pages WHERE slug=? AND status='published_sandbox'", [slug]);
    // Sem versão publicada: page=null e o site mostra o texto padrão (rascunho nunca sai daqui).
    return { page: r[0] ? { ...r[0], body: parse(r[0].body) } : null };
  });
}

/** Só o que é público num relatório de apuração: sem ids internos de snapshot. */
function publicDraw(report: any, reportSha256: string): { executedAt: string; algorithm: string; algorithmDescription: string; snapshot: { sha256: string; entries: number }; reportSha256: string; results: { position: number; luckyNumber: number; winnerAlias: string; city: string; prize: string }[] } {
  return {
    executedAt: report.executedAt as string,
    algorithm: report.algorithm as string,
    algorithmDescription: report.algorithmDescription as string,
    snapshot: { sha256: report.snapshot?.sha256 as string, entries: n(report.snapshot?.entries) },
    reportSha256,
    results: (report.results ?? []).map((w: any) => ({ position: n(w.position), luckyNumber: n(w.luckyNumber), winnerAlias: String(w.winnerAlias ?? ""), city: String(w.city ?? ""), prize: String(w.prize ?? "") })),
  };
}
