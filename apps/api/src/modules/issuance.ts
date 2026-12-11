import { randomInt } from "node:crypto";
import type { PoolConnection } from "mysql2/promise";
import { ISSUABLE_STATES, type CampaignState } from "@premiaclub/shared";
import { uuid, verificationCode } from "../lib/crypto.js";
import { AppError, isDup } from "../lib/errors.js";

export type IssueRequest = {
  campaignId: string;
  tenantId: string;            // parceiro que origina (vem da credencial/autorização, nunca do payload)
  participantId: string;
  source: "partner_payment" | "sandbox_order" | "manual_grant" | "partner_mission";
  sourceRef: string;           // id interno do evento/pedido
  ruleTag: string;
  count: number;
  externalContractId?: string | null;
  limits: { perParticipant: number; perContract: number };
};
export type IssueResult =
  | { status: "issued"; tickets: { id: string; luckyNumber: number; verificationCode: string }[] }
  | { status: "duplicate"; tickets: { id: string; luckyNumber: number; verificationCode: string }[] }
  | { status: "limit_reached"; granted: 0; reason: string }
  | { status: "campaign_closed"; reason: string };

/**
 * TicketIssuanceEngine — DEVE rodar dentro de uma transação (tx).
 *
 * Garantias:
 *  1. Idempotência: source_key = `${source}:${sourceRef}:${campaignId}:${ruleTag}:${seq}` é UNIQUE.
 *     O mesmo evento processado por N workers ao mesmo tempo gera os bilhetes UMA vez.
 *  2. Serialização por campanha: UPDATE condicional em campaigns trava a linha até o commit;
 *     max_tickets nunca é ultrapassado (há também CHECK no banco).
 *  3. Limites por participante/contrato com linhas de alocação travadas (FOR UPDATE).
 *  4. Número da sorte: CSPRNG (crypto.randomInt, sem viés) + UNIQUE(campaign_id, lucky_number).
 *  5. Estado: só emite em ACTIVE ou SANDBOX_TESTING.
 */
export class TicketIssuanceEngine {
  static sourceKey(r: IssueRequest, seq: number) {
    return `${r.source}:${r.sourceRef}:${r.campaignId}:${r.ruleTag}:${seq}`;
  }

  static async issue(tx: PoolConnection, r: IssueRequest): Promise<IssueResult> {
    if (!Number.isInteger(r.count) || r.count < 1 || r.count > 50) throw new AppError(400, "bad_count", "Quantidade inválida.");

    // (5) + permissão do parceiro de emitir nesta campanha
    const [c] = await tx.query<any[]>(
      `SELECT c.id, c.state, c.number_min, c.number_max, c.max_tickets, c.tickets_issued, cp.can_issue
         FROM campaigns c LEFT JOIN campaign_partners cp ON cp.campaign_id = c.id AND cp.tenant_id = ?
        WHERE c.id = ? FOR UPDATE`,
      [r.tenantId, r.campaignId],
    );
    const camp = c[0];
    if (!camp || !camp.can_issue) throw new AppError(404, "not_found", "Campanha não encontrada para este parceiro.");

    // (1) idempotência: já emitido?
    const keys = Array.from({ length: r.count }, (_, i) => TicketIssuanceEngine.sourceKey(r, i + 1));
    const [existing] = await tx.query<any[]>(
      `SELECT id, lucky_number, verification_code FROM tickets WHERE source_key IN (${keys.map(() => "?").join(",")})`, keys);
    if (existing.length) {
      return { status: "duplicate", tickets: existing.map((t) => ({ id: t.id, luckyNumber: t.lucky_number, verificationCode: t.verification_code })) };
    }

    if (!ISSUABLE_STATES.includes(camp.state as CampaignState)) return { status: "campaign_closed", reason: `campanha em ${camp.state}` };
    if (camp.tickets_issued + r.count > camp.max_tickets) return { status: "limit_reached", granted: 0, reason: "campanha sem números disponíveis" };

    // (3) limites
    const scopes: ["participant" | "contract", string, number][] = [["participant", r.participantId, r.limits.perParticipant]];
    if (r.externalContractId) scopes.push(["contract", `${r.tenantId}:${r.externalContractId}`, r.limits.perContract]);
    for (const [scope, ref, max] of scopes) {
      await tx.query("INSERT IGNORE INTO ticket_allocations (campaign_id, scope, scope_ref, issued) VALUES (?,?,?,0)", [r.campaignId, scope, ref]);
      const [a] = await tx.query<any[]>("SELECT issued FROM ticket_allocations WHERE campaign_id=? AND scope=? AND scope_ref=? FOR UPDATE", [r.campaignId, scope, ref]);
      if (a[0].issued + r.count > max) return { status: "limit_reached", granted: 0, reason: `limite por ${scope === "participant" ? "participante" : "contrato"} (${max})` };
    }

    // (2) reserva na campanha
    await tx.query("UPDATE campaigns SET tickets_issued = tickets_issued + ? WHERE id = ?", [r.count, r.campaignId]);
    for (const [scope, ref] of scopes)
      await tx.query("UPDATE ticket_allocations SET issued = issued + ? WHERE campaign_id=? AND scope=? AND scope_ref=?", [r.count, r.campaignId, scope, ref]);

    // (4) números
    const out: { id: string; luckyNumber: number; verificationCode: string }[] = [];
    for (let i = 0; i < r.count; i++) {
      const id = uuid();
      for (let attempt = 0; ; attempt++) {
        const n = randomInt(camp.number_min, camp.number_max + 1);
        const v = verificationCode();
        try {
          await tx.query(
            `INSERT INTO tickets (id, campaign_id, tenant_id, participant_id, lucky_number, source, source_ref, source_key, external_contract_id, verification_code)
             VALUES (?,?,?,?,?,?,?,?,?,?)`,
            [id, r.campaignId, r.tenantId, r.participantId, n, r.source, r.sourceRef, keys[i], r.externalContractId ?? null, v],
          );
          await tx.query("INSERT INTO ticket_events (ticket_id, kind, detail) VALUES (?, 'issued', ?)", [id, JSON.stringify({ source: r.source, ruleTag: r.ruleTag })]);
          out.push({ id, luckyNumber: n, verificationCode: v });
          break;
        } catch (e) {
          if (isDup(e, "uq_ticket_source")) throw e; // corrida de idempotência: o chamador trata (rollback + duplicate)
          if ((isDup(e, "uq_ticket_number") || isDup(e, "uq_ticket_verif")) && attempt < 40) continue;
          throw e;
        }
      }
    }
    return { status: "issued", tickets: out };
  }

  /** Cancela bilhetes de uma origem (estorno/cancelamento). Recusa se a campanha já congelou o snapshot. */
  static async cancelBySource(tx: PoolConnection, tenantId: string, sourceRefs: string[], reason: string) {
    if (!sourceRefs.length) return { cancelled: 0, blocked: 0 };
    const [t] = await tx.query<any[]>(
      `SELECT t.id, t.campaign_id, t.participant_id, t.external_contract_id, t.tenant_id, c.state
         FROM tickets t JOIN campaigns c ON c.id = t.campaign_id
        WHERE t.tenant_id = ? AND t.status = 'valid' AND t.source_ref IN (${sourceRefs.map(() => "?").join(",")}) FOR UPDATE`,
      [tenantId, ...sourceRefs],
    );
    let cancelled = 0, blocked = 0;
    for (const row of t) {
      if (["SNAPSHOT_LOCKED", "DRAWN", "ARCHIVED"].includes(row.state)) { blocked++; continue; }
      await tx.query("UPDATE tickets SET status='cancelled', cancelled_at=NOW(3) WHERE id=?", [row.id]);
      await tx.query("INSERT INTO ticket_events (ticket_id, kind, detail) VALUES (?, 'cancelled', ?)", [row.id, JSON.stringify({ reason })]);
      // Devolve a capacidade: sem isso, ciclos de compra+estorno esgotariam max_tickets (achado A2 da revisão).
      await tx.query("UPDATE campaigns SET tickets_issued = GREATEST(tickets_issued - 1, 0) WHERE id=?", [row.campaign_id]);
      await tx.query("UPDATE ticket_allocations SET issued = GREATEST(issued - 1, 0) WHERE campaign_id=? AND scope='participant' AND scope_ref=?", [row.campaign_id, row.participant_id]);
      if (row.external_contract_id)
        await tx.query("UPDATE ticket_allocations SET issued = GREATEST(issued - 1, 0) WHERE campaign_id=? AND scope='contract' AND scope_ref=?", [row.campaign_id, `${row.tenant_id}:${row.external_contract_id}`]);
      cancelled++;
    }
    return { cancelled, blocked };
  }
}
