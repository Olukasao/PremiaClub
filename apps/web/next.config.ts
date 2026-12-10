import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
// CSP: em dev o Next precisa de 'unsafe-eval' (HMR). 'unsafe-inline' em script é limitação documentada (produção usaria nonce).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${dev ? " ws://127.0.0.1:4600 ws://localhost:4600" : ""}`,
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join("; ");

const config: NextConfig = {
  // Permite um build de medição separado (ex.: PC_DIST_DIR=.next-prod) sem tocar no .next do servidor de desenvolvimento.
  distDir: process.env.PC_DIST_DIR || ".next",
  poweredByHeader: false,
  devIndicators: false,
  reactStrictMode: true,
  transpilePackages: ["@premiaclub/shared"],
  async rewrites() {
    // Todo /api vai para a API local (127.0.0.1). Mesmo domínio → cookie SameSite=Strict, sem CORS.
    return [{ source: "/api/:path*", destination: "http://127.0.0.1:4610/api/:path*" }];
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] }];
  },
};
export default config;
