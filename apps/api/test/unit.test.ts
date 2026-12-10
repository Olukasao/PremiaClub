import { describe, expect, it } from "vitest";
import { evaluateInvoice, countStreak } from "../src/modules/eligibility.js";
import { canonicalSnapshot, uniformIndex } from "../src/modules/draw.js";
import { assertSandbox } from "../src/config.js";
import { totpAt, verifyTotp, base32Encode, encrypt, decrypt } from "../src/lib/crypto.js";
import { assertMockUrl } from "../src/modules/integrations/providers.js";
import { EligibilityRuleSchema, PaymentEventSchema, canTransition } from "@premiaclub/shared";

const rule = EligibilityRuleSchema.parse({});
const base = { eventType: "invoice.paid", status: "paid", dueDate: "2027-01-10", amountCents: 10000, amountPaidCents: 10000, clearedAt: null, externalContractId: "c1" };

describe("elegibilidade", () => {
  it("pago antes do vencimento gera 1 número", () => {
    const d = evaluateInvoice({ ...base, paidAt: new Date("2027-01-08T15:00:00Z") }, rule, 0);
    expect(d.eligible && d.tickets).toBe(1);
  });
  it("fuso America/Sao_Paulo: 23:30 do vencimento (02:30 UTC do dia seguinte) ainda é em dia", () => {
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-11T02:30:00Z") }, rule, 0).eligible).toBe(true);
  });
  it("00:30 do dia seguinte (horário de Brasília) é atraso", () => {
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-11T03:30:00Z") }, rule, 0).eligible).toBe(false);
  });
  it("pagamento parcial não gera", () => {
    expect(evaluateInvoice({ ...base, status: "partial", amountPaidCents: 5000, paidAt: new Date("2027-01-05T12:00:00Z") }, rule, 0).eligible).toBe(false);
  });
  it("renegociada não gera", () => {
    expect(evaluateInvoice({ ...base, status: "renegotiated", paidAt: new Date("2027-01-05T12:00:00Z") }, rule, 0).eligible).toBe(false);
  });
  it("estorno não gera", () => {
    expect(evaluateInvoice({ ...base, eventType: "invoice.refunded", status: "refunded", paidAt: null }, rule, 0).eligible).toBe(false);
  });
  it("modo 'exatamente no vencimento'", () => {
    const r = EligibilityRuleSchema.parse({ paymentWindow: "exactly_on_due" });
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-10T15:00:00Z") }, r, 0).eligible).toBe(true);
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-09T15:00:00Z") }, r, 0).eligible).toBe(false);
  });
  it("modo antecipado com N dias", () => {
    const r = EligibilityRuleSchema.parse({ paymentWindow: "early_only", earlyDays: 3 });
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-07T15:00:00Z") }, r, 0).eligible).toBe(true);
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-08T15:00:00Z") }, r, 0).eligible).toBe(false);
  });
  it("data de compensação: pago em dia mas compensado depois não gera quando a regra usa compensação", () => {
    const r = EligibilityRuleSchema.parse({ useClearingDate: true });
    expect(evaluateInvoice({ ...base, paidAt: new Date("2027-01-09T15:00:00Z"), clearedAt: new Date("2027-01-13T15:00:00Z") }, r, 0).eligible).toBe(false);
  });
  it("bônus de sequência no 3º mês", () => {
    const r = EligibilityRuleSchema.parse({ streakBonus: { months: 3, extraTickets: 2 } });
    const d = evaluateInvoice({ ...base, paidAt: new Date("2027-01-09T15:00:00Z") }, r, 2);
    expect(d.eligible && d.tickets).toBe(3);
  });
  it("conta meses seguidos e para no buraco", () => {
    expect(countStreak("2027-04-10", [{ dueDate: "2027-03-10", onTime: true }, { dueDate: "2027-02-10", onTime: true }, { dueDate: "2027-01-10", onTime: false }])).toBe(2);
  });
  it("regra rejeita campo desconhecido", () => { expect(() => EligibilityRuleSchema.parse({ foo: 1 })).toThrow(); });
});

describe("contratos e estado", () => {
  it("evento com tenantId no corpo é recusado (strict)", () => {
    expect(PaymentEventSchema.safeParse({ eventId: "e", externalCustomerId: "c", externalContractId: "k", externalInvoiceId: "i", eventType: "invoice.paid", dueDate: "2027-01-10", amountInCents: 1, status: "paid", tenantId: "x" }).success).toBe(false);
  });
  it("máquina de estados não pula etapas", () => {
    expect(canTransition("DRAFT", "ACTIVE")).toBe(false);
    expect(canTransition("CLOSED", "ACTIVE")).toBe(false);
    expect(canTransition("DRAWN", "SNAPSHOT_LOCKED")).toBe(false);
    expect(canTransition("CLOSED", "SNAPSHOT_LOCKED")).toBe(true);
  });
});

describe("fail-closed", () => {
  it.each(["REAL_PAYMENTS_ENABLED", "PUBLIC_DEPLOYMENT_ENABLED", "EMAIL_ENABLED", "SGP_WRITE_ENABLED", "WHATSAPP_ENABLED", "PUBLIC_ACCESS_ENABLED"])("%s=true impede o processo de iniciar", (f) => {
    expect(() => assertSandbox({ APP_ENV: "sandbox", [f]: "true" })).toThrow();
  });
  it("APP_ENV=production é recusado", () => { expect(() => assertSandbox({ APP_ENV: "production" })).toThrow(); });
  it("URL real de webhook é recusada", () => {
    expect(() => assertMockUrl("https://exemplo.com/hook")).toThrow();
    expect(() => assertMockUrl("http://169.254.169.254/")).toThrow();
    expect(() => assertMockUrl("mock://parceiro/hook")).not.toThrow();
  });
});

describe("cripto", () => {
  it("TOTP segue o vetor da RFC 6238 (SHA-1, T=59s → 94287082 → 287082)", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(secret, 1)).toBe("287082");
  });
  it("TOTP não aceita reuso do mesmo passo", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const now = Date.now(); const step = Math.floor(now / 30000);
    expect(verifyTotp(secret, totpAt(secret, step), step, now)).toBeNull();
  });
  it("AES-GCM detecta adulteração", () => {
    const k = "a".repeat(64); const b = encrypt(k, "segredo");
    expect(decrypt(k, b)).toBe("segredo");
    const parts = b.split("."); parts[3] = Buffer.from("xxxx").toString("base64url");
    expect(() => decrypt(k, parts.join("."))).toThrow();
  });
});

describe("apuração (unidade)", () => {
  it("índice uniforme: qui-quadrado razoável em 60k sorteios de 6", () => {
    const counts = Array(6).fill(0); const N = 60000;
    for (let i = 0; i < N; i++) counts[uniformIndex(6).index]++;
    const exp = N / 6; const chi = counts.reduce((s, c) => s + (c - exp) ** 2 / exp, 0);
    expect(chi).toBeLessThan(25); // gl=5, p≈0.0001
  });
  it("representação canônica é estável", () => {
    const e = [{ ordinal: 0, ticket_id: "a", lucky_number: 5 }];
    expect(canonicalSnapshot("c", e)).toBe(canonicalSnapshot("c", [...e]));
    expect(canonicalSnapshot("c", e)).toContain("0|a|000005");
  });
});
