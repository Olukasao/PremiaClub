import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import { ZodError } from "zod";
import { loadConfig, type AppConfig } from "./config.js";
import { createPool, type Db } from "./db/pool.js";
import { AppError } from "./lib/errors.js";
import { hmac } from "./lib/crypto.js";
import { RateLimiter } from "./lib/rate-limit.js";
import { authRoutes, checkCsrf, loadActor } from "./modules/auth.js";
import { campaignRoutes } from "./modules/campaigns.js";
import { adminRoutes } from "./modules/admin.js";
import { participantRoutes } from "./modules/participant.js";
import { orderRoutes } from "./modules/orders.js";
import { labRoutes } from "./modules/lab.js";
import { paymentEventRoutes } from "./modules/integrations/payment-events.js";
import { partnerCustomerRoutes } from "./modules/integrations/partner-customers.js";
import { partnerMissionRoutes } from "./modules/integrations/partner-missions.js";
import { partnerAdminRoutes } from "./modules/integrations/partner-admin.js";
import { publicRoutes } from "./modules/public.js";
import { extraRoutes } from "./modules/extras.js";
import { fileURLToPath } from "node:url";

declare module "fastify" { interface FastifyContextConfig { rate?: string; csrfExempt?: boolean } }

export async function buildApp(cfg: AppConfig = loadConfig(), db: Db = createPool(cfg.db)): Promise<FastifyInstance> {
  const app = Fastify({
    logger: cfg.appEnv === "test" ? false : { level: "info", redact: ["req.headers.cookie", "req.headers['x-pc-signature']", "req.headers['x-csrf-token']", "req.headers['x-pc-key']"] },
    bodyLimit: 256 * 1024, trustProxy: false, disableRequestLogging: false,
  });
  await app.register(cookie);

  // Guarda o corpo cru (necessário para verificar a assinatura HMAC exatamente sobre os bytes recebidos).
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    (req as any).rawBody = body;
    if (body === "" ) return done(null, undefined);
    try { done(null, JSON.parse(body as string)); } catch { done(new AppError(400, "bad_json", "JSON inválido."), undefined); }
  });

  const generalLimiter = new RateLimiter(300, 50);
  const loginLimiter = new RateLimiter(10, 0.2);
  const checkLimiter = new RateLimiter(30, 0.5); // "Confira seu número": 30 seguidas, depois 1 a cada 2 s

  app.addHook("onRequest", async (req, reply) => {
    req.ipHash = hmac(cfg.sessionSecret, req.ip ?? "");
    // Defesa extra contra DNS rebinding: só aceita Host de loopback.
    const host = String(req.headers.host ?? "").split(":")[0];
    if (host && !["127.0.0.1", "localhost", "[::1]"].includes(host)) { reply.code(421); throw new AppError(421, "bad_host", "Host não permitido."); }
    const rate = req.routeOptions.config?.rate;
    const limiter = rate === "login" ? loginLimiter : rate === "check" ? checkLimiter : generalLimiter;
    if (!limiter.take(req.ipHash)) throw new AppError(429, "rate_limited", "Muitas requisições. Aguarde.");
    req.actor = await loadActor(db, cfg, req);
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !req.routeOptions.config?.csrfExempt) {
      const isLogin = req.url.startsWith("/api/v1/auth/login");
      if (!isLogin) await checkCsrf(db, cfg, req);
      else if (req.headers.origin && ![cfg.webOrigin, cfg.webOrigin.replace("127.0.0.1", "localhost")].includes(req.headers.origin)) throw new AppError(403, "bad_origin", "Origem não permitida.");
    }
  });

  app.addHook("onSend", async (_req, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    reply.header("cache-control", "no-store");
    reply.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    reply.header("cross-origin-resource-policy", "same-origin");
    reply.header("x-premiaclub-env", "sandbox");
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "validation", message: "Dados inválidos.", issues: err.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })) });
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message });
    const status = (err as any).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: "request", message: "Requisição inválida." });
    req.log.error({ err }, "erro interno");
    return reply.code(500).send({ error: "internal", message: "Erro interno. Consulte os logs locais." }); // nunca vaza stack/SQL
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "not_found", message: "Rota não encontrada." }));

  app.get("/api/v1/health", async () => {
    await db.query("SELECT 1");
    return { ok: true, env: "sandbox", publicAccess: false, realPayments: false };
  });

  authRoutes(app, db, cfg);
  campaignRoutes(app, db, cfg);
  adminRoutes(app, db, cfg);
  participantRoutes(app, db, cfg);
  orderRoutes(app, db, cfg);
  labRoutes(app, db, cfg);
  paymentEventRoutes(app, db, cfg);
  partnerCustomerRoutes(app, db, cfg);
  partnerMissionRoutes(app, db, cfg);
  partnerAdminRoutes(app, db, cfg);
  publicRoutes(app, db, cfg);
  extraRoutes(app, db, cfg);
  app.addHook("onClose", async () => { await db.end(); });
  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cfg = loadConfig();
  const app = await buildApp(cfg);
  await app.listen({ host: cfg.host, port: cfg.port });
  app.log.info(`PremiaClub API (SANDBOX) em http://${cfg.host}:${cfg.port} — somente loopback`);
}
