import { createInterface } from "node:readline/promises";
import { writeFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { assertSandbox } from "../config.js";
import { hashPassword } from "../modules/auth.js";
import { token, uuid } from "../lib/crypto.js";

/**
 * Cria a ÚNICA conta real: o Super Admin (dono do projeto).
 * Senha: digitada no terminal, ou gerada aleatoriamente e gravada em .data/admin-initial.txt (chmod 600).
 * Nada é hardcoded. MFA (TOTP) é configurado no primeiro login.
 */
assertSandbox();
const db = await mysql.createConnection({ socketPath: process.env.DB_SOCKET!, user: process.env.DB_USER!, password: process.env.DB_PASSWORD!, database: process.env.DB_NAME ?? "premiaclub" });
const [ex] = await db.query<any[]>("SELECT u.email FROM users u JOIN user_roles r ON r.user_id=u.id AND r.role_code='SUPER_ADMIN'");
if (ex.length) { console.log(`Já existe Super Admin (${ex[0].email}). Nada feito.`); process.exit(0); }
let email = process.env.PC_ADMIN_EMAIL ?? "";
let password = "";
if (process.stdin.isTTY) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  email = email || (await rl.question("E-mail do Super Admin: ")).trim();
  password = (await rl.question("Senha (mín. 14 caracteres; deixe vazio para gerar): ")).trim();
  rl.close();
}
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error("Defina PC_ADMIN_EMAIL ou rode no terminal."); process.exit(1); }
let generated = false;
if (!password) { password = token(18); generated = true; }
if (password.length < 14) { console.error("Senha curta demais."); process.exit(1); }
const id = uuid();
await db.query("INSERT INTO users (id, email, display_name, password_hash) VALUES (?,?,?,?)", [id, email.toLowerCase(), "Super Admin", await hashPassword(password)]);
await db.query("INSERT INTO user_roles (user_id, role_code) VALUES (?, 'SUPER_ADMIN')", [id]);
if (generated) {
  writeFileSync(new URL("../../../../.data/admin-initial.txt", import.meta.url), `E-mail: ${email}\nSenha inicial: ${password}\n(Configure o autenticador no 1º login. Apague este arquivo depois.)\n`, { mode: 0o600 });
  console.log("Super Admin criado. Senha inicial gravada em .data/admin-initial.txt (só seu usuário lê).");
} else console.log("Super Admin criado.");
await db.end();
