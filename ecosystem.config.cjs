// PremiaClub no pm2: web/API em 127.0.0.1, banco só por socket (sem TCP).
// Exceção autorizada: premiaclub-web-lan mostra só o site público para a rede interna do escritório.
// Subir:  pm2 start ecosystem.config.cjs && pm2 save
// Web em modo produção: rode antes `npm run build:prod` (gera apps/web/.next-prod).
const path = require("node:path");
const ROOT = __dirname;
const D = path.join(ROOT, ".data");
const BIN = path.join(ROOT, "node_modules/.bin");
const LAN_HOST = "192.168.1.133"; // IP desta máquina na rede do escritório (ens192, 192.168.0.0/22)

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
    {
      // Rede do escritório (autorizado pelo dono em 10/12, só rede interna): SÓ o site público, sem login nem painel.
      // Escuta apenas no IP da rede local desta máquina; a API e o banco continuam fechados em 127.0.0.1/socket.
      name: "premiaclub-web-lan",
      cwd: path.join(ROOT, "apps/web"),
      script: path.join(BIN, "next"),
      interpreter: "none",
      args: ["start", "-H", LAN_HOST, "-p", "4600"],
      env: { PC_DIST_DIR: ".next-prod", NODE_ENV: "production", PC_LAN_MODE: "1", PC_LAN_HOST: LAN_HOST },
      restart_delay: 3000,
      max_memory_restart: "400M",
    },
  ],
};
