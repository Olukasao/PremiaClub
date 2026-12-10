import type { Connection } from "mysql2/promise";
import { ROLES, PERMISSIONS, FORBIDDEN_TRUE_FLAGS } from "@premiaclub/shared";

/** Dados de referência (papéis, permissões, flags travadas). Idempotente. */
export async function seedReference(conn: Connection) {
  for (const r of ROLES) await conn.query("INSERT IGNORE INTO roles (code, description) VALUES (?, ?)", [r, r]);
  for (const [p, roles] of Object.entries(PERMISSIONS)) {
    await conn.query("INSERT IGNORE INTO permissions (code, description) VALUES (?, ?)", [p, p]);
    for (const r of roles) await conn.query("INSERT IGNORE INTO role_permissions VALUES (?, ?)", [r, p]);
  }
  for (const f of FORBIDDEN_TRUE_FLAGS)
    await conn.query("INSERT IGNORE INTO feature_flags (flag, enabled, locked, description) VALUES (?, 0, 1, 'Travada desligada nesta versão (sandbox)')", [f]);
  await conn.query("INSERT IGNORE INTO audit_chain_head (id, last_hash) VALUES (1, REPEAT('0', 64))");
  await conn.query(`INSERT IGNORE INTO system_settings (setting_key, value) VALUES ('lab.virtual_clock_offset_ms', '0'), ('sandbox.unit_price_cents', '500')`);
}
