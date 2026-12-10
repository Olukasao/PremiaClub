import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import { z } from "zod";
import { ROLES, roleHas, type Permission, type Role } from "@premiaclub/shared";
import type { Pool } from "mysql2/promise";
import type { AppConfig } from "../config.js";
import { AppError, forbidden, notFound } from "../lib/errors.js";
import { base32Encode, decrypt, encrypt, hmac, safeEqualHex, sha256, token, verifyTotp } from "../lib/crypto.js";
import { audit } from "../lib/audit.js";
import { withTx } from "../db/pool.js";
import { randomBytes } from "node:crypto";

export const ARGON = { algorithm: 2 /* Argon2id */, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (p: string) => argonHash(p, ARGON);

export type Actor = {
  userId: string;
  sessionId: string;
  displayName: string;
  realRole: Role;
  role: Role;                       // papel efetivo (pode ser simulado)
  tenantIds: "ALL" | string[];      // escopo de empresas
  participantId: string | null;     // quando simulando participante
  simulated: boolean;
  mfaVerified: boolean;
};

declare module "fastify" {
  interface FastifyRequest { actor?: Actor; ipHash?: string }
}

export const COOKIE = "pc_sid";
const DUMMY_HASH_P = hashPassword("dummy-password-for-timing-" + token(8));

const LoginBody = z.object({ email: z.string().email().max(190), password: z.string().min(1).max(256) }).strict();
const CodeBody = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
const SimBody = z
  .object({
    role: z.enum(ROLES).nullable(),
    tenantId: z.string().uuid().nullable().optional(),
    participantId: z.string().uuid().nullable().optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */

export function can(actor: Actor | undefined, perm: Permission): actor is Actor {
  return !!actor && actor.mfaVerified && roleHas(actor.role, perm);
}
export function requirePerm(req: FastifyRequest, perm: Permission): Actor {
  const a = req.actor;
  if (!a) throw new AppError(401, "unauthenticated", "Faça login.");
  if (!a.mfaVerified) throw new AppError(401, "mfa_required", "Confirme o código do autenticador.");
  if (!roleHas(a.role, perm)) throw forbidden();
  return a;
}
/** Responde 404 (não 403) para não revelar que o recurso de outra empresa existe. */
export function assertTenant(actor: Actor, tenantId: string) {
  if (actor.tenantIds === "ALL") return;
  if (!actor.tenantIds.includes(tenantId)) throw notFound();
}
export function tenantScope(actor: Actor, col = "tenant_id"): { sql: string; params: string[] } {
  if (actor.tenantIds === "ALL") return { sql: "1=1", params: [] };
  if (!actor.tenantIds.length) return { sql: "1=0", params: [] };
  return { sql: `${col} IN (${actor.tenantIds.map(() => "?").join(",")})`, params: actor.tenantIds };
}

/* ------------------------------------------------------------------ */

async function throttleHit(db: Pool, bucket: string): Promise<boolean> {
  const [r] = await db.query<any[]>("SELECT * FROM login_throttle WHERE bucket=?", [bucket]);
  const now = Date.now();
  const row = r[0];
  return !!row?.blocked_until && new Date(row.blocked_until).getTime() > now;
}
async function throttleFail(db: Pool, bucket: string, max = 5) {
  await db.query(
    `INSERT INTO login_throttle (bucket, attempts, window_start) VALUES (?, 1, NOW(3))
     ON DUPLICATE KEY UPDATE
       attempts = IF(window_start < NOW(3) - INTERVAL 15 MINUTE, 1, attempts + 1),
       window_start = IF(window_start < NOW(3) - INTERVAL 15 MINUTE, NOW(3), window_start),
       blocked_until = IF(attempts >= ?, NOW(3) + INTERVAL 15 MINUTE, blocked_until)`,
    [bucket, max],
  );
}

/** CSRF derivado da sessão: HMAC(segredo do servidor, id da sessão). Estável entre abas, impossível de forjar sem o segredo. */
export const csrfFor = (cfg: AppConfig, sid: string) => hmac(cfg.sessionSecret, `csrf|${sid}`);

async function createSession(db: Pool, cfg: AppConfig, userId: string, mfaVerified: boolean, ua: string) {
  const tok = token(32);
  const csrf = csrfFor(cfg, sha256(tok));
  await db.query(
    "INSERT INTO sessions (id, user_id, csrf_hash, mfa_verified, ua_hash, expires_at) VALUES (?,?,?,?,?, NOW(3) + INTERVAL ? SECOND)",
    [sha256(tok), userId, sha256(csrf), mfaVerified ? 1 : 0, sha256(ua), Math.floor(cfg.sessionTtlMs / 1000)],
  );
  return { tok, csrf };
}

function setCookie(reply: FastifyReply, tok: string, cfg: AppConfig) {
  reply.setCookie(COOKIE, tok, {
    httpOnly: true, sameSite: "strict", path: "/", secure: false /* http em loopback; true quando houver HTTPS */,
    maxAge: Math.floor(cfg.sessionTtlMs / 1000),
  });
}

/* ------------------------------------------------------------------ */

export async function loadActor(db: Pool, cfg: AppConfig, req: FastifyRequest): Promise<Actor | undefined> {
  const tok = req.cookies[COOKIE];
  if (!tok || tok.length > 100) return undefined;
  const sid = sha256(tok);
  const [r] = await db.query<any[]>(
    `SELECT s.*, u.display_name, u.is_active FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > NOW(3)
        AND s.last_seen_at > NOW(3) - INTERVAL ? SECOND`,
    [sid, Math.floor(cfg.sessionIdleMs / 1000)],
  );
  const s = r[0];
  if (!s || !s.is_active) return undefined;
  if (s.ua_hash && s.ua_hash !== sha256(req.headers["user-agent"] ?? "")) return undefined; // amarra ao navegador
  db.query("UPDATE sessions SET last_seen_at = NOW(3) WHERE id = ? AND last_seen_at < NOW(3) - INTERVAL 30 SECOND", [sid]).catch(() => {});
  const [roles] = await db.query<any[]>("SELECT role_code FROM user_roles WHERE user_id = ?", [s.user_id]);
  const [mem] = await db.query<any[]>("SELECT tenant_id, role_code FROM tenant_memberships WHERE user_id = ?", [s.user_id]);
  const isSuper = roles.some((x) => x.role_code === "SUPER_ADMIN");
  // O papel ainda não é guardado por empresa. Papéis diferentes em empresas diferentes dariam a uma
  // empresa os direitos do papel da outra (achado A3): recusa a sessão até existir papel por empresa.
  if (!isSuper && new Set(mem.map((m) => m.role_code)).size > 1) return undefined;
  let realRole: Role = isSuper ? "SUPER_ADMIN" : ((mem[0]?.role_code as Role) ?? "PARTICIPANT");
  let tenantIds: Actor["tenantIds"] = isSuper ? "ALL" : mem.map((m) => m.tenant_id);
  let role = realRole;
  let participantId: string | null = null;
  let simulated = false;
  if (isSuper && s.sim_role) {
    simulated = true;
    role = s.sim_role as Role;
    if (role === "PARTICIPANT") { tenantIds = []; participantId = s.sim_participant_id; }
    else if (role === "AUDITOR" && !s.sim_tenant_id) tenantIds = "ALL";
    else if (role !== "SUPER_ADMIN") tenantIds = s.sim_tenant_id ? [s.sim_tenant_id] : [];
  }
  return { userId: s.user_id, sessionId: sid, displayName: s.display_name, realRole, role, tenantIds, participantId, simulated, mfaVerified: !!s.mfa_verified };
}

/** CSRF: double-submit (header ≠ cookie, comparado ao hash da sessão) + Origin estrito. */
export async function checkCsrf(db: Pool, cfg: AppConfig, req: FastifyRequest) {
  const origin = req.headers.origin;
  const allowed = [cfg.webOrigin, cfg.webOrigin.replace("127.0.0.1", "localhost")];
  if (origin && !allowed.includes(origin)) throw new AppError(403, "bad_origin", "Origem não permitida.");
  if (!req.actor) return;
  const header = String(req.headers["x-csrf-token"] ?? "");
  if (!header || !safeEqualHex(header, csrfFor(cfg, req.actor.sessionId))) throw new AppError(403, "csrf", "Token CSRF inválido.");
}

/* ------------------------------------------------------------------ */

export function authRoutes(app: FastifyInstance, db: Pool, cfg: AppConfig) {
  app.post("/api/v1/auth/login", { config: { rate: "login" } }, async (req, reply) => {
    const body = LoginBody.parse(req.body);
    const email = body.email.trim().toLowerCase();
    const bucketIp = sha256(`ip|${req.ipHash}`);
    const bucketPair = sha256(`pair|${req.ipHash}|${email}`);
    const generic = new AppError(401, "invalid_credentials", "E-mail ou senha incorretos.");
    if ((await throttleHit(db, bucketIp)) || (await throttleHit(db, bucketPair))) {
      throw new AppError(429, "too_many_attempts", "Muitas tentativas. Aguarde alguns minutos.");
    }
    const [r] = await db.query<any[]>("SELECT * FROM users WHERE email = ?", [email]);
    const u = r[0];
    const ok = await argonVerify(u?.password_hash ?? (await DUMMY_HASH_P), body.password).catch(() => false);
    const locked = u?.locked_until && new Date(u.locked_until).getTime() > Date.now();
    if (!u || !ok || locked || !u.is_active) {
      await throttleFail(db, bucketPair, 5);
      await throttleFail(db, bucketIp, 20);
      if (u) await db.query("UPDATE users SET failed_attempts = failed_attempts + 1, locked_until = IF(failed_attempts + 1 >= 10, NOW(3) + INTERVAL 30 MINUTE, locked_until) WHERE id = ?", [u.id]);
      await db.query("INSERT INTO security_events (kind, severity, user_id, ip_hash, detail) VALUES ('login_failed','warning',?,?,?)", [u?.id ?? null, req.ipHash, JSON.stringify({ locked: !!locked })]);
      await audit(db, cfg.auditChainKey, { actorKind: "user", actorId: u?.id ?? null, action: "auth.login_failed", ipHash: req.ipHash ?? null });
      throw generic; // mesma resposta para usuário inexistente, senha errada ou conta travada
    }
    await db.query("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?", [u.id]);
    const { tok, csrf } = await createSession(db, cfg, u.id, false, req.headers["user-agent"] ?? "");
    setCookie(reply, tok, cfg);
    await audit(db, cfg.auditChainKey, { actorKind: "user", actorId: u.id, action: "auth.login_password_ok", ipHash: req.ipHash ?? null });
    return { csrfToken: csrf, mfa: u.totp_enabled ? "verify" : "enroll" };
  });

  /** Primeiro acesso: gera segredo TOTP (só se ainda não houver MFA ativo). */
  app.post("/api/v1/auth/mfa/enroll/start", async (req) => {
    const a = req.actor;
    if (!a) throw new AppError(401, "unauthenticated", "Faça login.");
    const [r] = await db.query<any[]>("SELECT email, totp_enabled FROM users WHERE id = ?", [a.userId]);
    if (r[0].totp_enabled) throw new AppError(409, "mfa_already", "MFA já está ativo.");
    const secret = base32Encode(randomBytes(20));
    await db.query("UPDATE users SET totp_secret_enc = ? WHERE id = ?", [encrypt(cfg.dataKey, secret), a.userId]);
    const label = encodeURIComponent(`PremiaClub Sandbox:${r[0].email}`);
    return { secret, otpauth: `otpauth://totp/${label}?secret=${secret}&issuer=PremiaClub%20Sandbox&period=30&digits=6` };
  });

  const finishMfa = async (req: FastifyRequest, reply: FastifyReply, enrolling: boolean) => {
    const a = req.actor;
    if (!a) throw new AppError(401, "unauthenticated", "Faça login.");
    const { code } = CodeBody.parse(req.body);
    const bucket = sha256(`mfa|${a.userId}`);
    if (await throttleHit(db, bucket)) throw new AppError(429, "too_many_attempts", "Muitas tentativas. Aguarde.");
    const [r] = await db.query<any[]>("SELECT totp_secret_enc, totp_enabled, totp_last_step FROM users WHERE id = ?", [a.userId]);
    const u = r[0];
    if (!u.totp_secret_enc || (enrolling ? u.totp_enabled : !u.totp_enabled)) throw new AppError(409, "mfa_state", "Estado de MFA inválido.");
    const step = verifyTotp(decrypt(cfg.dataKey, u.totp_secret_enc), code, u.totp_last_step === null ? null : Number(u.totp_last_step));
    if (step === null) {
      await throttleFail(db, bucket, 5);
      await audit(db, cfg.auditChainKey, { actorKind: "user", actorId: a.userId, action: "auth.mfa_failed", ipHash: req.ipHash ?? null });
      throw new AppError(401, "invalid_code", "Código inválido.");
    }
    // Rotação: sessão pré-MFA é revogada e uma nova (verificada) é criada.
    const out = await withTx(db, async (tx) => {
      // Condicional: duas requisições simultâneas com o mesmo código não podem passar as duas (achado A6).
      const [u2] = await tx.query<any>("UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)", [step, a.userId, step]);
      if (u2.affectedRows !== 1) throw new AppError(401, "invalid_code", "Código inválido.");
      await tx.query("UPDATE sessions SET revoked_at = NOW(3) WHERE id = ?", [a.sessionId]);
      await audit(tx, cfg.auditChainKey, { actorKind: "user", actorId: a.userId, action: enrolling ? "auth.mfa_enrolled" : "auth.login_success", ipHash: req.ipHash ?? null });
      return true;
    });
    const { tok, csrf } = await createSession(db, cfg, a.userId, out, req.headers["user-agent"] ?? "");
    setCookie(reply, tok, cfg);
    return { csrfToken: csrf, ok: true };
  };
  app.post("/api/v1/auth/mfa/enroll/confirm", (req, reply) => finishMfa(req, reply, true));
  app.post("/api/v1/auth/mfa/verify", (req, reply) => finishMfa(req, reply, false));

  app.post("/api/v1/auth/logout", async (req, reply) => {
    if (req.actor) {
      await db.query("UPDATE sessions SET revoked_at = NOW(3) WHERE id = ?", [req.actor.sessionId]);
      await audit(db, cfg.auditChainKey, { actorKind: "user", actorId: req.actor.userId, action: "auth.logout" });
    }
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });

  app.post("/api/v1/auth/sessions/revoke-all", async (req, reply) => {
    const a = requirePerm(req, "platform.manage");
    await db.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [a.userId]);
    await audit(db, cfg.auditChainKey, { actorKind: "user", actorId: a.userId, action: "auth.revoke_all_sessions" });
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });

  /** Estado da sessão + CSRF (derivado, estável). */
  app.get("/api/v1/auth/me", async (req) => {
    const a = req.actor;
    if (!a) return { authenticated: false };
    const csrf = csrfFor(cfg, a.sessionId);
    return {
      authenticated: true, mfaVerified: a.mfaVerified, csrfToken: csrf,
      user: { id: a.userId, name: a.displayName, realRole: a.realRole },
      view: { role: a.role, tenantIds: a.tenantIds, participantId: a.participantId, simulated: a.simulated },
    };
  });

  /** Simulador privado: só o Super Admin real, só para reduzir privilégios. */
  app.post("/api/v1/auth/simulate", async (req) => {
    const a = req.actor;
    if (!a || !a.mfaVerified || a.realRole !== "SUPER_ADMIN") throw forbidden();
    const b = SimBody.parse(req.body);
    if (b.role === "PARTICIPANT" && !b.participantId) throw new AppError(400, "participant_required", "Escolha um participante.");
    if (b.role && ["PARTNER_ADMIN", "PARTNER_MARKETING", "PARTNER_FINANCIAL"].includes(b.role) && !b.tenantId)
      throw new AppError(400, "tenant_required", "Escolha uma empresa.");
    await db.query("UPDATE sessions SET sim_role = ?, sim_tenant_id = ?, sim_participant_id = ? WHERE id = ?", [
      b.role === "SUPER_ADMIN" ? null : b.role, b.tenantId ?? null, b.participantId ?? null, a.sessionId,
    ]);
    await audit(db, cfg.auditChainKey, { actorKind: "user", actorId: a.userId, action: "auth.view_simulation", detail: { role: b.role, tenantId: b.tenantId ?? null } });
    return { ok: true };
  });
}
