import type { EligibilityRule } from "@premiaclub/shared";
import { localDate, addDays } from "../lib/time.js";

export type InvoiceFacts = {
  eventType: string;
  status: string;
  dueDate: string;             // AAAA-MM-DD (data do vencimento, sem fuso)
  paidAt: Date | null;
  clearedAt: Date | null;
  amountCents: number;
  amountPaidCents: number | null;
  externalContractId: string;
};

export type Decision =
  | { eligible: true; tickets: number; reason: string; paidLocalDate: string; streak: number }
  | { eligible: false; reason: string; paidLocalDate: string | null };

/**
 * Regra padrão: uma fatura elegível, integralmente paga até o vencimento, gera N números.
 * Datas são comparadas no fuso America/Sao_Paulo. Função PURA (sem banco) — fácil de testar.
 * `priorOnTimeMonths`: meses imediatamente anteriores, em sequência, com pagamento em dia (para bônus).
 */
export function evaluateInvoice(f: InvoiceFacts, rule: EligibilityRule, priorOnTimeMonths: number): Decision {
  if (f.eventType !== "invoice.paid") return { eligible: false, reason: `evento ${f.eventType} não gera bilhete`, paidLocalDate: null };
  if (f.status === "renegotiated") return { eligible: false, reason: "fatura renegociada", paidLocalDate: null };
  if (f.status !== "paid" && f.status !== "partial") return { eligible: false, reason: `status ${f.status}`, paidLocalDate: null };

  const paid = f.amountPaidCents ?? (f.status === "paid" ? f.amountCents : 0);
  if (rule.requireFullPayment && (f.status === "partial" || paid < f.amountCents))
    return { eligible: false, reason: "pagamento parcial", paidLocalDate: null };

  if (rule.eligibleContractPrefixes.length && !rule.eligibleContractPrefixes.some((p) => f.externalContractId.startsWith(p)))
    return { eligible: false, reason: "contrato fora da campanha", paidLocalDate: null };

  const when = rule.useClearingDate ? f.clearedAt : f.paidAt;
  if (!when) return { eligible: false, reason: rule.useClearingDate ? "sem data de compensação" : "sem data de pagamento", paidLocalDate: null };
  const day = localDate(when);

  let onTime = false;
  if (rule.paymentWindow === "on_or_before_due") onTime = day <= f.dueDate;
  else if (rule.paymentWindow === "exactly_on_due") onTime = day === f.dueDate;
  else onTime = day <= addDays(f.dueDate, -rule.earlyDays);
  if (!onTime) return { eligible: false, reason: `pago em ${day}, vencimento ${f.dueDate}`, paidLocalDate: day };

  const streak = priorOnTimeMonths + 1;
  let tickets = rule.ticketsPerInvoice;
  if (rule.streakBonus && streak > 0 && streak % rule.streakBonus.months === 0) tickets += rule.streakBonus.extraTickets;
  return { eligible: true, tickets, reason: streak > 1 ? `em dia (${streak} meses seguidos)` : "em dia", paidLocalDate: day, streak };
}

/** Conta meses consecutivos (para trás) pagos em dia, a partir do mês anterior ao `dueDate`. */
export function countStreak(dueDate: string, history: { dueDate: string; onTime: boolean }[]): number {
  const byMonth = new Map(history.map((h) => [h.dueDate.slice(0, 7), h.onTime]));
  let n = 0;
  const d = new Date(dueDate.slice(0, 7) + "-15T12:00:00Z");
  for (;;) {
    d.setUTCMonth(d.getUTCMonth() - 1);
    if (byMonth.get(d.toISOString().slice(0, 7)) !== true) break;
    n++;
    if (n > 36) break;
  }
  return n;
}
