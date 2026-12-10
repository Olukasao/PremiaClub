import Link from "next/link";
/** Marca: um bilhete minimalista com recorte de canhoto + logotipo. */
export function Logo({ href = "/", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5" aria-label="PremiaClub, início">
      <svg width="30" height="20" viewBox="0 0 30 20" aria-hidden="true">
        <path d="M4 0h22a4 4 0 0 1 4 4v4a2 2 0 0 0 0 4v4a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4v-4a2 2 0 0 0 0-4V4a4 4 0 0 1 4-4Z" fill="#E9C46A" />
        <path d="M21 3v14" stroke="#080A10" strokeWidth="1.4" strokeDasharray="1.6 2" />
        <circle cx="10" cy="10" r="3.2" fill="#080A10" />
      </svg>
      {!compact && <span style={{ fontWeight: 620, letterSpacing: "-.03em", fontSize: "1.0625rem" }}>PremiaClub</span>}
    </Link>
  );
}
