import { randomBytes } from "node:crypto";
import type { Pool } from "mysql2/promise";
import type { AppConfig } from "../config.js";
import { audit } from "../lib/audit.js";
import { sha256, uuid } from "../lib/crypto.js";
import { AppError, isDup } from "../lib/errors.js";
import { withTx } from "../db/pool.js";
import { transitionInTx } from "./campaigns.js";

export const ALGORITHM_VERSION = "CSPRNG_SNAPSHOT_V1";
export const FEDERAL_ALGORITHM = "FEDERAL_LOTTERY_V1";

/** Resultado da Loteria Federal informado pela empresa: concurso, data e os números do 1º ao 5º prêmio (5 dígitos). */
export interface FederalInput { contest: number; date: string; numbers: number[]; por?: string | null }

/** Inteiro uniforme em [0, n) por rejeição sobre 48 bits do CSPRNG. Devolve também os bytes usados (registro). */
export function uniformIndex(n: number): { index: number; bytesHex: string } {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 40) throw new Error("n inválido");
  const RANGE = 2 ** 48;
  const limit = RANGE - (RANGE % n);
  for (;;) {
    const b = randomBytes(6);
    const v = b.readUIntBE(0, 6);
    if (v < limit) return { index: v % n, bytesHex: b.toString("hex").padEnd(16, "0") };
  }
}

/** Representação canônica do snapshot (estável, ordenada). O hash cobre exatamente isto. */
export function canonicalSnapshot(campaignId: string, entries: { ordinal: number; ticket_id: string; lucky_number: number }[]) {
  const header = `PREMIACLUB-SNAPSHOT|${ALGORITHM_VERSION}|campaign=${campaignId}|count=${entries.length}\n`;
  return header + entries.map((e) => `${e.ordinal}|${e.ticket_id}|${String(e.lucky_number).padStart(6, "0")}`).join("\n");
}

/**
 * DrawEngine — independente da interface.
 * 1) lockSnapshot: campanha CLOSED → congela bilhetes válidos (ordem por número), grava entradas + SHA-256.
 * 2) execute: SNAPSHOT_LOCKED → reverifica o hash, sorteia sem reposição com CSPRNG, grava resultado e
 *    relatório de verificação, campanha → DRAWN. UNIQUE(campaign_id) em draws impede segunda apuração.
 * Não existe parâmetro para escolher, excluir ou reordenar contemplados.
 */
export const DrawEngine = {
  async lockSnapshot(db: Pool, cfg: AppConfig, campaignId: string, actorId: string, actorKind: "user" | "integration" = "user") {
    return withTx(db, async (tx) => {
      const [c] = await tx.query<any[]>("SELECT id, tenant_id, state FROM campaigns WHERE id=? FOR UPDATE", [campaignId]);
      if (!c[0]) throw new AppError(404, "not_found", "Campanha não encontrada.");
      if (c[0].state !== "CLOSED") throw new AppError(409, "bad_state", "O snapshot só pode ser criado com a campanha encerrada (CLOSED).");
      const [t] = await tx.query<any[]>("SELECT id, lucky_number FROM tickets WHERE campaign_id=? AND status='valid' ORDER BY lucky_number, id", [campaignId]);
      if (!t.length) throw new AppError(409, "empty", "Não há bilhetes válidos para congelar.");
      const entries = t.map((x, i) => ({ ordinal: i, ticket_id: x.id as string, lucky_number: x.lucky_number as number }));
      const hash = sha256(canonicalSnapshot(campaignId, entries));
      const snapId = uuid();
      await tx.query("INSERT INTO draw_snapshots (id, campaign_id, entries_count, canonical_sha256, algorithm_version, created_by) VALUES (?,?,?,?,?,?)",
        [snapId, campaignId, entries.length, hash, ALGORITHM_VERSION, actorId]);
      for (let i = 0; i < entries.length; i += 1000) {
        const chunk = entries.slice(i, i + 1000);
        await tx.query(`INSERT INTO draw_snapshot_entries (snapshot_id, ordinal, ticket_id, lucky_number) VALUES ${chunk.map(() => "(?,?,?,?)").join(",")}`,
          chunk.flatMap((e) => [snapId, e.ordinal, e.ticket_id, e.lucky_number]));
      }
      await transitionInTx(tx, cfg, campaignId, "SNAPSHOT_LOCKED", actorId, "snapshot criado", { skipCompliance: true, actorKind });
      await audit(tx, cfg.auditChainKey, { tenantId: c[0].tenant_id, actorId, actorKind, action: "draw.snapshot_locked", targetType: "campaign", targetId: campaignId, detail: { entries: entries.length, sha256: hash } });
      return { snapshotId: snapId, entries: entries.length, sha256: hash };
    });
  },

  async execute(db: Pool, cfg: AppConfig, campaignId: string, actorId: string, actorKind: "user" | "integration" = "user", federal?: FederalInput) {
    try {
      return await withTx(db, async (tx) => {
        const [c] = await tx.query<any[]>("SELECT id, tenant_id, state, winners_count, title FROM campaigns WHERE id=? FOR UPDATE", [campaignId]);
        if (!c[0]) throw new AppError(404, "not_found", "Campanha não encontrada.");
        if (c[0].state !== "SNAPSHOT_LOCKED") throw new AppError(409, "bad_state", "A apuração exige snapshot congelado.");
        const [s] = await tx.query<any[]>("SELECT * FROM draw_snapshots WHERE campaign_id=?", [campaignId]);
        const snap = s[0];
        const [entries] = await tx.query<any[]>("SELECT ordinal, ticket_id, lucky_number FROM draw_snapshot_entries WHERE snapshot_id=? ORDER BY ordinal", [snap.id]);
        const recomputed = sha256(canonicalSnapshot(campaignId, entries));
        if (recomputed !== snap.canonical_sha256 || entries.length !== snap.entries_count) {
          await tx.query("INSERT INTO security_events (kind, severity, tenant_id, detail) VALUES ('snapshot_tampered','critical',?,?)", [c[0].tenant_id, JSON.stringify({ campaignId })]);
          throw new AppError(409, "snapshot_integrity", "Snapshot não confere com o hash registrado. Apuração bloqueada.");
        }
        const [prizes] = await tx.query<any[]>("SELECT id, position, name FROM campaign_prizes WHERE campaign_id=? ORDER BY position", [campaignId]);
        const k = Math.min(c[0].winners_count, entries.length);
        if (federal && (federal.numbers.length < k)) throw new AppError(400, "federal_insufficient", `A Loteria Federal tem 5 prêmios; esta campanha tem ${k} ganhadores.`);
        const method = federal ? FEDERAL_ALGORITHM : ALGORITHM_VERSION;
        const pool = entries.map((e: any) => e); // cópia
        const drawId = uuid();
        const executedAt = new Date();
        await tx.query("INSERT INTO draws (id, campaign_id, snapshot_id, method, executed_by, executed_at) VALUES (?,?,?,?,?,?)", [drawId, campaignId, snap.id, method, actorId, executedAt]);
        if (federal) await tx.query("INSERT INTO draw_federal (draw_id, contest, contest_date, prize_numbers, informed_by) VALUES (?,?,?,?,?)", [drawId, federal.contest, federal.date, federal.numbers.join(","), federal.por ?? null]);
        const results: any[] = [];
        for (let pos = 1; pos <= k; pos++) {
          // Federal: o N-ésimo prêmio da Loteria Federal (5 dígitos) decide o N-ésimo ganhador: índice = número % tamanho da lista restante.
          // O número entra nos mesmos 12 dígitos hex que o verificador público já usa (valor % n), então a prova se refaz igual.
          const { index, bytesHex } = federal
            ? { index: federal.numbers[pos - 1]! % pool.length, bytesHex: federal.numbers[pos - 1]!.toString(16).padStart(12, "0").padEnd(16, "0") }
            : uniformIndex(pool.length);
          const e = pool.splice(index, 1)[0];
          const resId = uuid();
          await tx.query("INSERT INTO draw_results (id, draw_id, position, snapshot_ordinal, ticket_id, lucky_number, random_bytes_hex) VALUES (?,?,?,?,?,?,?)",
            [resId, drawId, pos, e.ordinal, e.ticket_id, e.lucky_number, bytesHex]);
          const [p] = await tx.query<any[]>("SELECT p.id, p.public_alias, p.city FROM tickets t JOIN participants p ON p.id=t.participant_id WHERE t.id=?", [e.ticket_id]);
          const prize = prizes.find((x) => x.position === pos) ?? null;
          await tx.query("INSERT INTO winners (id, draw_result_id, campaign_id, participant_id, prize_id, public_alias) VALUES (?,?,?,?,?,?)",
            [uuid(), resId, campaignId, p[0].id, prize?.id ?? null, p[0].public_alias]);
          results.push({ position: pos, luckyNumber: e.lucky_number, snapshotOrdinal: e.ordinal, randomBytesHex: bytesHex, poolSizeAtPick: pool.length + 1, winnerAlias: p[0].public_alias, city: p[0].city, prize: prize?.name ?? null });
        }
        const report = {
          kind: "PremiaClub sandbox draw verification", sandbox: true, commercialValidity: false,
          campaign: { id: campaignId, title: c[0].title }, algorithm: method,
          ...(federal ? { federal: { contest: federal.contest, date: federal.date, numbers: federal.numbers.slice(0, k) } } : {}),
          algorithmDescription: federal
            ? "Sorteio sem reposição pela Loteria Federal. Para a posição N, usa-se o número do N-ésimo prêmio do concurso informado (5 dígitos); o ganhador é o número da sorte na posição (número % tamanho da lista restante) da lista travada, ordenada por número da sorte. O escolhido sai da lista antes da posição seguinte."
            : "Sorteio sem reposição. Para cada posição: 48 bits do CSPRNG do sistema (crypto.randomBytes), amostragem por rejeição para índice uniforme em [0, n). Entradas ordenadas por número da sorte.",
          snapshot: { id: snap.id, entries: snap.entries_count, sha256: snap.canonical_sha256, createdAt: snap.created_at },
          executedAt: executedAt.toISOString(), results,
          limitations: "Um hash prova que o conjunto congelado não mudou depois de registrado; não prova, sozinho, imparcialidade. Apurações reais exigem modalidade autorizada (ex.: Loteria Federal) e auditoria independente.",
        };
        const reportJson = JSON.stringify(report);
        await tx.query("INSERT INTO verification_records (id, draw_id, report, report_sha256) VALUES (?,?,?,?)", [uuid(), drawId, reportJson, sha256(reportJson)]);
        await transitionInTx(tx, cfg, campaignId, "DRAWN", actorId, "apuração executada", { skipCompliance: true, actorKind });
        await audit(tx, cfg.auditChainKey, { tenantId: c[0].tenant_id, actorId, actorKind, action: "draw.executed", targetType: "campaign", targetId: campaignId, detail: { drawId, winners: k, reportSha256: sha256(reportJson) } });
        return { drawId, report, reportSha256: sha256(reportJson) };
      });
    } catch (e) {
      if (isDup(e, "uq_draw_campaign")) throw new AppError(409, "already_drawn", "Esta campanha já foi apurada.");
      throw e;
    }
  },
};
