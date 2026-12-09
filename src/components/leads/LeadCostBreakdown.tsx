import { leadCostsForMonth } from "@/lib/leads/spend";
import { localMonth } from "@/lib/leads/time";

const usd = (n: number) => `$${n.toFixed(2)}`;

type Payer = "pexalo" | "coinpresso";
const ROWS: { key: string[]; label: string; provider: string; payer: Payer; note: string }[] = [
  { key: ["research"], label: "Claude — research", provider: "Anthropic", payer: "pexalo", note: "decision-maker, contacts, opener, score" },
  { key: ["triage"], label: "Claude — triage", provider: "Anthropic", payer: "pexalo", note: "first pass over every signal" },
  { key: ["web_search"], label: "Web search", provider: "Anthropic", payer: "pexalo", note: "up to 3 searches per lead" },
  { key: ["x_posts"], label: "X — posts read", provider: "X", payer: "coinpresso", note: "$0.005 per post" },
  { key: ["x_users", "x_users_expanded", "check"], label: "X — profiles", provider: "X", payer: "coinpresso", note: "$0.01 per profile" },
  { key: ["unknown"], label: "Earlier (not split)", provider: "—", payer: "pexalo", note: "" },
];

/**
 * Lead Generator's API cost for a month, line by line, with who pays each line.
 * Anthropic (Claude + web search) is on Pexalo's account and re-billed to Coinpresso;
 * X is charged straight to Coinpresso's card on the X developer account.
 */
export default function LeadCostBreakdown({
  month = localMonth(),
  markupPct = 0,
  showMarkup = false,
  href,
}: {
  month?: string;
  markupPct?: number;
  showMarkup?: boolean;
  href?: string;
}) {
  const { byLine } = leadCostsForMonth(month);
  const rows = ROWS.map((r) => ({ ...r, usd: r.key.reduce((a, k) => a + (byLine[k] ?? 0), 0) })).filter(
    (r) => r.usd > 0 || r.key[0] !== "unknown",
  );
  const pexalo = rows.filter((r) => r.payer === "pexalo").reduce((a, r) => a + r.usd, 0);
  const coinpresso = rows.filter((r) => r.payer === "coinpresso").reduce((a, r) => a + r.usd, 0);
  const total = pexalo + coinpresso;
  const tag = (p: Payer) =>
    p === "pexalo" ? (
      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--accent)]/12 border border-[var(--accent)]/30 text-[var(--accent)] whitespace-nowrap">Pexalo → billed to Coinpresso</span>
    ) : (
      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--success)]/10 border border-[var(--success)]/30 text-[var(--success)] whitespace-nowrap">Coinpresso pays X direct</span>
    );

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-4 border-b border-[var(--line)] flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold text-sm">Lead Generator — API cost · {month}</h2>
        {href && <a className="text-[12px] font-semibold text-[var(--accent)]" href={href}>Budget &amp; limits →</a>}
      </div>
      <div className="grid grid-cols-3 divide-x divide-[var(--line)] border-b border-[var(--line)]">
        <div className="p-4">
          <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">Total</div>
          <div className="text-xl font-extrabold tabular-nums mt-1">{usd(total)}</div>
        </div>
        <div className="p-4">
          <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">Bill Coinpresso (Anthropic)</div>
          <div className="text-xl font-extrabold tabular-nums mt-1 text-[var(--accent)]">{usd(pexalo)}</div>
          {showMarkup && markupPct > 0 && (
            <div className="text-[11px] text-[var(--ink-3)] mt-0.5">+{markupPct}% = {usd(pexalo * (1 + markupPct / 100))}</div>
          )}
        </div>
        <div className="p-4">
          <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">Paid direct by Coinpresso (X)</div>
          <div className="text-xl font-extrabold tabular-nums mt-1 text-[var(--success)]">{usd(coinpresso)}</div>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--line)]">
              <th className="text-left font-medium px-5 py-2.5">Line</th>
              <th className="text-left font-medium px-3 py-2.5">Provider</th>
              <th className="text-right font-medium px-3 py-2.5">Cost</th>
              <th className="text-left font-medium px-5 py-2.5">Who pays</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="px-5 py-2.5">
                  {r.label}
                  {r.note && <div className="text-[10.5px] text-[var(--ink-4)]">{r.note}</div>}
                </td>
                <td className="px-3 py-2.5 text-[var(--ink-2)]">{r.provider}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{usd(r.usd)}</td>
                <td className="px-5 py-2.5">{tag(r.payer)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 text-[11px] text-[var(--ink-3)] border-t border-[var(--line)]">
        Anthropic lines are on the monthly statement below as “Lead Generator”. X is charged to Coinpresso&apos;s card at X and is not re-billed. Figures are the agent&apos;s own estimates from usage and list prices.
      </p>
    </div>
  );
}
