import { z } from "zod";

/* ============================================================
 * PremiaClub — contratos compartilhados (frontend ↔ backend)
 * ============================================================ */

export const ROLES = [
  "SUPER_ADMIN",
  "PARTNER_ADMIN",
  "PARTNER_MARKETING",
  "PARTNER_FINANCIAL",
  "AUDITOR",
  "PARTICIPANT",
] as const;
export type Role = (typeof ROLES)[number];

/** Permissões finas. O backend nunca checa papel direto: checa permissão. */
export const PERMISSIONS = {
  "platform.manage": ["SUPER_ADMIN"],
  "tenant.read": ["SUPER_ADMIN", "PARTNER_ADMIN", "PARTNER_MARKETING", "PARTNER_FINANCIAL", "AUDITOR"],
  "tenant.manage": ["SUPER_ADMIN", "PARTNER_ADMIN"],
  "campaign.read": ["SUPER_ADMIN", "PARTNER_ADMIN", "PARTNER_MARKETING", "PARTNER_FINANCIAL", "AUDITOR"],
  "campaign.draft": ["SUPER_ADMIN", "PARTNER_ADMIN", "PARTNER_MARKETING"],
  "campaign.transition": ["SUPER_ADMIN", "PARTNER_ADMIN"],
  "participant.read": ["SUPER_ADMIN", "PARTNER_ADMIN", "AUDITOR"],
  "ticket.read": ["SUPER_ADMIN", "PARTNER_ADMIN", "PARTNER_FINANCIAL", "AUDITOR"],
  "finance.read": ["SUPER_ADMIN", "PARTNER_ADMIN", "PARTNER_FINANCIAL", "AUDITOR"],
  "draw.execute": ["SUPER_ADMIN"],
  "draw.read": ["SUPER_ADMIN", "PARTNER_ADMIN", "AUDITOR"],
  "audit.read": ["SUPER_ADMIN", "AUDITOR"],
  "integration.manage": ["SUPER_ADMIN", "PARTNER_ADMIN"],
  "lab.use": ["SUPER_ADMIN"],
  "export.run": ["SUPER_ADMIN", "PARTNER_ADMIN", "AUDITOR"],
  "winner.story": ["SUPER_ADMIN"],
  "referral.manage": ["SUPER_ADMIN"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function roleHas(role: Role, perm: Permission): boolean {
  return (PERMISSIONS[perm] as readonly Role[]).includes(role);
}

/* ---------------- Campanhas: máquina de estados ---------------- */

export const CAMPAIGN_STATES = [
  "DRAFT",
  "SANDBOX_TESTING",
  "SCHEDULED",
  "ACTIVE",
  "PAUSED",
  "CLOSED",
  "SNAPSHOT_LOCKED",
  "DRAWN",
  "ARCHIVED",
] as const;
export type CampaignState = (typeof CAMPAIGN_STATES)[number];

/** Transições permitidas. Qualquer outra é recusada pelo backend. */
export const CAMPAIGN_TRANSITIONS: Record<CampaignState, readonly CampaignState[]> = {
  DRAFT: ["SANDBOX_TESTING", "ARCHIVED"],
  SANDBOX_TESTING: ["DRAFT", "SCHEDULED", "ARCHIVED"],
  SCHEDULED: ["ACTIVE", "SANDBOX_TESTING", "ARCHIVED"],
  ACTIVE: ["PAUSED", "CLOSED"],
  PAUSED: ["ACTIVE", "CLOSED"],
  CLOSED: ["SNAPSHOT_LOCKED"],
  SNAPSHOT_LOCKED: ["DRAWN"],
  DRAWN: ["ARCHIVED"],
  ARCHIVED: [],
};

export function canTransition(from: CampaignState, to: CampaignState): boolean {
  return CAMPAIGN_TRANSITIONS[from].includes(to);
}

/** Estados em que a campanha aceita novos bilhetes. */
export const ISSUABLE_STATES: readonly CampaignState[] = ["ACTIVE", "SANDBOX_TESTING"];

export const CAMPAIGN_KINDS = [
  "FREE_PROMO",
  "LOYALTY",
  "PARTNER_EXCLUSIVE",
  "COLLECTIVE",
  "INSTITUTIONAL",
  "SEASONAL",
  "SANDBOX_EXPERIMENT",
] as const;

/* ---------------- Regras de elegibilidade ---------------- */

export const EligibilityRuleSchema = z
  .object({
    /** "on_or_before_due" (padrão) | "early_only" | "exactly_on_due" */
    paymentWindow: z.enum(["on_or_before_due", "early_only", "exactly_on_due"]).default("on_or_before_due"),
    /** Dias mínimos de antecedência quando early_only. */
    earlyDays: z.number().int().min(1).max(60).default(1),
    ticketsPerInvoice: z.number().int().min(1).max(10).default(1),
    /** Bônus: +N bilhetes quando atingir X meses seguidos pagando em dia. */
    streakBonus: z
      .object({ months: z.number().int().min(2).max(24), extraTickets: z.number().int().min(1).max(10) })
      .nullable()
      .default(null),
    maxTicketsPerCustomer: z.number().int().min(1).max(1000).default(12),
    maxTicketsPerContract: z.number().int().min(1).max(1000).default(12),
    requireFullPayment: z.boolean().default(true),
    /** Se true, usa a data de compensação em vez da data efetiva do pagamento. */
    useClearingDate: z.boolean().default(false),
    eligibleContractPrefixes: z.array(z.string().max(32)).max(50).default([]),
  })
  .strict();
export type EligibilityRule = z.infer<typeof EligibilityRuleSchema>;

/* ---------------- Eventos de pagamento de parceiros ---------------- */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "AAAA-MM-DD");
const extId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_.:-]+$/);

export const PaymentEventSchema = z
  .object({
    eventId: extId,
    externalCustomerId: extId,
    externalContractId: extId,
    externalInvoiceId: extId,
    eventType: z.enum(["invoice.paid", "invoice.refunded", "invoice.cancelled", "invoice.renegotiated"]),
    dueDate: isoDate,
    paidAt: z.string().datetime({ offset: true }).nullable().optional(),
    clearedAt: z.string().datetime({ offset: true }).nullable().optional(),
    amountInCents: z.number().int().min(0).max(100_000_00),
    amountPaidInCents: z.number().int().min(0).max(100_000_00).optional(),
    status: z.enum(["paid", "partial", "refunded", "cancelled", "renegotiated"]),
  })
  .strict(); // .strict(): bloqueia mass assignment (ex.: tenantId no corpo é REJEITADO)
export type PaymentEvent = z.infer<typeof PaymentEventSchema>;

/* ---------------- Sandbox flags (fail-closed) ---------------- */

/**
 * Flags que NUNCA podem ser true nesta versão. Se alguém ligar qualquer uma no .env,
 * o processo se recusa a iniciar (ver apps/api/src/config.ts). Isso NÃO é a única proteção:
 * os providers reais nem existem no código.
 */
export const FORBIDDEN_TRUE_FLAGS = [
  "PUBLIC_ACCESS_ENABLED",
  "CUSTOMER_REGISTRATION_ENABLED",
  "PARTNER_REGISTRATION_ENABLED",
  "REAL_PAYMENTS_ENABLED",
  "REAL_TICKETS_ENABLED",
  "REAL_DRAWS_ENABLED",
  "SGP_REAL_SYNC_ENABLED",
  "SGP_WRITE_ENABLED",
  "EMAIL_ENABLED",
  "WHATSAPP_ENABLED",
  "PUSH_NOTIFICATIONS_ENABLED",
  "PUBLIC_DEPLOYMENT_ENABLED",
] as const;

export const SANDBOX_BANNER = "SANDBOX — SEM VALIDADE COMERCIAL";

/* ---------------- Utilitários de apresentação ---------------- */

export const TZ = "America/Sao_Paulo";

export function formatLucky(n: number): string {
  const s = String(n).padStart(6, "0");
  return `${s.slice(0, 3)}.${s.slice(3)}`;
}

export function brl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
