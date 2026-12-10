import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { assertSandbox } from "../config.js";
import { seedReference } from "./seed-reference.js";

/** Aplica migrations com o usuário migrador (o usuário da app não tem DDL). */
export async function migrate(database: string) {
  assertSandbox();
  const conn = await mysql.createConnection({
    socketPath: process.env.DB_SOCKET!, user: process.env.DB_MIGRATOR_USER!, password: process.env.DB_MIGRATOR_PASSWORD!,
    database, multipleStatements: true, timezone: "Z",
  });
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(120) PRIMARY KEY, sha256 CHAR(64) NOT NULL, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))`);
  const dir = join(dirname(fileURLToPath(import.meta.url)), "migrations");
  const [rows] = await conn.query<any[]>("SELECT name, sha256 FROM schema_migrations");
  const done = new Map(rows.map((r) => [r.name, r.sha256]));
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, f), "utf8");
    const sha = createHash("sha256").update(sql).digest("hex");
    if (done.has(f)) { if (done.get(f) !== sha) throw new Error(`Migration ${f} foi alterada depois de aplicada.`); continue; }
    await conn.query(sql);
    await conn.query("INSERT INTO schema_migrations (name, sha256) VALUES (?, ?)", [f, sha]);
    console.log(`[${database}] aplicada ${f}`);
  }
  await seedReference(conn);
  await conn.end();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dbs = process.argv.includes("--test") ? ["premiaclub_test"] : ["premiaclub", "premiaclub_test"];
  for (const d of dbs) await migrate(d);
  console.log("migrations ok");
}
