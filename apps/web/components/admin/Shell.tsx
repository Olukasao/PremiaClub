"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { api, setCsrf } from "@/lib/api";

type Me = { authenticated: boolean; mfaVerified: boolean; csrfToken: string; user: { name: string; realRole: string }; view: { role: string; tenantIds: "ALL" | string[]; participantId: string | null; simulated: boolean } };

const NAV: { group: string; items: [string, string][] }[] = [
  { group: "Plataforma", items: [["/admin", "Visão geral"], ["/admin/empresas", "Empresas parceiras"], ["/admin/campanhas", "Campanhas"], ["/admin/participantes", "Participantes"], ["/admin/bilhetes", "Bilhetes"], ["/admin/premios", "Prêmios"], ["/admin/apuracoes", "Apurações"], ["/admin/ganhadores", "Ganhadores e entregas"], ["/admin/indicacoes", "Indicações"]] },
  { group: "Operação", items: [["/admin/financeiro", "Financeiro Sandbox"], ["/admin/integracoes", "Integrações"], ["/admin/webhooks", "Webhooks"], ["/admin/notificacoes", "Notificações"], ["/admin/conteudo", "Conteúdo"]] },
  { group: "Governança", items: [["/admin/seguranca", "Segurança"], ["/admin/auditoria", "Auditoria"], ["/admin/configuracoes", "Configurações"]] },
  { group: "Laboratório", items: [["/admin/lab", "Sandbox Lab"]] },
];
const ROLE: Record<string, string> = { SUPER_ADMIN: "Super Admin", PARTNER_ADMIN: "Partner Admin", PARTNER_MARKETING: "Partner Marketing", PARTNER_FINANCIAL: "Partner Financial", AUDITOR: "Auditor", PARTICIPANT: "Participante" };
export const roleLabel = (r: string) => ROLE[r] ?? r;

function Search() {
  const [q, setQ] = useState(""); const [items, setItems] = useState<{ id: string; label: string; type: string }[]>([]);
  const router = useRouter();
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); return; }
    const t = setTimeout(() => api<{ items: typeof items }>(`/api/v1/search?q=${encodeURIComponent(q.trim())}`).then((r) => setItems(r.items)).catch(() => setItems([])), 220);
    return () => clearTimeout(t);
  }, [q]);
  const go = (it: { id: string; type: string }) => { setQ(""); router.push(it.type === "campaign" ? `/admin/campanhas/${it.id}` : it.type === "tenant" ? `/admin/empresas` : `/admin/bilhetes`); };
  return (
    <div className="search" role="search">
      <label htmlFor="gsearch" className="sr-only">Busca global</label>
      <input id="gsearch" className="input" placeholder="Buscar campanha, empresa ou número da sorte" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {items.length > 0 && <ul className="search-pop" role="listbox">{items.map((it) => <li key={it.type + it.id}><button type="button" onClick={() => go(it)}><span>{it.label}</span><span className="small">{it.type === "campaign" ? "Campanha" : it.type === "tenant" ? "Empresa" : "Bilhete"}</span></button></li>)}</ul>}
    </div>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [theme, setTheme] = useState<"dark" | "light" | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { api<Me>("/api/v1/auth/me").then((m) => { if (!m.authenticated || !m.mfaVerified) router.replace("/entrar"); else { setMe(m); setCsrf(m.csrfToken); } }).catch(() => router.replace("/entrar")); }, [router]);
  useEffect(() => { setTheme(localStorage.getItem("pc-theme") === "light" ? "light" : "dark"); }, []);
  // Só grava depois de ler o valor salvo (theme === null até lá), para não sobrescrever a escolha.
  useEffect(() => { if (!theme) return; document.documentElement.dataset.theme = theme; localStorage.setItem("pc-theme", theme); return () => { delete document.documentElement.dataset.theme; }; }, [theme]);
  useEffect(() => setOpen(false), [path]);

  const crumbs = path.split("/").filter(Boolean);
  const label = (seg: string) => NAV.flatMap((g) => g.items).find(([h]) => h.endsWith("/" + seg))?.[1] ?? (seg === "admin" ? "Painel" : seg.length > 20 ? "Detalhe" : seg === "nova" ? "Nova campanha" : seg);

  return (
    <div className="admin">
      <aside className={`side ${open ? "is-open" : ""}`} aria-label="Navegação do painel">
        <div className="side-top"><Logo href="/" /><span className="small">Sandbox</span></div>
        <nav className="side-nav">
          {NAV.map((g) => (
            <div key={g.group} className="side-group">
              <p className="side-label">{g.group}</p>
              {g.items.map(([href, l]) => { const active = href === "/admin" ? path === "/admin" : path.startsWith(href); return <Link key={href} href={href} className={`side-link ${active ? "is-active" : ""}`} aria-current={active ? "page" : undefined}>{l}</Link>; })}
            </div>
          ))}
          <div className="side-group"><p className="side-label">Outras áreas</p><Link href="/parceiro" className="side-link">Portal do parceiro</Link><Link href="/carteira" className="side-link">Área do participante</Link><Link href="/central-preview" className="side-link">Prévia Central do Assinante</Link></div>
        </nav>
      </aside>
      <div className="admin-main">
        <header className="topbar">
          <button className="btn btn-ghost btn-sm lg:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Abrir menu">Menu</button>
          <nav aria-label="Trilha" className="crumbs hidden md:flex">{crumbs.map((c, i) => <span key={i}>{i < crumbs.length - 1 ? <Link href={"/" + crumbs.slice(0, i + 1).join("/")}>{label(c)}</Link> : <span aria-current="page">{label(c)}</span>}</span>)}</nav>
          <Search />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {me?.view.simulated && <Link href="/admin/configuracoes" className="sim-chip hidden md:inline-flex" title="Simulador de perfil ativo">Vendo como {roleLabel(me.view.role)}</Link>}
            <button className="btn btn-ghost btn-sm" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Usar tema ${theme === "dark" ? "claro" : "escuro"}`}><span className="hidden sm:inline">{theme === "dark" ? "Tema claro" : "Tema escuro"}</span><span className="sm:hidden" aria-hidden="true">{theme === "dark" ? "Claro" : "Escuro"}</span></button>
            <button className="btn btn-ghost btn-sm" onClick={async () => { await api("/api/v1/auth/logout", { body: {} }).catch(() => {}); router.replace("/entrar"); }}>Sair</button>
          </div>
        </header>
        <main className="admin-content" id="conteudo">{me ? children : <div className="p-8"><div className="skeleton" style={{ height: 28, width: 240 }} /></div>}</main>
      </div>
    </div>
  );
}
