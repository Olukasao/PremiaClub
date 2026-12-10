"use client";
import Link from "next/link";
import { use } from "react";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { usePublic } from "@/lib/public";

const DEFAULTS: Record<string, [string, string]> = {
  privacidade: ["Política de privacidade (modelo de sandbox)", "Este ambiente não trata dados reais. Todos os participantes são sintéticos.\n\nQuando houver operação real, a política descreverá: dados coletados (mínimos), finalidades, bases legais (consentimento, execução de contrato, obrigação legal), compartilhamento com empresas parceiras apenas no escopo de cada campanha, retenção, direitos do titular (acesso, correção, portabilidade, exclusão/anonimização) e contato do encarregado.\n\nTexto ainda depende de revisão jurídica."],
  termos: ["Termos de uso (modelo de sandbox)", "Ambiente privado de desenvolvimento, sem oferta ao público, sem cobrança e sem validade comercial. Nenhuma campanha aqui constitui promoção comercial autorizada.\n\nTexto ainda depende de revisão jurídica."],
  regulamentos: ["Regulamentos", "Cada campanha publica seu regulamento versionado, com hash SHA-256 de cada versão, na própria página da campanha."],
};
export default function Doc({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data, error } = usePublic<{ page: { title: string; body: { text?: string } } | null }>(`content/${slug}`);
  const page = data?.page;
  if (!data && !error) return (<div className="sorte"><SiteHeader /><main className="wrap pb-24 pt-10"><div className="skeleton" style={{ height: 40, width: 320 }} /></main></div>);
  const [title, text] = page ? [page.title, page.body?.text ?? ""] : DEFAULTS[slug] ?? ["Documento", "Não encontrado."];
  return (<div className="sorte"><SiteHeader /><main id="conteudo" className="wrap pb-24 pt-10"><h1 className="h2">{title}</h1><div className="body mt-6 whitespace-pre-wrap" style={{ maxWidth: "70ch" }}>{text}</div><Link href="/" className="btn btn-ghost btn-sm mt-10">Voltar ao início</Link></main><SiteFooter /></div>);
}
