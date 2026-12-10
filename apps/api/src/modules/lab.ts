import type { FastifyInstance } from "fastify";
import type { Pool } from "mysql2/promise";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { assertSandbox } from "../config.js";
import { AppError, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { decrypt, encrypt, hmac, sha256, token, uuid } from "../lib/crypto.js";
import { withTx } from "../db/pool.js";
import { addDays, localDate, virtualNow } from "../lib/time.js";
import { csrfFor, requirePerm } from "./auth.js";
import { createPartnerKey } from "./admin.js";
import { enqueue } from "./jobs.js";
import { MockSGPProvider, signPartnerRequest } from "./integrations/providers.js";
import { ingestPaymentEvent, processPaymentEvent } from "./integrations/payment-events.js";
import { transitionInTx } from "./campaigns.js";
import { DrawEngine } from "./draw.js";
import type { PaymentEvent } from "@premiaclub/shared";

/* ============================ Dados sintéticos ============================ */
const FIRST = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fábio", "Gabriela", "Heitor", "Isadora", "João", "Kátia", "Lucas", "Mariana", "Nicolas", "Olívia", "Paulo", "Quitéria", "Rafael", "Sofia", "Tiago", "Úrsula", "Vinícius", "Wesley", "Yasmin", "Zeca", "Beatriz", "Caio", "Débora", "Enzo", "Flávia", "Gustavo", "Helena", "Igor", "Júlia", "Leandro", "Melissa", "Otávio", "Priscila", "Renato", "Sabrina", "Teresa", "Valéria"];
const LAST = ["Almeida", "Barbosa", "Cardoso", "Duarte", "Esteves", "Ferraz", "Gouveia", "Holanda", "Igarashi", "Jardim", "Lacerda", "Machado", "Nogueira", "Oliveira", "Pacheco", "Queiroz", "Rezende", "Siqueira", "Teixeira", "Vasconcelos"];
const CITIES = ["Vila Aurora", "Porto Sereno", "Campo Alto", "Serra Clara", "Lago Azul", "Monte Verde", "Ribeira Nova"]; // cidades fictícias
const PLANS: [string, number][] = [["Fibra 300", 9990], ["Fibra 500", 12990], ["Fibra 700", 16999], ["Fibra 1 Giga", 21990]];
const pick = <T,>(a: readonly T[]) => a[randomInt(a.length)]!;

/** Documento claramente SINTÉTICO (não tem formato de CPF válido → nunca coincide com pessoa real). */
const synthDoc = () => `SBX${String(randomInt(1e9)).padStart(9, "0")}`;

/* ============================ Progresso (em memória) ============================ */
export const labProgress: { task: string | null; done: number; total: number; startedAt: number | null; finishedAt: number | null; log: string[] } =
  { task: null, done: 0, total: 0, startedAt: null, finishedAt: null, log: [] };
function plog(msg: string) { labProgress.log.unshift(`${new Date().toISOString().slice(11, 19)} ${msg}`); labProgress.log.length = Math.min(labProgress.log.length, 40); }

/* ============================ Helpers ============================ */
async function settingNum(db: Pool, key: string) {
  const [r] = await db.query<any[]>("SELECT value FROM system_settings WHERE setting_key=?", [key]);
  return Number(typeof r[0]?.value === "string" ? JSON.parse(r[0].value) : r[0]?.value ?? 0);
}

async function tenantKey(db: Pool, cfg: AppConfig, tenantId: string): Promise<{ publicKey: string; secret: string }> {
  // O Lab guarda a chave pública cifrada em tenant_settings para poder assinar como o parceiro faria.
  const [r] = await db.query<any[]>("SELECT value FROM tenant_settings WHERE tenant_id=? AND setting_key='lab.signing_key'", [tenantId]);
  if (r[0]) { const v = typeof r[0].value === "string" ? JSON.parse(r[0].value) : r[0].value; return { publicKey: decrypt(cfg.dataKey, v.pk), secret: decrypt(cfg.dataKey, v.sk) }; }
  const k = await createPartnerKey(db, cfg, tenantId, null);
  await db.query("INSERT INTO tenant_settings (tenant_id, setting_key, value) VALUES (?, 'lab.signing_key', ?)", [tenantId, JSON.stringify({ pk: encrypt(cfg.dataKey, k.publicKey), sk: encrypt(cfg.dataKey, k.secret) })]);
  return { publicKey: k.publicKey, secret: k.secret };
}

/** Envia pelo caminho HTTP REAL (app.inject em memória — nenhum socket de rede), assinado com HMAC. */
export async function sendSigned(app: FastifyInstance, key: { publicKey: string; secret: string }, body: unknown, opts: { tsOffset?: number; tamper?: boolean; signatureOverride?: string } = {}) {
  const raw = JSON.stringify(body);
  const { ts, signature } = signPartnerRequest(key.secret, raw, Math.floor(Date.now() / 1000) + (opts.tsOffset ?? 0));
  const res = await app.inject({
    method: "POST", url: "/api/v1/integrations/partners/payment-events",
    headers: { "content-type": "application/json", "x-pc-key": key.publicKey, "x-pc-timestamp": ts, "x-pc-signature": opts.signatureOverride ?? signature },
    payload: opts.tamper ? raw.replace(/"amountInCents":(\d+)/, '"amountInCents":1') : raw,
  });
  return { status: res.statusCode, body: res.json() as any, signature, ts };
}

async function createTenant(db: Pool, slug: string, name: string, color: string, logo: string, legal: string) {
  const [r] = await db.query<any[]>("SELECT id FROM tenants WHERE slug=?", [slug]);
  if (r[0]) return r[0].id as string;
  const id = uuid();
  await db.query("INSERT INTO tenants (id, slug, trade_name, legal_id_masked, brand_color, logo_text, status) VALUES (?,?,?,?,?,?, 'demo')", [id, slug, name, legal, color, logo]);
  for (const p of ["mock_sgp", "mock_sso", "mock_payment", "mock_notification"]) await db.query("INSERT IGNORE INTO partner_integrations (id, tenant_id, provider) VALUES (?,?,?)", [uuid(), id, p]);
  return id;
}

/** Gera N participantes sintéticos vinculados a um tenant. Inserção em lote. */
export async function generateCustomers(db: Pool, cfg: AppConfig, tenantId: string, count: number, prefix: string) {
  const [[{ c }]] = (await db.query<any[]>("SELECT COUNT(*) c FROM partner_customer_links WHERE tenant_id=?", [tenantId])) as any;
  const start = Number(c);
  for (let i = 0; i < count; i += 500) {
    const n = Math.min(500, count - i);
    const P: unknown[] = [], PII: unknown[] = [], L: unknown[] = [], C: unknown[] = [];
    for (let j = 0; j < n; j++) {
      const id = uuid(); const first = pick(FIRST); const last = pick(LAST); const doc = synthDoc(); const k = start + i + j + 1;
      P.push(id, `${first} ${last[0]}.`, pick(CITIES));
      PII.push(id, encrypt(cfg.dataKey, `${first} ${last} (fictício)`), encrypt(cfg.dataKey, doc), hmac(cfg.dataKey, doc), `SBX•••••${doc.slice(-4)}`, encrypt(cfg.dataKey, `${first.toLowerCase()}.${k}@exemplo.invalid`));
      L.push(uuid(), tenantId, id, `${prefix}_cust_${String(k).padStart(5, "0")}`);
      C.push(id, "campaign_participation", "consent", 1, "sbx-1");
    }
    await withTx(db, async (tx) => {
      await tx.query(`INSERT INTO participants (id, public_alias, city) VALUES ${Array(n).fill("(?,?,?)").join(",")}`, P);
      await tx.query(`INSERT INTO participant_pii (participant_id, full_name_enc, doc_enc, doc_hash, doc_masked, email_enc) VALUES ${Array(n).fill("(?,?,?,?,?,?)").join(",")}`, PII);
      await tx.query(`INSERT INTO partner_customer_links (id, tenant_id, participant_id, external_customer_id) VALUES ${Array(n).fill("(?,?,?,?)").join(",")}`, L);
      await tx.query(`INSERT INTO participant_consents (participant_id, purpose, legal_basis, granted, version) VALUES ${Array(n).fill("(?,?,?,?,?)").join(",")}`, C);
    });
    labProgress.done += n;
  }
  return count;
}

/**
 * Histórico de faturas (MockSGP). Modelo sintético: pontualidade base ~61% antes da campanha e ~76% durante.
 * Retorna as faturas pagas dentro do período da campanha (para virar eventos de pagamento).
 */
async function generateInvoices(db: Pool, tenantId: string, prefix: string, months: number, campaignStart: Date, now: Date) {
  const [links] = await db.query<any[]>("SELECT external_customer_id FROM partner_customer_links WHERE tenant_id=? ORDER BY external_customer_id", [tenantId]);
  const out: { invoiceId: string; customerId: string; contractId: string; dueDate: string; paidAt: Date | null; amount: number; partial: boolean }[] = [];
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 10, 12));
  for (let m = months - 1; m >= 0; m--) {
    const due = new Date(base); due.setUTCMonth(due.getUTCMonth() - m);
    const dueIso = due.toISOString().slice(0, 10);
    if (dueIso > localDate(now)) continue;
    const inCampaign = due >= campaignStart;
    const rows: unknown[] = [];
    for (const l of links) {
      const cust = l.external_customer_id as string;
      const plan = PLANS[Number(cust.slice(-1)) % PLANS.length]!;
      const r = Math.random();
      const pOnTime = inCampaign ? 0.76 : 0.61;
      let paidAt: Date | null = null, status = "paid", partial = false;
      if (r < pOnTime) paidAt = new Date(due.getTime() - randomInt(0, 9) * 86400_000 + randomInt(0, 36000) * 1000);
      else if (r < pOnTime + 0.2) paidAt = new Date(due.getTime() + randomInt(1, 20) * 86400_000);
      else if (r < pOnTime + 0.23) { paidAt = new Date(due.getTime() - 86400_000); status = "partial"; partial = true; }
      else status = "open";
      if (paidAt && paidAt > now) { paidAt = null; status = "open"; }
      const invoiceId = `${prefix}_inv_${cust.slice(-5)}_${dueIso.slice(0, 7).replace("-", "")}`;
      const contractId = `${prefix}_ctr_${cust.slice(-5)}`;
      rows.push(uuid(), tenantId, invoiceId, cust, contractId, plan[0], dueIso, plan[1], status, paidAt);
      if (inCampaign && paidAt) out.push({ invoiceId, customerId: cust, contractId, dueDate: dueIso, paidAt, amount: plan[1], partial });
    }
    for (let i = 0; i < rows.length; i += 10 * 800) {
      const chunk = rows.slice(i, i + 10 * 800);
      await db.query(`INSERT IGNORE INTO sandbox_invoices (id, tenant_id, external_invoice_id, external_customer_id, external_contract_id, plan_name, due_date, amount_cents, status, paid_at) VALUES ${Array(chunk.length / 10).fill("(?,?,?,?,?,?,?,?,?,?)").join(",")}`, chunk);
    }
    plog(`faturas ${dueIso.slice(0, 7)} geradas (${links.length})`);
  }
  return out;
}

async function createCampaign(db: Pool, cfg: AppConfig, c: { tenantId: string; slug: string; title: string; summary: string; kind: string; theme: string; image: string; starts: Date; ends: Date; draw: Date; prizes: [string, string, number][]; partners?: string[]; ruleTenants: string[]; target: string; winners?: number; source?: "partner_payment" | "sandbox_order" }) {
  const [ex] = await db.query<any[]>("SELECT id FROM campaigns WHERE tenant_id=? AND slug=?", [c.tenantId, c.slug]);
  if (ex[0]) return ex[0].id as string;
  const id = uuid();
  const reg = `REGULAMENTO DE DEMONSTRAÇÃO — ${c.title}\n\nSANDBOX — SEM VALIDADE COMERCIAL.\n\n1. Este texto é um modelo fictício para testar o versionamento de regulamentos. Não constitui oferta, promoção comercial autorizada ou compromisso de entrega de prêmio.\n2. Participação: ${c.summary}\n3. Apuração: algoritmo CSPRNG_SNAPSHOT_V1 sobre snapshot congelado, apenas para demonstração. Uma campanha real exigirá modalidade autorizada e regras aprovadas.\n4. Dados: todos os participantes são sintéticos.`;
  await withTx(db, async (tx) => {
    await tx.query(`INSERT INTO campaigns (id, tenant_id, slug, title, summary, kind, visual_theme, hero_image, starts_at, ends_at, draw_at, winners_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, c.tenantId, c.slug, c.title, c.summary, c.kind, c.theme, c.image, c.starts, c.ends, c.draw, c.winners ?? 1]);
    await tx.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue, can_view_participants) VALUES (?,?, 'owner', 1, 1)", [id, c.tenantId]);
    for (const p of c.partners ?? []) await tx.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue, can_view_participants) VALUES (?,?, 'participant', 1, 0)", [id, p]);
    for (const [i, [name, desc, val]] of c.prizes.entries())
      await tx.query("INSERT INTO campaign_prizes (id, campaign_id, tenant_id, position, name, description, image, reference_value_cents) VALUES (?,?,?,?,?,?,?,?)", [uuid(), id, c.tenantId, i + 1, name, desc, c.image, val]);
    for (const t of c.ruleTenants)
      await tx.query("INSERT INTO campaign_rules (id, campaign_id, tenant_id, rule_tag, source, config) VALUES (?,?,?,?,?,?)",
        [uuid(), id, t, c.source === "sandbox_order" ? "lab_checkout" : "on_time_invoice", c.source ?? "partner_payment", JSON.stringify({ paymentWindow: "on_or_before_due", earlyDays: 1, ticketsPerInvoice: 1, streakBonus: { months: 3, extraTickets: 1 }, maxTicketsPerCustomer: 12, maxTicketsPerContract: 12, requireFullPayment: true, useClearingDate: false, eligibleContractPrefixes: [] })]);
    await tx.query("INSERT INTO campaign_regulations (id, campaign_id, version, body, sha256) VALUES (?,?,1,?,?)", [uuid(), id, reg, sha256(reg)]);
    await audit(tx, cfg.auditChainKey, { tenantId: c.tenantId, actorKind: "system", action: "campaign.created", targetType: "campaign", targetId: id, detail: { title: c.title, by: "lab" } });
  });
  // Caminho de estados até o alvo, sempre pela máquina de estados validada.
  const path: Record<string, string[]> = { SANDBOX_TESTING: ["SANDBOX_TESTING"], SCHEDULED: ["SANDBOX_TESTING", "SCHEDULED"], ACTIVE: ["SANDBOX_TESTING", "SCHEDULED", "ACTIVE"], CLOSED: ["SANDBOX_TESTING", "SCHEDULED", "ACTIVE"] };
  for (const s of path[c.target] ?? []) await withTx(db, (tx) => transitionInTx(tx, cfg, id, s as any, null, "lab: cenário demonstrativo"));
  return id;
}

/* ============================ Cenário completo ============================ */
export async function runScenario(app: FastifyInstance, db: Pool, cfg: AppConfig, opts: { customers: number; months: number }) {
  assertSandbox();
  const now = await virtualNow(db);
  labProgress.task = "cenario"; labProgress.done = 0; labProgress.total = opts.customers + 900; labProgress.startedAt = Date.now(); labProgress.finishedAt = null; labProgress.log = [];
  plog("criando empresas fictícias");
  const acessa = await createTenant(db, "acessanet-demo", "Acessanet (demonstração)", "#1FA2FF", "AN", "Parceira de demonstração");
  const farma = await createTenant(db, "farma-vida-demo", "Farma Vida (fictícia)", "#2BB673", "FV", "Empresa fictícia");
  const pulso = await createTenant(db, "academia-pulso-demo", "Academia Pulso (fictícia)", "#FF6B4A", "AP", "Empresa fictícia");
  const house = await createTenant(db, "premiaclub-lab", "PremiaClub Lab", "#E9C46A", "PC", "Ambiente interno");

  const mStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1, 3)); // campanha começou no 1º dia do mês passado
  const mEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 28, 23));
  const draw = new Date(mEnd.getTime() + 3 * 86400_000);

  plog("criando campanhas");
  const conexao = await createCampaign(db, cfg, { tenantId: acessa, slug: "conexao-premiada", title: "Conexão Premiada", summary: "Clientes que pagam a fatura até o vencimento recebem um número da sorte por fatura.", kind: "LOYALTY", theme: "champagne", image: "/prizes/console.svg", starts: mStart, ends: mEnd, draw, prizes: [["PlayStation 5", "Console de demonstração (prêmio fictício no sandbox)", 449900]], ruleTenants: [acessa], target: "ACTIVE" });
  const setup = await createCampaign(db, cfg, { tenantId: acessa, slug: "setup-dos-sonhos", title: "Setup dos Sonhos", summary: "Campanha coletiva: números emitidos por todas as empresas aderentes.", kind: "COLLECTIVE", theme: "electric", image: "/prizes/setup.svg", starts: mStart, ends: mEnd, draw: new Date(draw.getTime() + 7 * 86400_000), prizes: [["Setup gamer completo", "Monitor, cadeira e periféricos (fictício)", 1290000]], partners: [farma, pulso], ruleTenants: [acessa, farma, pulso], target: "ACTIVE" });
  await createCampaign(db, cfg, { tenantId: acessa, slug: "verao-conectado", title: "Verão Conectado", summary: "Campanha sazonal agendada para a próxima temporada.", kind: "SEASONAL", theme: "aurora", image: "/prizes/tv.svg", starts: new Date(mEnd.getTime() + 86400_000), ends: new Date(mEnd.getTime() + 60 * 86400_000), draw: new Date(mEnd.getTime() + 64 * 86400_000), prizes: [["Smart TV 65\"", "Televisor 4K (fictício)", 459900]], ruleTenants: [acessa], target: "SCHEDULED" });
  await createCampaign(db, cfg, { tenantId: farma, slug: "iphone-na-mao", title: "iPhone na Mão", summary: "Exclusiva para clientes da Farma Vida com compras identificadas.", kind: "PARTNER_EXCLUSIVE", theme: "midnight", image: "/prizes/phone.svg", starts: mStart, ends: mEnd, draw, prizes: [["iPhone", "Smartphone (fictício)", 749900]], ruleTenants: [farma], target: "ACTIVE" });
  const rota = await createCampaign(db, cfg, { tenantId: pulso, slug: "rota-livre", title: "Rota Livre", summary: "Mensalidade em dia vale número da sorte. Campanha encerrada (demonstração).", kind: "LOYALTY", theme: "champagne", image: "/prizes/moto.svg", starts: new Date(mStart.getTime() - 120 * 86400_000), ends: new Date(mStart.getTime() - 2 * 86400_000), draw: mStart, prizes: [["Motocicleta urbana", "Modelo fictício para demonstração visual", 1890000], ["Capacete premium", "Fictício", 129000], ["Kit viagem", "Fictício", 59000]], ruleTenants: [pulso], target: "ACTIVE", winners: 3 });
  await createCampaign(db, cfg, { tenantId: house, slug: "lab-de-bilhetes", title: "Lab de Bilhetes", summary: "Experimento de aquisição com saldo e pagamento fictícios. Sem valor real.", kind: "SANDBOX_EXPERIMENT", theme: "electric", image: "/prizes/ticket.svg", starts: mStart, ends: mEnd, draw, prizes: [["Vale-experiência fictício", "Sem valor", 0]], ruleTenants: [house], target: "SANDBOX_TESTING", source: "sandbox_order" });

  plog(`gerando ${opts.customers} clientes Acessanet (sintéticos)`);
  await generateCustomers(db, cfg, acessa, opts.customers, "an");
  await generateCustomers(db, cfg, farma, 500, "fv");
  await generateCustomers(db, cfg, pulso, 400, "ap");
  for (const t of [acessa, farma, pulso, house]) await tenantKey(db, cfg, t);

  // Rota Livre (já encerrada): emite bilhetes direto com período antigo, encerra, congela e apura.
  const [rs] = await db.query<any[]>("SELECT state FROM campaigns WHERE id=?", [rota]);
  if (rs[0].state === "ACTIVE") {
    plog("Rota Livre: emitindo histórico e apurando");
    const [pl] = await db.query<any[]>("SELECT l.external_customer_id FROM partner_customer_links l WHERE l.tenant_id=? LIMIT 400", [pulso]);
    for (const [i, l] of pl.entries()) {
      for (const mo of [1, 2, 3]) {
        if (Math.random() > 0.8) continue;
        const due = addDays(localDate(mStart), -30 * mo);
        const ev = MockSGPProvider.buildPaidEvent({ invoiceId: `ap_inv_${i}_${mo}`, customerId: l.external_customer_id, contractId: `ap_ctr_${i}`, dueDate: due, paidAt: new Date(due + "T10:00:00-03:00"), amountCents: 11990 });
        const r = await ingestPaymentEvent(db, cfg, pulso, ev, "system");
        await processPaymentEvent(db, cfg, r.id);
      }
    }
    await withTx(db, (tx) => transitionInTx(tx, cfg, rota, "CLOSED", null, "lab: encerramento"));
    await DrawEngine.lockSnapshot(db, cfg, rota, (await anyAdmin(db))!);
    await DrawEngine.execute(db, cfg, rota, (await anyAdmin(db))!);
  }

  plog(`gerando ${opts.months} meses de faturas`);
  const paid = await generateInvoices(db, acessa, "an", opts.months, mStart, now);
  labProgress.total = labProgress.done + paid.length; plog(`${paid.length} pagamentos no período → fila`);
  // Os eventos entram pela ingestão (idempotente) e são processados pelos workers via fila (SKIP LOCKED).
  for (let i = 0; i < paid.length; i += 50) {
    await Promise.all(paid.slice(i, i + 50).map((p) => ingestPaymentEvent(db, cfg, acessa, MockSGPProvider.buildPaidEvent({ ...p, amountCents: p.amount }), "system")));
    labProgress.done += Math.min(50, paid.length - i);
  }
  // alguns eventos da Farma para a coletiva
  const [fl] = await db.query<any[]>("SELECT external_customer_id FROM partner_customer_links WHERE tenant_id=? LIMIT 300", [farma]);
  for (const [i, l] of fl.entries()) {
    const due = localDate(new Date(now.getTime() - 5 * 86400_000));
    await ingestPaymentEvent(db, cfg, farma, MockSGPProvider.buildPaidEvent({ invoiceId: `fv_inv_${i}`, customerId: l.external_customer_id, contractId: `fv_ctr_${i}`, dueDate: due, paidAt: new Date(now.getTime() - 6 * 86400_000), amountCents: 8990 }), "system");
  }
  labProgress.finishedAt = Date.now(); labProgress.task = null;
  plog("cenário pronto — workers processando a fila");
  return { tenants: { acessa, farma, pulso, house }, campaigns: { conexao, setup, rota }, paymentsQueued: paid.length + fl.length };
}

async function anyAdmin(db: Pool): Promise<string | null> {
  const [r] = await db.query<any[]>("SELECT user_id FROM user_roles WHERE role_code='SUPER_ADMIN' LIMIT 1");
  return r[0]?.user_id ?? null;
}

/* ============================ Rotas do Lab ============================ */
const Scenario = z.enum(["early", "on_due", "late", "partial", "late_clearing", "refund", "duplicate", "renegotiated"]);

export function labRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  const guard = (req: any) => { assertSandbox(); return requirePerm(req, "lab.use"); };

  app.get("/api/v1/lab/status", async (req) => {
    guard(req);
    const now = await virtualNow(db);
    const [[jobs]] = (await db.query<any[]>("SELECT SUM(status='queued') queued, SUM(status='running') running, SUM(status='done') done, SUM(status='dead') dead FROM integration_jobs")) as any;
    const [[dups]] = (await db.query<any[]>("SELECT COUNT(*) c FROM (SELECT campaign_id, lucky_number FROM tickets GROUP BY campaign_id, lucky_number HAVING COUNT(*) > 1) x")) as any;
    const [[srcDups]] = (await db.query<any[]>("SELECT COUNT(*) c FROM (SELECT source_key FROM tickets GROUP BY source_key HAVING COUNT(*) > 1) x")) as any;
    const [tenants] = await db.query<any[]>("SELECT id, slug, trade_name FROM tenants ORDER BY created_at");
    const [camps] = await db.query<any[]>("SELECT id, title, state, kind, tenant_id, tickets_issued FROM campaigns ORDER BY created_at");
    return {
      env: { appEnv: cfg.appEnv, sandbox: true, bind: `${cfg.host}:${cfg.port}`, dbNetworking: "desligada (socket Unix)" },
      virtualNow: now, virtualOffsetMs: await settingNum(db, "lab.virtual_clock_offset_ms"),
      progress: labProgress, jobs: Object.fromEntries(Object.entries(jobs).map(([k, v]) => [k, Number(v ?? 0)])),
      integrity: { duplicateNumbers: Number(dups.c), duplicateSourceKeys: Number(srcDups.c) },
      tenants, campaigns: camps,
    };
  });

  app.post("/api/v1/lab/scenario", async (req) => {
    const a = guard(req);
    const b = z.object({ customers: z.number().int().min(10).max(10_000).default(8000), months: z.number().int().min(2).max(12).default(6) }).strict().parse(req.body ?? {});
    if (labProgress.task) throw new AppError(409, "busy", "Já existe uma tarefa do Lab em andamento.");
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "lab.scenario_started", detail: b });
    runScenario(app, db, cfg, b).catch((e) => { plog("ERRO: " + String(e?.message ?? e)); labProgress.task = null; labProgress.finishedAt = Date.now(); });
    return { started: true };
  });

  app.post("/api/v1/lab/customers", async (req) => {
    const a = guard(req);
    const b = z.object({ tenantId: z.string().uuid(), count: z.number().int().min(1).max(10_000) }).strict().parse(req.body);
    const [t] = await db.query<any[]>("SELECT slug FROM tenants WHERE id=?", [b.tenantId]);
    if (!t[0]) throw notFound("Empresa");
    labProgress.done = 0; labProgress.total = b.count;
    await generateCustomers(db, cfg, b.tenantId, b.count, t[0].slug.slice(0, 2));
    await audit(db, cfg.auditChainKey, { tenantId: b.tenantId, actorId: a.userId, actorKind: "user", action: "lab.customers_generated", detail: { count: b.count } });
    return { created: b.count };
  });

  /** Um pagamento simulado, pelo caminho HTTP assinado, processado na hora para mostrar a decisão. */
  app.post("/api/v1/lab/payments/simulate", async (req) => {
    const a = guard(req);
    const b = z.object({ tenantId: z.string().uuid(), scenario: Scenario, externalCustomerId: z.string().max(64).optional() }).strict().parse(req.body);
    const [l] = await db.query<any[]>(b.externalCustomerId ? "SELECT external_customer_id FROM partner_customer_links WHERE tenant_id=? AND external_customer_id=?" : "SELECT external_customer_id FROM partner_customer_links WHERE tenant_id=? ORDER BY RAND() LIMIT 1", b.externalCustomerId ? [b.tenantId, b.externalCustomerId] : [b.tenantId]);
    if (!l[0]) throw new AppError(409, "no_customers", "Gere clientes para esta empresa primeiro.");
    const cust = l[0].external_customer_id as string;
    const now = await virtualNow(db);
    const due = localDate(now);
    const inv = `lab_${token(6)}`;
    const key = await tenantKey(db, cfg, b.tenantId);
    const at = (days: number) => new Date(new Date(due + "T12:00:00-03:00").getTime() + days * 86400_000);
    const base = { invoiceId: inv, customerId: cust, contractId: `ctr_${cust}`, dueDate: due, amountCents: 12990 };
    const steps: { label: string; status: number; body: any; processed?: any }[] = [];
    const send = async (label: string, ev: PaymentEvent) => {
      const r = await sendSigned(app, key, ev);
      const processed = r.status === 202 ? await processPaymentEvent(db, cfg, r.body.id) : undefined;
      steps.push({ label, status: r.status, body: r.body, processed });
    };
    switch (b.scenario) {
      case "early": await send("pagamento antecipado (3 dias antes)", MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(-3) })); break;
      case "on_due": await send("pagamento no dia do vencimento (23:30)", MockSGPProvider.buildPaidEvent({ ...base, paidAt: new Date(due + "T23:30:00-03:00") })); break;
      case "late": await send("pagamento 2 dias após o vencimento", MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(2) })); break;
      case "partial": await send("pagamento parcial (50%)", MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(-1), partial: true })); break;
      case "late_clearing": await send("pago em dia, compensação 3 dias depois", MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(0), clearedAt: at(3) })); break;
      case "renegotiated": await send("fatura renegociada", { ...MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(-1) }), status: "renegotiated", eventType: "invoice.renegotiated" }); break;
      case "duplicate": {
        const ev = MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(-1) });
        await send("evento original", ev); await send("mesmo evento reenviado", ev); await send("mesmo evento, 3ª vez", ev); break;
      }
      case "refund": {
        await send("pagamento em dia", MockSGPProvider.buildPaidEvent({ ...base, paidAt: at(-1) }));
        await send("estorno da mesma fatura", MockSGPProvider.buildRefundEvent(base)); break;
      }
    }
    await audit(db, cfg.auditChainKey, { tenantId: b.tenantId, actorId: a.userId, actorKind: "user", action: "lab.payment_simulated", detail: { scenario: b.scenario } });
    return { customer: cust, invoice: inv, dueDate: due, steps };
  });

  /** Rajada concorrente: N pagamentos, cada um enviado `copies` vezes em paralelo, processados em paralelo. */
  app.post("/api/v1/lab/payments/burst", async (req) => {
    const a = guard(req);
    const b = z.object({ tenantId: z.string().uuid(), count: z.number().int().min(10).max(5000).default(1000), copies: z.number().int().min(1).max(5).default(3), workers: z.number().int().min(1).max(16).default(8) }).strict().parse(req.body);
    const [links] = await db.query<any[]>("SELECT external_customer_id FROM partner_customer_links WHERE tenant_id=? ORDER BY RAND() LIMIT ?", [b.tenantId, b.count]);
    if (!links.length) throw new AppError(409, "no_customers", "Gere clientes primeiro.");
    const key = await tenantKey(db, cfg, b.tenantId);
    const now = await virtualNow(db);
    const due = localDate(now);
    const tag = token(4);
    const [[before]] = (await db.query<any[]>("SELECT COUNT(*) c FROM tickets")) as any;
    const t0 = Date.now();
    const events = links.map((l, i) => MockSGPProvider.buildPaidEvent({ invoiceId: `burst_${tag}_${i}`, customerId: l.external_customer_id, contractId: `ctr_${l.external_customer_id}`, dueDate: due, paidAt: new Date(now.getTime() - 3600_000), amountCents: 12990 }));
    const statuses: Record<string, number> = {};
    const ids = new Set<string>();
    const sends = events.flatMap((ev) => Array.from({ length: b.copies }, () => ev));
    for (let i = 0; i < sends.length; i += 200) {
      const rs = await Promise.all(sends.slice(i, i + 200).map((ev) => sendSigned(app, key, ev)));
      for (const r of rs) { const k = r.status === 202 ? (r.body.duplicate ? "202 duplicado" : "202 aceito") : String(r.status); statuses[k] = (statuses[k] ?? 0) + 1; if (r.body?.id) ids.add(r.body.id); }
    }
    const ingestMs = Date.now() - t0;
    // Cada evento é processado por `workers` tarefas AO MESMO TEMPO (pior caso de corrida).
    const list = [...ids];
    const t1 = Date.now();
    let processErrors = 0;
    for (let i = 0; i < list.length; i += 25) {
      await Promise.all(list.slice(i, i + 25).flatMap((id) => Array.from({ length: Math.min(b.workers, 3) }, () => processPaymentEvent(db, cfg, id).catch(() => { processErrors++; }))));
    }
    const processMs = Date.now() - t1;
    const [[after]] = (await db.query<any[]>("SELECT COUNT(*) c FROM tickets")) as any;
    const [[dupNum]] = (await db.query<any[]>("SELECT COUNT(*) c FROM (SELECT campaign_id, lucky_number FROM tickets GROUP BY campaign_id, lucky_number HAVING COUNT(*)>1) x")) as any;
    const [[dupSrc]] = (await db.query<any[]>("SELECT COUNT(*) c FROM (SELECT source_key FROM tickets GROUP BY source_key HAVING COUNT(*)>1) x")) as any;
    const [[perEvent]] = (await db.query<any[]>(`SELECT COUNT(*) c FROM (SELECT t.source_ref, t.campaign_id, COUNT(*) n FROM tickets t JOIN payment_events p ON p.id=t.source_ref WHERE p.external_invoice_id LIKE ? GROUP BY t.source_ref, t.campaign_id HAVING n > 2) x`, [`burst_${tag}_%`])) as any;
    const report = {
      requests: sends.length, uniqueEvents: list.length, httpStatuses: statuses, ingestMs, processMs, processErrors,
      ticketsCreated: Number(after.c) - Number(before.c), duplicateNumbers: Number(dupNum.c), duplicateSourceKeys: Number(dupSrc.c), eventsWithExcessTickets: Number(perEvent.c),
      verdict: Number(dupNum.c) === 0 && Number(dupSrc.c) === 0 && Number(perEvent.c) === 0 ? "APROVADO: nenhum bilhete duplicado" : "REPROVADO",
    };
    await audit(db, cfg.auditChainKey, { tenantId: b.tenantId, actorId: a.userId, actorKind: "user", action: "lab.burst", detail: { requests: report.requests, verdict: report.verdict } });
    return report;
  });

  /** Ataques de integração (todos devem ser recusados). */
  app.post("/api/v1/lab/integration-attacks", async (req) => {
    guard(req);
    const { tenantId } = z.object({ tenantId: z.string().uuid() }).strict().parse(req.body);
    const key = await tenantKey(db, cfg, tenantId);
    const now = await virtualNow(db);
    const ev = MockSGPProvider.buildPaidEvent({ invoiceId: `atk_${token(5)}`, customerId: "an_cust_00001", contractId: "ctr_x", dueDate: localDate(now), paidAt: now, amountCents: 12990 });
    const results: { attack: string; expected: string; got: number; pass: boolean }[] = [];
    const t = async (attack: string, expected: number[], fn: () => Promise<{ status: number }>) => { const r = await fn(); results.push({ attack, expected: expected.join("/"), got: r.status, pass: expected.includes(r.status) }); };
    await t("assinatura inválida", [401], () => sendSigned(app, key, ev, { signatureOverride: "0".repeat(64) }));
    await t("corpo adulterado após assinar (valor alterado)", [401], () => sendSigned(app, key, ev, { tamper: true }));
    await t("timestamp expirado (10 min)", [401], () => sendSigned(app, key, ev, { tsOffset: -600 }));
    await t("timestamp no futuro (10 min)", [401], () => sendSigned(app, key, ev, { tsOffset: 600 }));
    await t("tenantId no payload (mass assignment)", [422], () => sendSigned(app, key, { ...ev, eventId: ev.eventId + "_m", tenantId: "00000000-0000-0000-0000-000000000000" }));
    await t("chave inexistente", [401], () => sendSigned(app, { publicKey: "pk_sbx_" + "x".repeat(24), secret: "nope" }, ev));
    await t("valor negativo", [422], () => sendSigned(app, key, { ...ev, eventId: ev.eventId + "_n", amountInCents: -1 }));
    await t("SQL no identificador", [422], () => sendSigned(app, key, { ...ev, eventId: "x'; DROP TABLE tickets;--" }));
    const first = await sendSigned(app, key, { ...ev, eventId: ev.eventId + "_r" });
    await t("replay da mesma assinatura", [409], async () => {
      const res = await app.inject({ method: "POST", url: "/api/v1/integrations/partners/payment-events", headers: { "content-type": "application/json", "x-pc-key": key.publicKey, "x-pc-timestamp": first.ts, "x-pc-signature": first.signature }, payload: JSON.stringify({ ...ev, eventId: ev.eventId + "_r" }) });
      return { status: res.statusCode };
    });
    await t("mesmo eventId com conteúdo diferente", [409], () => sendSigned(app, key, { ...ev, eventId: ev.eventId + "_r", amountInCents: 1 }));
    return { results, allPassed: results.every((r) => r.pass) };
  });

  /** Isolamento: cria uma sessão temporária "vendo como" Partner Admin da empresa B e tenta ler dados da empresa A. */
  app.post("/api/v1/lab/isolation-test", async (req) => {
    const a = guard(req);
    const b = z.object({ attackerTenantId: z.string().uuid(), victimTenantId: z.string().uuid() }).strict().parse(req.body);
    if (b.attackerTenantId === b.victimTenantId) throw new AppError(400, "same", "Escolha empresas diferentes.");
    const tok = token(32); const ua = "premiaclub-lab-isolation";
    await db.query("INSERT INTO sessions (id, user_id, csrf_hash, mfa_verified, ua_hash, expires_at, sim_role, sim_tenant_id) VALUES (?,?,?,1,?, NOW(3) + INTERVAL 2 MINUTE, 'PARTNER_ADMIN', ?)", [sha256(tok), a.userId, sha256("x"), sha256(ua), b.attackerTenantId]);
    const [vc] = await db.query<any[]>("SELECT c.id FROM campaigns c WHERE c.tenant_id=? AND NOT EXISTS (SELECT 1 FROM campaign_partners cp WHERE cp.campaign_id=c.id AND cp.tenant_id=?) LIMIT 1", [b.victimTenantId, b.attackerTenantId]);
    const [vt] = await db.query<any[]>("SELECT id FROM tickets WHERE tenant_id=? LIMIT 1", [b.victimTenantId]);
    const [vk] = await db.query<any[]>("SELECT id FROM partner_api_keys WHERE tenant_id=? LIMIT 1", [b.victimTenantId]);
    const [vp] = await db.query<any[]>("SELECT participant_id FROM partner_customer_links WHERE tenant_id=? LIMIT 1", [b.victimTenantId]);
    // CSRF válido da sessão temporária: PATCH/POST precisam chegar à checagem de AUTORIZAÇÃO, não parar no CSRF (achado A8).
    const call = async (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) => {
      const r = await app.inject({ method, url, headers: { cookie: `pc_sid=${tok}`, "user-agent": ua, "x-csrf-token": csrfFor(cfg, sha256(tok)), "content-type": "application/json" }, payload: payload ? JSON.stringify(payload) : undefined });
      return { status: r.statusCode, body: r.body };
    };
    const results: { probe: string; status: number; code: string | null; leaked: boolean }[] = [];
    const probe = async (name: string, fn: () => Promise<{ status: number; body: string }>, leakCheck: (body: string, status: number) => boolean) => { const r = await fn(); let code: string | null = null; try { code = JSON.parse(r.body).error ?? null; } catch {} results.push({ probe: name, status: r.status, code, leaked: leakCheck(r.body, r.status) || code === "csrf" }); };
    const vcid = vc[0]?.id ?? "00000000-0000-4000-8000-000000000000";
    await probe("GET campanha da outra empresa (ID trocado)", () => call("GET", `/api/v1/campaigns/${vcid}`), (_b, s) => s === 200);
    await probe("PATCH campanha da outra empresa", () => call("PATCH", `/api/v1/campaigns/${vcid}`, { title: "invadido" }), (_b, s) => s === 200);
    await probe("Lista de campanhas não contém a da outra empresa", () => call("GET", "/api/v1/campaigns"), (body) => body.includes(vcid));
    await probe("Bilhetes filtrando pela campanha da outra empresa", () => call("GET", `/api/v1/tickets?campaignId=${vcid}`), (body) => { try { return JSON.parse(body).total > 0; } catch { return false; } });
    await probe("Participantes com tenantId da outra empresa", () => call("GET", `/api/v1/participants?tenantId=${b.victimTenantId}`), (_b, s) => s === 200);
    await probe("Lista de participantes não traz a outra empresa", () => call("GET", "/api/v1/participants"), (body) => !!vp[0] && body.includes(vp[0].participant_id));
    await probe("Relatório financeiro da outra empresa", () => call("GET", `/api/v1/reports/partner/${b.victimTenantId}`), (_b, s) => s === 200);
    await probe("Exportação CSV da campanha da outra empresa", () => call("GET", `/api/v1/exports/tickets.csv?campaignId=${vcid}`), (body, s) => s === 200 && body.split("\n").length > 3);
    await probe("Apuração da outra empresa", () => call("GET", `/api/v1/campaigns/${vcid}/draw`), (_b, s) => s === 200);
    await probe("Criar chave de API na outra empresa", () => call("POST", `/api/v1/tenants/${b.victimTenantId}/api-keys`, {}), (_b, s) => s === 200);
    if (vk[0]) await probe("Revogar chave da outra empresa", () => call("POST", `/api/v1/api-keys/${vk[0].id}/revoke`, {}), (_b, s) => s === 200);
    await probe("Busca global por bilhete da outra empresa", () => call("GET", `/api/v1/search?q=${vt[0] ? "0" : "xx"}`), (body) => !!vt[0] && body.includes(vt[0].id));
    await probe("Executar apuração (sem permissão)", () => call("POST", `/api/v1/campaigns/${vcid}/draw`, {}), (_b, s) => s === 200);
    await probe("Usar o Lab (sem permissão)", () => call("GET", "/api/v1/lab/status"), (_b, s) => s === 200);
    await probe("Auditoria global (sem permissão)", () => call("GET", "/api/v1/audit"), (_b, s) => s === 200);
    await probe("Criar empresa (permissão de plataforma)", () => call("POST", "/api/v1/tenants", { slug: "invasora", name: "Invasora" }), (_b, s) => s === 200);
    await db.query("UPDATE sessions SET revoked_at = NOW(3) WHERE id = ?", [sha256(tok)]);
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "lab.isolation_test", detail: { probes: results.length, leaks: results.filter((r) => r.leaked).length } });
    return { results, leaks: results.filter((r) => r.leaked).length, verdict: results.every((r) => !r.leaked) ? "APROVADO: nenhum vazamento" : "REPROVADO" };
  });

  app.post("/api/v1/lab/clock", async (req) => {
    const a = guard(req);
    const b = z.object({ advanceDays: z.number().int().min(-400).max(400).optional(), reset: z.boolean().optional() }).strict().parse(req.body);
    const cur = await settingNum(db, "lab.virtual_clock_offset_ms");
    const next = b.reset ? 0 : cur + (b.advanceDays ?? 0) * 86400_000;
    await db.query("UPDATE system_settings SET value=? WHERE setting_key='lab.virtual_clock_offset_ms'", [JSON.stringify(next)]);
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "lab.clock", detail: { offsetDays: next / 86400_000 } });
    return { offsetMs: next, virtualNow: new Date(Date.now() + next) };
  });

  /** Atalho do Lab: encerra uma campanha ativa pela máquina de estados (para testar a apuração). */
  app.post("/api/v1/lab/campaigns/:id/close", async (req) => {
    const a = guard(req);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return withTx(db, (tx) => transitionInTx(tx, cfg, id, "CLOSED", a.userId, "lab: encerrar para apuração"));
  });

  /** Clona uma campanha de demonstração para repetir apurações (nunca se reapura a mesma). */
  app.post("/api/v1/lab/campaigns/demo-draw", async (req) => {
    const a = guard(req);
    const { tenantId, tickets } = z.object({ tenantId: z.string().uuid(), tickets: z.number().int().min(5).max(5000).default(300) }).strict().parse(req.body);
    const now = await virtualNow(db);
    const id = await createCampaign(db, cfg, { tenantId, slug: `demo-apuracao-${token(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`, title: `Apuração de teste ${localDate(now)}`, summary: "Campanha descartável para repetir apurações no Lab.", kind: "SANDBOX_EXPERIMENT", theme: "aurora", image: "/prizes/ticket.svg", starts: new Date(now.getTime() - 86400_000), ends: new Date(now.getTime() + 86400_000), draw: new Date(now.getTime() + 2 * 86400_000), prizes: [["Prêmio de teste 1", "Fictício", 0], ["Prêmio de teste 2", "Fictício", 0]], ruleTenants: [tenantId], target: "ACTIVE", winners: 2 });
    const [ps] = await db.query<any[]>("SELECT participant_id FROM partner_customer_links WHERE tenant_id=? ORDER BY RAND() LIMIT ?", [tenantId, tickets]);
    for (const p of ps) await withTx(db, (tx) => import("./issuance.js").then(({ TicketIssuanceEngine }) => TicketIssuanceEngine.issue(tx, { campaignId: id, tenantId, participantId: p.participant_id, source: "manual_grant", sourceRef: `demo_${id}_${p.participant_id}`, ruleTag: "demo", count: 1, limits: { perParticipant: 5, perContract: 5 } })));
    await withTx(db, (tx) => transitionInTx(tx, cfg, id, "CLOSED", a.userId, "lab: pronta para apurar"));
    return { campaignId: id, tickets: ps.length };
  });

  app.post("/api/v1/lab/reset", async (req) => {
    const a = guard(req);
    const { confirm } = z.object({ confirm: z.literal("RESETAR SANDBOX") }).strict().parse(req.body);
    void confirm;
    const [[nonSbx]] = (await db.query<any[]>("SELECT COUNT(*) c FROM tenants WHERE is_sandbox <> 1")) as any;
    if (Number(nonSbx.c) > 0 || cfg.appEnv !== "sandbox" && cfg.appEnv !== "test") throw new AppError(409, "not_sandbox", "Ambiente não identificado como sandbox. Reset recusado.");
    if (labProgress.task) throw new AppError(409, "busy", "Há uma tarefa do Lab em andamento.");
    const conn = await db.getConnection();
    try {
      await conn.query("SET @pc_lab_reset = 1");
      await conn.query("SET FOREIGN_KEY_CHECKS = 0");
      for (const t of ["verification_records", "winners", "draw_results", "draws", "draw_snapshot_entries", "draw_snapshots", "sandbox_refunds", "sandbox_transactions", "sandbox_order_items", "sandbox_orders", "sandbox_invoices", "ticket_events", "ticket_allocations", "eligibility_events", "tickets", "payment_events", "replay_guard", "integration_jobs", "dead_letter_events", "integration_events", "webhook_deliveries", "webhook_endpoints", "notifications", "compliance_checks", "campaign_media", "campaign_state_events", "campaign_regulations", "campaign_rules", "campaign_prizes", "campaign_partners", "campaigns", "participant_consents", "participant_pii", "partner_customer_links", "participants", "partner_api_keys", "partner_integrations", "tenant_settings", "tenant_memberships", "tenants", "security_events", "audit_logs"])
        await conn.query(`DELETE FROM ${t}`);
      await conn.query("UPDATE audit_chain_head SET last_hash = REPEAT('0',64) WHERE id = 1");
      await conn.query("UPDATE system_settings SET value='0' WHERE setting_key='lab.virtual_clock_offset_ms'");
      await conn.query("UPDATE sessions SET sim_role=NULL, sim_tenant_id=NULL, sim_participant_id=NULL");
    } finally {
      await conn.query("SET FOREIGN_KEY_CHECKS = 1").catch(() => {});
      await conn.query("SET @pc_lab_reset = NULL").catch(() => {});
      conn.release();
    }
    await audit(db, cfg.auditChainKey, { actorId: a.userId, actorKind: "user", action: "lab.reset" });
    labProgress.log = []; labProgress.done = 0; labProgress.total = 0;
    return { ok: true };
  });

  /** Fila: o Lab também pode mandar eventos só para a fila (os workers processam). */
  app.post("/api/v1/lab/jobs/retry-dead", async (req) => {
    guard(req);
    const [r] = await db.query<any>("UPDATE integration_jobs SET status='queued', attempts=0, run_after=NOW(3) WHERE status='dead'");
    return { requeued: r.affectedRows };
  });
  void enqueue;
}
