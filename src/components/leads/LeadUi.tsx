import { budgetStatus } from "@/lib/leads/spend";
import { sheetConfigured } from "@/lib/leads/sheet";
import { store } from "@/lib/leads/store";

/** Shared bits for the Lead Generator pages. Server components only — no client JS needed. */

export const btnPrimary =
  "text-[12.5px] font-semibold px-4 py-2 rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] transition-colors";
export const btnGhost =
  "text-[12.5px] font-semibold px-3.5 py-2 rounded-lg border border-[var(--line)] text-[var(--ink-2)] hover:border-[var(--accent)]/50 hover:text-[var(--ink)] transition-colors";
export const btnDanger =
  "text-[12.5px] font-semibold px-3.5 py-2 rounded-lg border border-[var(--danger)]/50 text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-colors";
export const input =
  "w-full text-[13px] px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--line)] text-[var(--ink)] focus:border-[var(--accent)] outline-none";
export const label = "flex flex-col gap-1.5 text-[11px] uppercase tracking-wider text-[var(--ink-3)]";

export const usd = (n: number) => `$${n.toFixed(2)}`;

export function PageHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      {note && <p className="text-[var(--ink-3)] text-sm mt-1 max-w-3xl">{note}</p>}
    </div>
  );
}

export function Notice({ tone = "warning", children }: { tone?: "warning" | "danger" | "success"; children: React.ReactNode }) {
  const c = tone === "danger" ? "var(--danger)" : tone === "success" ? "var(--success)" : "var(--warning)";
  return (
    <div
      className="card px-4 py-3 text-[12.5px] text-[var(--ink-2)] mb-3"
      style={{ borderColor: `color-mix(in oklab, ${c} 55%, transparent)`, borderLeft: `3px solid ${c}` }}
    >
      {children}
    </div>
  );
}

/** Status strip shown on every Lead Generator page: paused, over budget, failed run, unsent rows. */
export function LeadStatus({ base }: { base: string }) {
  const s = budgetStatus();
  const last = store.runs()[0];
  const pending = store.leads().filter((l) => l.sheetPending).length;
  return (
    <>
      {s.settings.paused ? (
        <Notice>
          Paid calls are <b>paused</b> — runs won&apos;t spend anything. Turn back on in{" "}
          <a className="text-[var(--accent)]" href={`${base}/budget`}>Budget</a>.
        </Notice>
      ) : s.blockedReason ? (
        <Notice tone="danger">
          {s.blockedReason}. The next run can&apos;t spend until it resets or you raise it in{" "}
          <a className="text-[var(--accent)]" href={`${base}/budget`}>Budget</a>.
        </Notice>
      ) : null}
      {last?.status === "failed" && <Notice tone="danger">Last run failed: {last.errors.at(-1) ?? "see Runs"}</Notice>}
      {pending > 0 && sheetConfigured() && (
        <Notice>{pending} lead(s) haven&apos;t reached the sheet yet — they&apos;ll be retried on the next run.</Notice>
      )}
    </>
  );
}

export function Saved({ msg, err }: { msg?: string; err?: string }) {
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (msg) return <Notice tone="success">{msg}</Notice>;
  return null;
}
