"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { useCanSignIn } from "@/lib/public";

const NAV = [
  { href: "/", label: "Início" },
  { href: "/rifas", label: "Rifas" },
  { href: "/comprar", label: "Comprar bilhetes" },
  { href: "/sorteios", label: "Sorteios" },
  { href: "/premios", label: "Prêmios" },
  { href: "/ganhadores", label: "Ganhadores" },
  { href: "/sobre", label: "Sobre" },
];

type Me = { authenticated: boolean; view?: { role: string } };

/** Topo público: navegação + "Entrar". Quem já está logado vê o atalho para a própria área. */
export function SiteHeader({ overlay = false }: { overlay?: boolean } = {}) {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const canSignIn = useCanSignIn();
  useEffect(() => { const f = () => setScrolled(window.scrollY > 24); f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  useEffect(() => { if (!canSignIn) return; fetch("/api/v1/auth/me", { cache: "no-store" }).then((r) => r.json()).then(setMe).catch(() => setMe({ authenticated: false })); }, [canSignIn]);
  useEffect(() => setOpen(false), [path]);
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const area = me?.authenticated ? (me.view?.role === "PARTICIPANT" ? { href: "/carteira", label: "Minha carteira" } : { href: "/admin", label: "Painel" }) : null;
  return (
    <header className={`site-header ${overlay ? "is-overlay" : ""} ${scrolled || open ? "is-scrolled" : ""}`}>
      <div className="wrap flex h-16 items-center justify-between gap-3">
        <Logo />
        <nav aria-label="Principal" className="site-nav hidden lg:flex">
          {NAV.map((n) => <Link key={n.href} href={n.href} aria-current={isActive(n.href) ? "page" : undefined}>{n.label}</Link>)}
        </nav>
        <div className="flex items-center gap-2">
          {canSignIn && (area ? <Link href={area.href} className="btn btn-gold btn-sm">{area.label}</Link> : <Link href="/entrar" className="btn btn-gold btn-sm">Entrar</Link>)}
          <button type="button" className="btn btn-ghost btn-sm lg:hidden" aria-expanded={open} aria-controls="menu-movel" onClick={() => setOpen((v) => !v)}>{open ? "Fechar" : "Menu"}</button>
        </div>
      </div>
      {open && (
        <nav id="menu-movel" aria-label="Principal" className="site-nav-mobile lg:hidden">
          <div className="wrap">{NAV.map((n) => <Link key={n.href} href={n.href} aria-current={isActive(n.href) ? "page" : undefined}>{n.label}</Link>)}</div>
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div><Logo /><p className="small mt-4 max-w-xs">Grandes possibilidades começam com uma oportunidade.</p></div>
        <nav aria-label="Plataforma" className="footer-col"><span>Plataforma</span><Link href="/rifas">Rifas e campanhas</Link><Link href="/comprar">Comprar bilhetes</Link><Link href="/premios">Prêmios</Link><Link href="/conferir">Confira seu número</Link><Link href="/indique">Indique um amigo</Link><Link href="/sorteios">Sorteios</Link><Link href="/ganhadores">Ganhadores</Link><Link href="/sobre">Sobre o PremiaClub</Link></nav>
        <nav aria-label="Documentos" className="footer-col"><span>Documentos</span><Link href="/transparencia">Como o sorteio é feito</Link><Link href="/perguntas-frequentes">Perguntas frequentes</Link><Link href="/empresas">Para empresas</Link><Link href="/documentos/regulamentos">Regulamentos</Link><Link href="/documentos/privacidade">Política de privacidade</Link><Link href="/documentos/termos">Termos de uso</Link></nav>
        <div className="footer-col"><span>Ambiente</span><p className="small">Sandbox local em 127.0.0.1. Nenhum serviço público ativo. A venda de bilhetes é só demonstração, sem nenhum pagamento real.</p></div>
      </div>
    </footer>
  );
}

/** Moldura das páginas internas do site público: título curto + texto de apoio. */
export function PublicPage({ title, intro, children }: { title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="sorte">
      <SiteHeader overlay />
      <main id="conteudo">
        <section className="page-hero">
          <div className="wrap">
            <h1 className="display page-hero-title">{title}</h1>
            {intro && <div className="lede mt-5 page-hero-intro">{intro}</div>}
          </div>
        </section>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
