// PremiaClub no pm2: tudo continua só nesta máquina (web/API em 127.0.0.1, banco só por socket, sem TCP).
// Subir:  pm2 start ecosystem.config.cjs && pm2 save
// Web em modo produção: rode antes `npm run build:prod` (gera apps/web/.next-prod).
const path = require("node:path");
const ROOT = __dirname;
const D = path.join(ROOT, ".data");
const BIN = path.join(ROOT, "node_modules/.bin");

module.exports = {
  apps: [
    {
      name: "premiaclub-db",
      script: "/usr/sbin/mariadbd",
      interpreter: "none",
      args: [
        "--no-defaults", `--datadir=${D}/mariadb`, `--socket=${D}/mariadb.sock`, `--pid-file=${D}/mariadb.pid`,
        `--log-error=${D}/mariadb.err`, "--skip-networking", "--innodb-buffer-pool-size=96M", "--max-connections=60",
        "--performance-schema=OFF", "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci",
        "--default-time-zone=+00:00", "--transaction-isolation=READ-COMMITTED",
      ],
      kill_timeout: 30000, // dá tempo ao InnoDB de fechar limpo
      autorestart: true,
      max_restarts: 10,
    },
    {
      name: "premiaclub-api",
      cwd: path.join(ROOT, "apps/api"),
      script: path.join(BIN, "tsx"),
      interpreter: "none",
      args: ["--env-file=../../.env.local", "src/server.ts"],
      restart_delay: 3000, // se subir antes do banco, tenta de novo
      max_memory_restart: "400M",
    },
    {
      name: "premiaclub-worker",
      cwd: path.join(ROOT, "apps/api"),
      script: path.join(BIN, "tsx"),
      interpreter: "none",
      args: ["--env-file=../../.env.local", "src/worker.ts"],
      restart_delay: 3000,
      max_memory_restart: "300M",
    },
    {
      name: "premiaclub-web",
      cwd: path.join(ROOT, "apps/web"),
      script: path.join(BIN, "next"),
      interpreter: "none",
      args: ["start", "-H", "127.0.0.1", "-p", "4600"],
      env: { PC_DIST_DIR: ".next-prod", NODE_ENV: "production" },
      restart_delay: 3000,
      max_memory_restart: "500M",
    },
  ],
};
