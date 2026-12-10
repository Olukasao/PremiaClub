import { NextResponse, type NextRequest } from "next/server";

/**
 * Site público (início, rifas, sorteios, ganhadores, sobre, campanhas, documentos) abre sem login.
 * Áreas logadas pedem o cookie de sessão; quem não tem vai para /entrar. A API valida a sessão de verdade.
 * Continua só local: qualquer Host que não seja 127.0.0.1/localhost recebe 421.
 */
const PRIVATE = ["/admin", "/carteira", "/parceiro", "/live", "/central-preview"];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = (req.headers.get("host") ?? "").split(":")[0];
  if (host && !["127.0.0.1", "localhost"].includes(host)) return new NextResponse("Host não permitido", { status: 421 });
  const isPrivate = PRIVATE.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isPrivate && !req.cookies.get("pc_sid")) {
    const url = req.nextUrl.clone(); url.pathname = "/entrar"; url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|favicon|prizes/|fonts/).*)"] };
