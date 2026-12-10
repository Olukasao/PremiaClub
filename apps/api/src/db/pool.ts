import mysql, { type Pool, type PoolConnection } from "mysql2/promise";
import type { AppConfig } from "../config.js";

export type Db = Pool;
export type Tx = PoolConnection;

export function createPool(cfg: AppConfig["db"], connectionLimit = 20): Pool {
  return mysql.createPool({
    socketPath: cfg.socketPath, user: cfg.user, password: cfg.password, database: cfg.database,
    connectionLimit, timezone: "Z", dateStrings: false, supportBigNumbers: true, bigNumberStrings: false,
    namedPlaceholders: false, multipleStatements: false, // nunca multi-statement na app (anti-injeção)
  });
}

/** Executa fn numa transação. Repete em deadlock (1213) / lock wait (1205) até 4 vezes. */
export async function withTx<T>(db: Pool, fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const tx = await db.getConnection();
    try {
      await tx.beginTransaction();
      const out = await fn(tx);
      await tx.commit();
      return out;
    } catch (e: any) {
      await tx.rollback().catch(() => {});
      if ((e?.errno === 1213 || e?.errno === 1205) && attempt < 4) { await new Promise((r) => setTimeout(r, 15 * attempt + Math.random() * 30)); continue; }
      throw e;
    } finally { tx.release(); }
  }
}

export const rows = <T = any>(r: unknown) => (r as [T[], unknown])[0];
