import Link from "next/link";
import { fmtDate, num } from "@/lib/api";
import { KIND, STATE, type PublicCampaign } from "@/lib/public";

/** Campanha em forma de bilhete: o canhoto traz a data da apuração e os números emitidos. */
export function CampaignTicket({ c, headingLevel = 2 }: { c: PublicCampaign; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const [label, tone] = STATE[c.state] ?? [c.state, ""];
  return (
    <article className="camp-ticket">
      <div className="camp-ticket-body">
        <img src={c.heroImage ?? c.mainPrize?.image ?? "/prizes/ticket.svg"} alt="" width={104} height={104} loading="lazy" />
        <div className="min-w-0">
          <span className="status" data-tone={tone}>{label}</span>
          <H className="mt-2"><Link href={`/campanhas/${c.id}`}>{c.title}</Link></H>
          <p className="small mt-2">{c.summary}</p>
          {c.mainPrize && <p className="camp-ticket-prize">Prêmio principal: <b>{c.mainPrize.name}</b></p>}
          <p className="camp-ticket-meta"><span>{c.partner}</span><span>{KIND[c.kind] ?? c.kind}</span></p>
        </div>
      </div>
      <dl className="camp-ticket-stub">
        <div><dt>{c.state === "DRAWN" ? "Apurada em" : "Apuração"}</dt><dd>{fmtDate(c.drawAt)}</dd></div>
        <div><dt>Números emitidos</dt><dd className="tabular">{num(c.ticketsIssued)}</dd></div>
      </dl>
    </article>
  );
}

export function SandboxNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="page-note" role="note">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 7v4.2M8 4.6v.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      <span>{children}</span>
    </p>
  );
}
