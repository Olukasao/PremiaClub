import { NextResponse, type NextRequest } from "next/server";

/**
 * Dois modos, o mesmo build:
 *
 * 1. Normal (127.0.0.1:4600): site público + áreas logadas. Áreas logadas pedem cookie; Host fora de loopback → 421.
 *
 * 2. Rede do escritório (PC_LAN_MODE=1, processo premiaclub-web-lan em 192.168.1.133:4600), autorizado pelo dono em 10/12
 *    só para a rede interna: entrega SOMENTE as páginas públicas e GET /api/v1/public/*. Login, painel, carteira,
 *    parceiro, Live e qualquer escrita não existem nesse processo, seja qual for o Host. Nada de internet, túnel ou domínio.
 */
const PRIVATE = ["/admin", "/carteira", "/parceiro", "/live", "/central-preview"];
const LAN_PAGES = ["/", "/rifas", "/comprar", "/conferir", "/ao-vivo", "/transparencia", "/perguntas-frequentes", "/premios", "/empresas", "/indique", "/sorteios", "/ganhadores", "/sobre", "/campanhas", "/documentos"];
const LOOPBACK = ["127.0.0.1", "localhost"];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = (req.headers.get("host") ?? "").split(":")[0] ?? "";

  if (process.env.PC_LAN_MODE === "1") {
    const lanHost = process.env.PC_LAN_HOST ?? "";
    if (!lanHost || ![lanHost, ...LOOPBACK].includes(host)) return new NextResponse("Host não permitido", { status: 421 });
    if (pathname.startsWith("/api/")) {
      if (req.method === "GET" && pathname.startsWith("/api/v1/public/")) return NextResponse.next();
      return NextResponse.json({ error: "not_found", message: "Disponível só no computador do PremiaClub." }, { status: 404 });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return new NextResponse("Método não permitido", { status: 405 });
    if (LAN_PAGES.some((p) => (p === "/" ? pathname === "/" : under(pathname, p)))) return NextResponse.next();
    const url = req.nextUrl.clone(); url.pathname = "/"; url.search = "";
    return NextResponse.redirect(url);
  }

  if (host && !LOOPBACK.includes(host)) return new NextResponse("Host não permitido", { status: 421 });
  if (PRIVATE.some((p) => under(pathname, p)) && !req.cookies.get("pc_sid")) {
    const url = req.nextUrl.clone(); url.pathname = "/entrar"; url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|favicon|prizes/|fonts/|models/).*)"] };
