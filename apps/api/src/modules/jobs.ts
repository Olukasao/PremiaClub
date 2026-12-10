import type { Pool, PoolConnection } from "mysql2/promise";
import { uuid } from "../lib/crypto.js";

/** Fila no próprio banco (sem Redis). Dedupe por chave única; retentativa com backoff; dead letter. */
export async function enqueue(tx: Pool | PoolConnection, j: { kind: string; tenantId?: string | null; payload: unknown; dedupeKey?: string; runAfterMs?: number; maxAttempts?: number }) {
  await tx.query(
    `INSERT IGNORE INTO integration_jobs (id, tenant_id, kind, payload, dedupe_key, run_after, max_attempts)
     VALUES (?,?,?,?,?, NOW(3) + INTERVAL ? MICROSECOND, ?)`,
    [uuid(), j.tenantId ?? null, j.kind, JSON.stringify(j.payload), j.dedupeKey ?? null, Math.max(0, (j.runAfterMs ?? 0) * 1000), j.maxAttempts ?? 5],
  );
}

/** Pega até `n` jobs com SKIP LOCKED — vários workers nunca pegam o mesmo job. */
export async function claim(db: Pool, workerId: string, n = 10) {
  const c = await db.getConnection();
  try {
    await c.beginTransaction();
    const [rows] = await c.query<any[]>(
      `SELECT id FROM integration_jobs WHERE status = 'queued' AND run_after <= NOW(3) ORDER BY run_after LIMIT ? FOR UPDATE SKIP LOCKED`, [n]);
    if (rows.length) {
      const ids = rows.map((r) => r.id);
      await c.query(`UPDATE integration_jobs SET status='running', locked_by=?, locked_at=NOW(3), attempts=attempts+1 WHERE id IN (${ids.map(() => "?").join(",")})`, [workerId, ...ids]);
    }
    await c.commit();
    if (!rows.length) return [];
    const [jobs] = await db.query<any[]>(`SELECT * FROM integration_jobs WHERE id IN (${rows.map(() => "?").join(",")})`, rows.map((r) => r.id));
    return jobs.map((j) => ({ ...j, payload: typeof j.payload === "string" ? JSON.parse(j.payload) : j.payload }));
  } catch (e) { await c.rollback().catch(() => {}); throw e; } finally { c.release(); }
}

export async function complete(db: Pool, id: string) {
  await db.query("UPDATE integration_jobs SET status='done', locked_by=NULL, last_error=NULL WHERE id=?", [id]);
}

export async function fail(db: Pool, job: any, err: unknown) {
  const msg = String((err as Error)?.message ?? err).slice(0, 480);
  if (job.attempts >= job.max_attempts) {
    await db.query("UPDATE integration_jobs SET status='dead', last_error=? WHERE id=?", [msg, job.id]);
    await db.query("INSERT INTO dead_letter_events (job_id, tenant_id, kind, payload, error) VALUES (?,?,?,?,?)", [job.id, job.tenant_id, job.kind, JSON.stringify(job.payload), msg]);
  } else {
    const backoffMs = Math.min(60_000, 500 * 2 ** job.attempts);
    await db.query("UPDATE integration_jobs SET status='queued', locked_by=NULL, last_error=?, run_after = NOW(3) + INTERVAL ? MICROSECOND WHERE id=?", [msg, backoffMs * 1000, job.id]);
  }
}

/** Jobs presos em 'running' (worker morreu) voltam para a fila. */
export async function reclaimStale(db: Pool) {
  await db.query("UPDATE integration_jobs SET status='queued', locked_by=NULL WHERE status='running' AND locked_at < NOW(3) - INTERVAL 2 MINUTE");
}
