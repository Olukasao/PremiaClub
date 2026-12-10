"use client";
import { Empty, ErrorBox, PageHead, SkeletonRows, useLoad } from "@/components/admin/ui";
import { fmtDate } from "@/lib/api";

export default function Notificacoes() {
  const { data, error, reload } = useLoad<any>("/api/v1/notifications");
  return (
    <>
      <PageHead title="Notificações simuladas" desc="E-mail, WhatsApp e push estão desligados. Tudo fica nesta caixa de entrada local; o banco recusa marcar qualquer envio como externo." />
      <section className="panel">{error ? <ErrorBox msg={error} retry={reload} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title="Nenhuma notificação">Simule um pagamento em dia no Lab.</Empty> : (
        <div className="table-wrap"><table className="table"><thead><tr><th>Quando</th><th>Para</th><th>Canal</th><th>Mensagem</th></tr></thead><tbody>{data.items.map((n: any) => <tr key={n.id}><td className="small whitespace-nowrap">{fmtDate(n.created_at, true)}</td><td>{n.public_alias ?? "—"}</td><td><span className="status">Caixa simulada</span></td><td><span className="font-medium">{n.title}</span><div className="small">{n.body}</div></td></tr>)}</tbody></table></div>)}</section>
    </>
  );
}
