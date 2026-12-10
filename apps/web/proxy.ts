import { NextResponse, type NextRequest } from "next/server";

/** Acesso privado: sem cookie de sessão, toda página vai para /entrar. (A API valida a sessão de verdade.) */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = (req.headers.get("host") ?? "").split(":")[0];
  if (host && !["127.0.0.1", "localhost"].includes(host)) return new NextResponse("Host não permitido", { status: 421 });
  if (pathname.startsWith("/entrar") || pathname.startsWith("/api/")) return NextResponse.next();
  if (!req.cookies.get("pc_sid")) {
    const url = req.nextUrl.clone(); url.pathname = "/entrar"; url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next/|favicon|prizes/|fonts/).*)"] };
