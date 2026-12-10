import type { Pool, PoolConnection } from "mysql2/promise";
import { hmac } from "./crypto.js";
import { withTx } from "../db/pool.js";

export type AuditEntry = {
  tenantId?: string | null; actorId?: string | null; actorKind: "user" | "integration" | "system" | "worker";
  action: string; targetType?: string; targetId?: string; detail?: Record<string, unknown>; ipHash?: string | null;
};

/** Campos que nunca entram em log, mesmo que alguém passe por engano. */
const REDACT = /pass|secret|token|totp|signature|cpf|doc|email|phone|authorization/i;
function scrub(v: unknown, depth = 0): unknown {
  if (depth > 4 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => scrub(x, depth + 1));
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, REDACT.test(k) ? "[redacted]" : scrub(x, depth + 1)]));
}

/**
 * Insere na trilha encadeada. hash = HMAC(chave, prev_hash | conteúdo canônico).
 * Trava a linha-cabeça da cadeia (serializa auditorias; correto > rápido).
 * Deve rodar DENTRO da transação da ação auditada: se a ação falha, o log some junto.
 */
export async function audit(db: PoolConnection | Pool, key: string, e: AuditEntry): Promise<void> {
  // Recebeu o Pool (fora de transação)? Abre uma transação própria: com autocommit, o FOR UPDATE
  // soltaria a trava no fim do SELECT e duas auditorias simultâneas bifurcariam a cadeia.
  if ("getConnection" in db) return withTx(db as Pool, (tx) => audit(tx as PoolConnection, key, e));
  const tx = db;
  const [h] = await tx.query<any[]>("SELECT last_hash FROM audit_chain_head WHERE id = 1 FOR UPDATE");
  const prev: string = h[0].last_hash;
  const createdAt = new Date().toISOString();
  const detail = e.detail ? scrub(e.detail) : null;
  const canonical = JSON.stringify([prev, e.tenantId ?? null, e.actorId ?? null, e.actorKind, e.action, e.targetType ?? null, e.targetId ?? null, detail, createdAt]);
  const hash = hmac(key, canonical);
  await tx.query(
    "INSERT INTO audit_logs (tenant_id, actor_id, actor_kind, action, target_type, target_id, detail, ip_hash, prev_hash, hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [e.tenantId ?? null, e.actorId ?? null, e.actorKind, e.action, e.targetType ?? null, e.targetId ?? null, detail ? JSON.stringify(detail) : null, e.ipHash ?? null, prev, hash, new Date(createdAt)],
  );
  await tx.query("UPDATE audit_chain_head SET last_hash = ? WHERE id = 1", [hash]);
}

/** Recalcula a cadeia inteira. Retorna o primeiro id quebrado, ou null se íntegra. */
export async function verifyAuditChain(db: Pool, key: string): Promise<{ ok: boolean; checked: number; brokenAt: number | null }> {
  let prev = "0".repeat(64), checked = 0, lastId = 0;
  for (;;) {
    const [rows] = await db.query<any[]>("SELECT * FROM audit_logs WHERE id > ? ORDER BY id LIMIT 2000", [lastId]);
    if (!rows.length) break;
    for (const r of rows) {
      const detail = typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail;
      const canonical = JSON.stringify([prev, r.tenant_id, r.actor_id, r.actor_kind, r.action, r.target_type, r.target_id, detail, new Date(r.created_at).toISOString()]);
      if (r.prev_hash !== prev || hmac(key, canonical) !== r.hash) return { ok: false, checked, brokenAt: r.id };
      prev = r.hash; checked++; lastId = r.id;
    }
  }
  return { ok: true, checked, brokenAt: null };
}
