"use client";
import { useEffect, useState } from "react";
import { PageHead, useAction, useLoad } from "@/components/admin/ui";
import { roleLabel } from "@/components/admin/Shell";
import { api } from "@/lib/api";

export default function Configuracoes() {
  const me = useLoad<any>("/api/v1/auth/me");
  const tenants = useLoad<{ items: any[] }>("/api/v1/tenants");
  const act = useAction();
  const [role, setRole] = useState("SUPER_ADMIN"); const [tenantId, setTenant] = useState(""); const [pq, setPq] = useState(""); const [plist, setPlist] = useState<any[]>([]); const [pid, setPid] = useState("");
  useEffect(() => { if (role !== "PARTICIPANT" || pq.length < 2) return; const t = setTimeout(() => api<any>(`/api/v1/participants?q=${encodeURIComponent(pq)}`).then((r) => setPlist(r.items)).catch(() => {}), 250); return () => clearTimeout(t); }, [pq, role]);
  const v = me.data?.view;
  const apply = async (r: string | null) => { if (await act.run(() => api("/api/v1/auth/simulate", { body: { role: r, tenantId: tenantId || tenants.data?.items[0]?.id || null, participantId: pid || null } }), r ? `Agora vendo como ${roleLabel(r)}.` : "Simulação encerrada.")) location.reload(); };
  return (
    <>
      <PageHead title="Configurações" desc="Simulador privado de perfis e controle da sua sessão." />
      <div className="grid-2">
        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Simulador de perfis</h2>
          <p className="small">Veja o sistema com as permissões de outro perfil para testar isolamento. Só reduz privilégios, não cria acesso para ninguém, e fica registrado na auditoria.</p>
          {v && <p className="text-sm">Agora: <strong>{roleLabel(v.role)}</strong>{v.simulated ? " (simulado)" : ""}{Array.isArray(v.tenantIds) && v.tenantIds.length ? ` · ${tenants.data?.items.find((t) => t.id === v.tenantIds[0])?.name ?? ""}` : ""}</p>}
          <div className="field"><label htmlFor="sr">Perfil</label><select id="sr" className="select" value={role} onChange={(e) => setRole(e.target.value)}>{["SUPER_ADMIN", "PARTNER_ADMIN", "PARTNER_MARKETING", "PARTNER_FINANCIAL", "AUDITOR", "PARTICIPANT"].map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select></div>
          {["PARTNER_ADMIN", "PARTNER_MARKETING", "PARTNER_FINANCIAL", "AUDITOR"].includes(role) && <div className="field"><label htmlFor="st">Empresa</label><select id="st" className="select" value={tenantId} onChange={(e) => setTenant(e.target.value)}>{role === "AUDITOR" && <option value="">Todas (auditor global)</option>}{tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>}
          {role === "PARTICIPANT" && <div className="field"><label htmlFor="sp">Participante (buscar por apelido ou código)</label><input id="sp" className="input" value={pq} onChange={(e) => setPq(e.target.value)} /><select aria-label="Escolha o participante" className="select mt-2" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">Escolha…</option>{plist.map((p) => <option key={p.id + p.tenantId} value={p.id}>{p.alias} · {p.externalCustomerId} · {p.tickets} bilhetes</option>)}</select></div>}
          <div className="flex gap-2"><button className="btn btn-gold btn-sm" disabled={act.busy || (role === "PARTICIPANT" && !pid)} onClick={() => apply(role === "SUPER_ADMIN" ? null : role)}>Aplicar</button>{v?.simulated && <button className="btn btn-ghost btn-sm" onClick={() => apply(null)}>Voltar a Super Admin</button>}</div>
        </section>
        <section className="panel panel-pad grid content-start gap-4">
          <h2 className="h3">Sessão e ambiente</h2>
          <dl className="kv"><dt>Ambiente</dt><dd>sandbox (127.0.0.1)</dd><dt>Banco</dt><dd>MariaDB privado, sem rede (socket Unix)</dd><dt>Sessão</dt><dd>Cookie HttpOnly, SameSite=Strict, 8 h máx., 30 min inativa</dd><dt>MFA</dt><dd>TOTP obrigatório</dd></dl>
          <button className="btn btn-danger btn-sm justify-self-start" onClick={async () => { if (await act.run(() => api("/api/v1/auth/sessions/revoke-all", { body: {} }))) location.href = "/entrar"; }}>Encerrar todas as minhas sessões</button>
        </section>
      </div>
      {act.node}
    </>
  );
}
