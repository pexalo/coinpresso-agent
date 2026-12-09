import { config } from "@/lib/leads/config";
import { budgetStatus } from "@/lib/leads/spend";
import { store } from "@/lib/leads/store";
import { daysInMonth } from "@/lib/leads/time";
import { PageHead, Saved, btnPrimary, input, label, usd } from "@/components/leads/LeadUi";
import { isAdmin } from "@/lib/portal-session";

const LINE_LABELS: Record<string, string> = {
  research: "Claude — research",
  triage: "Claude — triage",
  web_search: "Web search",
  x_posts: "X — posts read",
  x_users: "X — profile checks",
  x_users_expanded: "X — author profiles (with posts)",
  check: "Connection checks",
  unknown: "Earlier (not split)",
};

function Stat({ lbl, big, sub, pct, tone }: { lbl: string; big: React.ReactNode; sub: React.ReactNode; pct?: number; tone?: string }) {
  return (
    <div className="card p-4">
      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{lbl}</div>
      <div className="text-2xl font-extrabold tabular-nums mt-1">{big}</div>
      {pct !== undefined && (
        <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden mt-2">
          <div className="h-full rounded-full" style={{ width: `${pct.toFixed(1)}%`, background: tone ?? "var(--accent)" }} />
        </div>
      )}
      <div className="text-[11.5px] text-[var(--ink-3)] mt-1.5">{sub}</div>
    </div>
  );
}

export default async function BudgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams?: Promise<{ msg?: string }>;
}) {
  const { ref } = await params;
  const sp = (await searchParams) ?? {};
  const s = budgetStatus();
  const b = s.settings;
  const pct = (v: number, of: number) => Math.min(100, (v / Math.max(0.01, of)) * 100);
  const tone = (p: number) => (p >= 100 ? "var(--danger)" : p >= b.alertPct ? "var(--warning)" : "var(--accent)");
  const mPct = pct(s.spentMonth, b.monthlyBudgetUsd);
  const dPct = pct(s.spentToday, s.effectiveDailyCap);
  const runs = store.runs().filter((r) => !r.mock && r.status === "done" && r.costUsd > 0).slice(0, 7);
  const avgRun = runs.length ? runs.reduce((a, r) => a + r.costUsd, 0) / runs.length : undefined;
  const worstRun =
    config.reserve.triage * 6 +
    config.enrichPool * (config.reserve.research + 0.02) +
    config.xMaxPostsPerRun * (config.xPostPrice + (config.xBillExpandedUsers ? config.xUserPrice : 0));
  const lines = Object.entries(s.byLine).sort((a, z) => z[1] - a[1]);
  // markup shown to the Pexalo login only, same rule as the API costs page
  const admin = await isAdmin();
  const markupPct = Math.max(0, Number(process.env.BILLING_MARKUP_PCT ?? 10) || 0);

  // spend per day chart
  const n = daysInMonth(s.month);
  const byDay = new Map(s.byDay.map((d) => [Number(d.day.slice(8, 10)), d.total]));
  const cap = b.dailyBudgetUsd;
  const even = b.monthlyBudgetUsd / n;
  const max = Math.max(cap, even, ...byDay.values(), 0.01) * 1.12;

  return (
    <div className="space-y-4">
      <PageHead
        title="Budget"
        note="Hard limits for Lead Generator's paid calls — Claude, web search and X. Nothing billable runs past them. Also included in the workspace's API costs."
      />
      <Saved msg={sp.msg} />
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat lbl="This month" big={<>{usd(s.spentMonth)} <span className="text-sm font-normal text-[var(--ink-3)]">of {usd(b.monthlyBudgetUsd)}</span></>} pct={mPct} tone={tone(mPct)} sub={`${usd(s.monthRemaining)} left`} />
        <Stat
          lbl="Today"
          big={<>{usd(s.spentToday)} <span className="text-sm font-normal text-[var(--ink-3)]">of {usd(s.effectiveDailyCap)}</span></>}
          pct={dPct}
          tone={tone(dPct)}
          sub={b.pace && s.effectiveDailyCap < b.dailyBudgetUsd ? `paced down from ${usd(b.dailyBudgetUsd)} so the month lasts` : `daily cap ${usd(b.dailyBudgetUsd)}`}
        />
        <Stat lbl="Month projection" big={<span className={s.projectedMonth > b.monthlyBudgetUsd ? "text-[var(--danger)]" : ""}>{usd(s.projectedMonth)}</span>} sub={`at this month's average so far — the cap stops it at ${usd(b.monthlyBudgetUsd)}`} />
        <Stat lbl="Per run" big={avgRun !== undefined ? usd(avgRun) : "—"} sub={`${avgRun !== undefined ? `average of last ${runs.length} runs` : "no live runs yet"} · worst case ${usd(worstRun)}`} />
      </div>

      {(() => {
        const claude = (s.byLine.research ?? 0) + (s.byLine.triage ?? 0);
        const search = s.byLine.web_search ?? 0;
        const x = (s.byLine.x_posts ?? 0) + (s.byLine.x_users ?? 0) + (s.byLine.x_users_expanded ?? 0) + (s.byLine.check ?? 0);
        const billed = claude + search;
        return (
          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--line)] flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-bold text-sm">Billing — {s.month}</h2>
              <a className="text-[12px] font-semibold text-[var(--accent)]" href={`/client/${ref}/costs`}>Monthly statement on API costs →</a>
            </div>
            <table className="w-full text-[12px]">
              <tbody className="divide-y divide-[var(--line)]">
                <tr><td className="px-5 py-2.5">Claude — research &amp; triage</td><td className="px-5 py-2.5 text-right tabular-nums">{usd(claude)}</td><td className="px-5 py-2.5 text-[var(--ink-3)]">billed by Pexalo</td></tr>
                <tr><td className="px-5 py-2.5">Web search (via Claude)</td><td className="px-5 py-2.5 text-right tabular-nums">{usd(search)}</td><td className="px-5 py-2.5 text-[var(--ink-3)]">billed by Pexalo</td></tr>
                <tr className="font-semibold"><td className="px-5 py-2.5">To bill Coinpresso{admin && markupPct ? ` (+${markupPct}% = ${usd(billed * (1 + markupPct / 100))})` : ""}</td><td className="px-5 py-2.5 text-right tabular-nums">{usd(billed)}</td><td className="px-5 py-2.5 text-[var(--ink-3)] font-normal">on the monthly statement as “Lead Generator”</td></tr>
                <tr><td className="px-5 py-2.5">X API — posts &amp; profiles</td><td className="px-5 py-2.5 text-right tabular-nums">{usd(x)}</td><td className="px-5 py-2.5 text-[var(--ink-3)]">paid direct on Coinpresso&apos;s card at X — not re-billed</td></tr>
              </tbody>
            </table>
          </div>
        );
      })()}

      <div className="card p-5">
        <h2 className="font-bold text-sm mb-4">Limits</h2>
        <form method="post" action={`/api/clients/${ref}/leads/budget`} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          <label className={label}>Monthly budget (USD)<input className={input} type="number" name="monthlyBudgetUsd" min={0} max={5000} step={1} defaultValue={b.monthlyBudgetUsd} required /></label>
          <label className={label}>Daily cap (USD)<input className={input} type="number" name="dailyBudgetUsd" min={0} max={500} step={0.5} defaultValue={b.dailyBudgetUsd} required /></label>
          <label className={label}>Alert at (% of month)<input className={input} type="number" name="alertPct" min={10} max={100} step={5} defaultValue={b.alertPct} />
            <span className="normal-case tracking-normal text-[11px] text-[var(--ink-4)]">Telegram message to the internal chat, and again at 100%</span></label>
          <label className="flex items-start gap-2 text-[12.5px] text-[var(--ink-2)]">
            <input type="checkbox" name="pace" value="1" defaultChecked={b.pace} className="mt-0.5" />
            <span><b>Pace spending</b><br /><span className="text-[var(--ink-3)]">today&apos;s cap = the lower of the daily cap and month left ÷ days left</span></span>
          </label>
          <label className="flex items-start gap-2 text-[12.5px] text-[var(--ink-2)]">
            <input type="checkbox" name="paused" value="1" defaultChecked={b.paused} className="mt-0.5" />
            <span><b>Pause all paid calls</b><br /><span className="text-[var(--ink-3)]">kill switch — nothing billable runs</span></span>
          </label>
          <div><button className={btnPrimary}>Save limits</button></div>
        </form>
        <p className="text-[11.5px] text-[var(--ink-3)] leading-relaxed mt-4">
          How the cap holds: before every paid call the agent sets aside a worst-case amount (research {usd(config.reserve.research)}, triage {usd(config.reserve.triage)}, X ${config.xPostPrice.toFixed(3)}/post) and skips the call if that could take today or the month past its limit. A single call can only overshoot if it costs more than its reserve — a few cents at most. Limits reset at midnight {config.timezone} and on the 1st.
        </p>
      </div>

      <div className="card p-5">
        <h2 className="font-bold text-sm mb-3">Spend per day — {s.month}</h2>
        <div className="flex items-end gap-[3px] h-40 relative">
          <div className="absolute left-0 right-0 border-t border-dashed border-[var(--danger)]/70" style={{ bottom: `${(cap / max) * 100}%` }}>
            <span className="absolute right-0 -top-4 text-[10px] text-[var(--danger)]">daily cap {usd(cap)}</span>
          </div>
          <div className="absolute left-0 right-0 border-t border-dotted border-[var(--ink-4)]" style={{ bottom: `${(even / max) * 100}%` }}>
            <span className="absolute right-0 top-0.5 text-[10px] text-[var(--ink-4)]">even pace {usd(even)}/day</span>
          </div>
          {Array.from({ length: n }, (_, i) => {
            const v = byDay.get(i + 1) ?? 0;
            return (
              <div key={i} className="flex-1 h-full flex items-end" title={`Day ${i + 1}: ${usd(v)}`}>
                <div className="w-full rounded-t" style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0, background: v > cap ? "var(--danger)" : "var(--accent)" }} />
              </div>
            );
          })}
        </div>
        <div className="flex justify-between text-[10px] text-[var(--ink-4)] mt-1"><span>1</span><span>{n}</span></div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--line)]"><h2 className="font-bold text-sm">Where it went this month</h2></div>
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--line)]">
              <th className="text-left font-medium px-5 py-2.5">Line</th>
              <th className="text-right font-medium px-5 py-2.5">Spent</th>
              <th className="text-right font-medium px-5 py-2.5">Share</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {lines.length === 0 && <tr><td colSpan={3} className="px-5 py-6 text-[var(--ink-3)]">Nothing spent yet this month.</td></tr>}
            {lines.map(([k, v]) => (
              <tr key={k}>
                <td className="px-5 py-2.5">{LINE_LABELS[k] ?? k}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">{usd(v)}</td>
                <td className="px-5 py-2.5 text-right tabular-nums text-[var(--ink-3)]">{((v / Math.max(0.0001, s.spentMonth)) * 100).toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-5 py-3 text-[11px] text-[var(--ink-3)] border-t border-[var(--line)]">
          The agent&apos;s own estimates from token counts and list prices. Compare with the Anthropic console and the X developer console after the first week, and keep a matching spend limit in both as a second safety net.
        </p>
      </div>
    </div>
  );
}
