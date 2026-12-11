import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { sha256, uuid } from "../lib/crypto.js";
import { createPartnerKey } from "../modules/admin.js";

/**
 * Prepara o teste local com clientes reais da Acessanet (autorizado pelo dono em 11/12/2026):
 * - empresa "AcessaNet" (separada da "Acessanet (demonstração)" e dos 8.000 clientes sintéticos);
 * - campanha "Clube de Vantagens AcessaNet": faturas pagas em dia de nov/dez de 2026 viram número da sorte;
 * - chave de parceiro com os escopos de pagamento, cadastro de cliente e consulta de bilhetes,
 *   gravada em .data/acessanet-partner.json (chmod 600). Nunca vai para a tela nem para o git.
 * Pode rodar de novo: o que já existe fica como está.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const keyFile = join(root, ".data", "acessanet-partner.json");
const cfg = loadConfig();
const db = createPool(cfg.db, 2);

const SLUG = "acessanet";
const CAMPAIGN_SLUG = "clube-de-vantagens-acessanet";
// Começa em 01/10: quem paga a fatura de novembro adiantado (em outubro) também ganha o número.
const STARTS = "2026-10-01T00:00:00-03:00";

let [t] = await db.query<any[]>("SELECT id FROM tenants WHERE slug = ?", [SLUG]);
let tenantId: string = t[0]?.id;
if (!tenantId) {
  tenantId = uuid();
  await db.query("INSERT INTO tenants (id, slug, trade_name, brand_color, logo_text, status) VALUES (?,?,?,?,?, 'active')", [tenantId, SLUG, "AcessaNet", "#2F6BFF", "AN"]);
  console.log("Empresa AcessaNet criada.");
} else console.log("Empresa AcessaNet já existe.");

const [c] = await db.query<any[]>("SELECT id FROM campaigns WHERE slug = ?", [CAMPAIGN_SLUG]);
if (!c[0]) {
  const id = uuid();
  await db.query(
    `INSERT INTO campaigns (id, tenant_id, slug, title, summary, description, kind, state, visual_theme, hero_image, starts_at, ends_at, draw_at, max_tickets, winners_count)
     VALUES (?,?,?,?,?,?, 'LOYALTY', 'ACTIVE', 'midnight', '/prizes/tv.svg', ?, ?, ?, 200000, 3)`,
    [id, tenantId, CAMPAIGN_SLUG, "Clube de Vantagens AcessaNet",
      "Cada fatura de novembro e dezembro paga até o vencimento vale um número da sorte.",
      "Campanha de teste com dados reais de pagamento da AcessaNet. Sem validade comercial.",
      new Date(STARTS), new Date("2026-12-31T23:59:59-03:00"), new Date("2027-01-15T20:00:00-03:00")],
  );
  await db.query("INSERT INTO campaign_partners (campaign_id, tenant_id, role, can_issue, can_view_participants) VALUES (?,?, 'owner', 1, 1)", [id, tenantId]);
  const prizes = [["Smart TV 50 polegadas", "/prizes/tv.svg", 279900], ["Videogame de última geração", "/prizes/console.svg", 449900], ["3 meses de internet grátis", "/prizes/ticket.svg", 38970]] as const;
  for (const [i, [name, image, cents]] of prizes.entries())
    await db.query("INSERT INTO campaign_prizes (id, campaign_id, tenant_id, position, name, image, reference_value_cents) VALUES (?,?,?,?,?,?,?)", [uuid(), id, tenantId, i + 1, name, image, cents]);
  const rule = { paymentWindow: "on_or_before_due", earlyDays: 1, ticketsPerInvoice: 1, streakBonus: null, maxTicketsPerCustomer: 12, maxTicketsPerContract: 12, requireFullPayment: true, useClearingDate: false, eligibleContractPrefixes: [] };
  await db.query("INSERT INTO campaign_rules (id, campaign_id, tenant_id, rule_tag, source, config) VALUES (?,?,?,?, 'partner_payment', ?)", [uuid(), id, tenantId, "em_dia", JSON.stringify(rule)]);
  const body = [
    "Regulamento de TESTE — Clube de Vantagens AcessaNet (sem validade comercial)",
    "1. Participam clientes AcessaNet com fatura de vencimento entre 01/11/2026 e 31/12/2026.",
    "2. Cada fatura paga integralmente até a data de vencimento (horário de Brasília) gera 1 número da sorte.",
    "3. Pagamento estornado ou cancelado cancela o número correspondente, se a apuração ainda não tiver começado.",
    "4. A apuração usa a lista de números congelada antes do sorteio e um gerador criptográfico. Ninguém escolhe o ganhador.",
    "5. Esta campanha é um teste interno: não há prêmio real nem autorização emitida.",
  ].join("\n");
  await db.query("INSERT INTO campaign_regulations (id, campaign_id, version, body, sha256) VALUES (?,?,1,?,?)", [uuid(), id, body, sha256(body)]);
  console.log("Campanha Clube de Vantagens AcessaNet criada.");
} else {
  await db.query("UPDATE campaigns SET starts_at = ? WHERE id = ? AND state = 'ACTIVE'", [new Date(STARTS), c[0].id]);
  console.log("Campanha já existe (início conferido: 01/10/2026).");
}

const SCOPES = ["payment_events:write", "customers:write", "tickets:read", "missions:write", "campaigns:manage"];
if (!existsSync(keyFile)) {
  const k = await createPartnerKey(db, cfg, tenantId, null, undefined, SCOPES);
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, JSON.stringify({ publicKey: k.publicKey, secret: k.secret, tenant: SLUG }, null, 2) + "\n", { mode: 0o600 });
  console.log(`Chave do parceiro gravada em ${keyFile} (só o dono lê).`);
} else {
  // Chave já existente: garante os escopos novos (missões, painel do parceiro) sem trocar o segredo.
  await db.query("UPDATE partner_api_keys SET scopes = ? WHERE tenant_id = ? AND revoked_at IS NULL", [JSON.stringify(SCOPES), tenantId]);
  console.log("Chave do parceiro já existe em .data/acessanet-partner.json (escopos conferidos).");
}

await db.end();
