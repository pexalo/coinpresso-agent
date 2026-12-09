import Link from "next/link";
import { redirect } from "next/navigation";
import { EntityLogo, ModeBadge, PoweredBy, ThemeToggle } from "@/components/Brand";
import { clientModules, hasModule, tenantRef, visibleClients } from "@/lib/clients";
import { store as leadStore } from "@/lib/leads/store";
import { budgetStatus } from "@/lib/leads/spend";
import { localDay, localStamp } from "@/lib/leads/time";
import { isAdmin } from "@/lib/portal-session";

export const dynamic = "force-dynamic";

/**
 * Pexalo HQ — the client list. Every client owns a workspace; what is inside it
 * is decided by the modules on their record, not by a shared template.
 *
 * On a single-tenant deployment a client never sees this page at all: they are
 * sent straight into their own workspace, because the roster is Pexalo's
 * commercial information, not theirs.
 */
export default async function HqPage() {
  const admin = await isAdmin();
  const only = tenantRef();
  if (!admin && only) redirect(`/client/${only}`);

  const clients = visibleClients(admin);

  return (
    <>
    <div
      className="max-w-[1240px] mx-auto px-5 md:px-8 pb-12 space-y-6"
      style={{ paddingTop: "var(--top-gap)" }}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Home</h1>
        <p className="text-[var(--ink-3)] text-sm mt-1 max-w-2xl">
          Every workspace and tool in one place — pick one to open it.
        </p>
        </div>
        <div className="flex items-center gap-3">
          <ModeBadge />
          <ThemeToggle />
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        {clients.map((c) => {
          const mods = clientModules(c);
          const built = mods.filter((m) => m.built).length;
          return (
            <Link
              key={c.ref}
              href={`/client/${c.ref}`}
              className="card p-5 hover:border-[var(--accent)]/50 transition-colors block"
            >
              <div className="flex items-center gap-2.5 mb-1">
                <EntityLogo
                  name={c.name}
                  logo={c.logo}
                  accent={c.accent}
                  size={22}
                />
                {!(c.logo && c.logoIncludesName) && (
                  <h2 className="font-bold text-sm">{c.name}</h2>
                )}
                <span className="ml-auto text-[10px] text-[var(--ink-4)] font-mono">
                  /{c.ref}
                </span>
              </div>
              <p className="text-[12px] text-[var(--ink-2)]">{c.engagement}</p>

              {c.campaigns.length > 0 && (
                <p className="text-[11px] text-[var(--ink-3)] mt-2">
                  {c.campaigns.length} campaign
                  {c.campaigns.length === 1 ? "" : "s"} ·{" "}
                  {c.campaigns.map((x) => `${x.name} ${x.ticker}`).join(", ")}
                </p>
              )}

              <div className="flex flex-wrap gap-1.5 mt-3.5">
                {mods.map((m) => (
                  <span
                    key={m.id}
                    className={`text-[10px] px-2 py-0.5 rounded-full border ${
                      m.built
                        ? "bg-[var(--accent)]/10 border-[var(--accent)]/30 text-[var(--accent)]"
                        : "bg-[var(--bg)] border-[var(--line)] text-[var(--ink-4)]"
                    }`}
                  >
                    {m.name}
                  </span>
                ))}
              </div>

              <p className="text-[10.5px] text-[var(--ink-4)] mt-3">
                {built} of {mods.length} modules built in this prototype
              </p>
            </Link>
          );
        })}

        {/* Lead Generator gets its own box: it is Coinpresso's own sales tool,
            used daily by a different person (Liam) than the PR and blog work. */}
        {clients
          .filter((c) => hasModule(c, "lead-gen"))
          .map((c) => {
            const leads = leadStore.leads();
            const today = localDay();
            const todayCount = leads.filter((l) => (l.day ?? localDay(l.createdAt)) === today).length;
            const unrated = leads.filter((l) => !l.feedback).length;
            const last = leadStore.runs().find((r) => !r.mock) ?? leadStore.runs()[0];
            const b = budgetStatus();
            const pct = Math.min(100, (b.spentMonth / Math.max(0.01, b.settings.monthlyBudgetUsd)) * 100);
            return (
              <Link
                key={`${c.ref}-lead-gen`}
                href={`/client/${c.ref}/lead-gen`}
                className="card p-5 hover:border-[var(--accent)]/50 transition-colors block"
              >
                <div className="flex items-center gap-2.5 mb-1">
                  <EntityLogo name={c.name} logo={c.logo} accent={c.accent} size={22} />
                  <h2 className="font-bold text-sm">Lead Generator</h2>
                  <span className="ml-auto text-[10px] text-[var(--ink-4)] font-mono">/{c.ref}/lead-gen</span>
                </div>
                <p className="text-[12px] text-[var(--ink-2)]">
                  Daily crypto prospects for {c.name} — researched, scored and written to the sales tracker.
                </p>
                <div className="grid grid-cols-3 gap-3 mt-3.5">
                  <div>
                    <div className="text-lg font-extrabold tabular-nums">{todayCount}</div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">leads today</div>
                  </div>
                  <div>
                    <div className="text-lg font-extrabold tabular-nums">{unrated}</div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">to rate</div>
                  </div>
                  <div>
                    <div className="text-lg font-extrabold tabular-nums">${b.spentMonth.toFixed(0)}</div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">of ${b.settings.monthlyBudgetUsd.toFixed(0)} this month</div>
                  </div>
                </div>
                <div className="h-1 rounded-full bg-[var(--surface-2)] overflow-hidden mt-3">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct.toFixed(1)}%`, background: pct >= 100 ? "var(--danger)" : pct >= b.settings.alertPct ? "var(--warning)" : "var(--accent)" }}
                  />
                </div>
                <p className={`text-[10.5px] mt-3 ${last?.status === "failed" ? "text-[var(--danger)]" : "text-[var(--ink-4)]"}`}>
                  {b.settings.paused
                    ? "Paused — no paid calls"
                    : last
                      ? `Last run ${localStamp(last.startedAt)} · ${last.status} · ${last.counts.written} leads`
                      : "No runs yet"}
                </p>
              </Link>
            );
          })}
      </div>

      {/* The design note that used to sit here compared Coinpresso against a
          second client to make its point. With one client on this deployment
          the comparison is gone and the note read as a lecture, so it went. */}
    </div>
    <PoweredBy />
    </>
  );
}
