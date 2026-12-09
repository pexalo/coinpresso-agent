import { config } from "@/lib/leads/config";
import { store } from "@/lib/leads/store";
import { localStamp } from "@/lib/leads/time";
import { PageHead, usd } from "@/components/leads/LeadUi";

export default async function RunsPage() {
  const runs = store.runs();
  return (
    <div className="space-y-4">
      <PageHead
        title="Runs"
        note={`One row per run, newest first (times in ${config.timezone}). The funnel shows signals found → projects → new to us → researched → written to the sheet.`}
      />
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-[var(--ink-3)] border-b border-[var(--line)]">
                <th className="text-left font-medium px-4 py-2.5">Started</th>
                <th className="text-left font-medium px-3 py-2.5">Trigger</th>
                <th className="text-left font-medium px-3 py-2.5">Status</th>
                <th className="text-left font-medium px-3 py-2.5">Funnel</th>
                <th className="text-right font-medium px-3 py-2.5">Cost</th>
                <th className="text-left font-medium px-4 py-2.5">Sources / issues</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {runs.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-[var(--ink-3)]">No runs yet.</td></tr>
              )}
              {runs.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-2.5 whitespace-nowrap">{localStamp(r.startedAt)}</td>
                  <td className="px-3 py-2.5">{r.trigger}{r.mock ? " (mock)" : ""}</td>
                  <td className={`px-3 py-2.5 font-semibold ${r.status === "failed" ? "text-[var(--danger)]" : r.status === "done" ? "text-[var(--success)]" : ""}`}>{r.status}</td>
                  <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                    {r.counts.signals} → {r.counts.candidates} → {r.counts.afterDedupe} → {r.counts.researched} → <b>{r.counts.written}</b>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <div className="font-semibold">{usd(r.costUsd)}</div>
                    <div className="text-[10.5px] text-[var(--ink-4)]">
                      {Object.entries(r.costBreakdown).map(([k, v]) => `${k} ${usd(v)}`).join(" · ")}
                    </div>
                    {r.budgetStop && <div className="text-[10.5px] text-[var(--danger)]">stopped: {r.budgetStop}</div>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(r.bySource).map(([k, v]) => (
                        <span key={k} className="text-[10.5px] px-2 py-0.5 rounded-full border border-[var(--line)] text-[var(--ink-2)]">{k} {v}</span>
                      ))}
                    </div>
                    {r.errors.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[var(--danger)]">{r.errors.length} issue(s)</summary>
                        {r.errors.map((e, i) => <div key={i} className="text-[var(--danger)] text-[11px]">{e}</div>)}
                      </details>
                    )}
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[var(--ink-3)]">log</summary>
                      <pre className="whitespace-pre-wrap text-[10.5px] text-[var(--ink-3)]">{r.log.join("\n")}</pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
