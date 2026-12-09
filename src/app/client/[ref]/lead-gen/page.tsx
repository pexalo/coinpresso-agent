import { isRunning } from "@/lib/leads/pipeline";
import { store } from "@/lib/leads/store";
import { localDay, localStamp } from "@/lib/leads/time";
import type { Lead } from "@/lib/leads/types";
import { PageHead, Saved, btnPrimary, btnGhost, input, usd } from "@/components/leads/LeadUi";
import { leadTelegram } from "@/lib/leads/alerts";

const leadDay = (l: Lead) => l.day ?? localDay(l.createdAt);
const ageDays = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400_000));
const ageLabel = (iso: string) => {
  const d = ageDays(iso);
  return d === 0 ? "today" : d === 1 ? "1 day old" : `${d} days old`;
};
const href = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);
const xHref = (h: string) => `https://x.com/${h.replace(/^@/, "").split(" ")[0]}`;
const tgHref = (h: string) => (h.startsWith("http") ? h : `https://t.me/${h.replace(/^@/, "")}`);

function A({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <a href={to} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline break-all">
      {children}
    </a>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <>
      <div className="text-[var(--ink-3)]">{k}</div>
      <div className="text-[var(--ink-2)] min-w-0">{children}</div>
    </>
  );
}

function LeadCard({ l, api, back }: { l: Lead; api: string; back: string }) {
  const v = l.feedback?.verdict;
  const project = [
    l.website && <A key="w" to={href(l.website)}>{l.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</A>,
    l.projectX && <A key="x" to={xHref(l.projectX)}>{l.projectX}</A>,
    l.projectEmail && <span key="e">{l.projectEmail}</span>,
    l.communityTelegram && <A key="t" to={tgHref(l.communityTelegram)}>Telegram</A>,
    l.discord && <A key="d" to={l.discord}>Discord</A>,
  ].filter(Boolean);
  return (
    <div id={l.id} className="card p-5 grid gap-4 md:grid-cols-[52px_1fr_220px]">
      <div className="text-center">
        <div className="text-2xl font-extrabold tabular-nums">{l.score}</div>
        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">score</div>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold text-[15px]">{l.project}</h2>
          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--accent)]/12 border border-[var(--accent)]/30 text-[var(--accent)]">{l.signal}</span>
          {l.stage && <span className="text-[10.5px] px-2 py-0.5 rounded-full border border-[var(--line)] text-[var(--ink-2)]">{l.stage}</span>}
          {l.signalDate && (
            <span className={`text-[10.5px] px-2 py-0.5 rounded-full border ${ageDays(l.signalDate) > 3 ? "border-[var(--warning)]/50 text-[var(--warning)]" : "border-[var(--line)] text-[var(--ink-3)]"}`}>
              news {localDay(l.signalDate)} · {ageLabel(l.signalDate)}
            </span>
          )}
          <span className="text-[11px] text-[var(--ink-4)]">{l.sheetRow ? `sheet row ${l.sheetRow}` : l.sheetPending ? "not in sheet yet" : ""}</span>
        </div>
        <p className="text-[12px] text-[var(--ink-3)] mt-1">{l.scoreReason}</p>
        <div className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1 text-[12.5px] mt-3">
          <Row k="Decision-maker">
            {l.decisionMaker ?? "—"}
            {l.decisionMakerRole && ` · ${l.decisionMakerRole}`}
            {l.dmX && (
              <>
                {" · "}
                <A to={xHref(l.dmX)}>{l.dmX}</A>
                {l.dmXVerified === false ? <span className="text-[var(--danger)]"> (unverified)</span> : l.dmXVerified ? <span className="text-[var(--success)]"> ✓</span> : null}
              </>
            )}
            {l.dmTelegram && (
              <>
                {" · TG "}
                <A to={tgHref(l.dmTelegram)}>{l.dmTelegram}</A>
              </>
            )}
            {l.dmEmail && ` · ${l.dmEmail}`}
          </Row>
          <Row k="Contact via">{l.contactMethod} — {l.nextAction}</Row>
          <Row k="Project">{project.length ? project.map((p, i) => <span key={i}>{i > 0 && " · "}{p}</span>) : "—"}</Row>
          <Row k="Most active">{l.mostActive || "—"}</Row>
          <Row k="Rapport">{l.rapport || "—"}</Row>
        </div>
        {l.opener && (
          <blockquote className="mt-3 px-3 py-2 rounded-lg bg-[var(--bg)] border-l-[3px] border-[var(--accent)] text-[12.5px] text-[var(--ink-2)]">{l.opener}</blockquote>
        )}
        <details className="mt-2 text-[12px]">
          <summary className="cursor-pointer text-[var(--ink-3)]">Sources ({l.sources.length + (l.redditThread ? 1 : 0)})</summary>
          <div className="mt-1 space-y-0.5">{[...l.sources, l.redditThread].filter(Boolean).map((s) => <div key={s}><A to={s!}>{s}</A></div>)}</div>
        </details>
      </div>
      <form method="post" action={`${api}/feedback`} className="space-y-2">
        <input type="hidden" name="id" value={l.id} />
        <input type="hidden" name="back" value={back} />
        <div className="flex gap-2">
          <button name="verdict" value="good" className={`${btnGhost} ${v === "good" ? "!border-[var(--success)] !text-[var(--success)]" : ""}`}>👍 Good</button>
          <button name="verdict" value="bad" className={`${btnGhost} ${v === "bad" ? "!border-[var(--danger)] !text-[var(--danger)]" : ""}`}>👎 Bad</button>
        </div>
        <input name="note" maxLength={300} placeholder="why? (teaches the agent)" defaultValue={l.feedback?.note ?? ""} className={input} />
      </form>
    </div>
  );
}

export default async function LeadsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams?: Promise<{ day?: string; f?: string; msg?: string }>;
}) {
  const { ref } = await params;
  const sp = (await searchParams) ?? {};
  const api = `/api/clients/${ref}/leads`;
  const all = store.leads();
  const days = [...new Set(all.map(leadDay))].sort().reverse();
  const day = sp.day ?? days[0] ?? "";
  const f = sp.f ?? "";
  let list = all.filter((l) => !day || leadDay(l) === day);
  if (f === "unrated") list = list.filter((l) => !l.feedback);
  if (f === "good") list = list.filter((l) => l.feedback?.verdict === "good");
  if (f === "bad") list = list.filter((l) => l.feedback?.verdict === "bad");
  list.sort((a, b) => b.score - a.score);
  const last = store.runs()[0];
  const back = `/client/${ref}/lead-gen?day=${encodeURIComponent(day)}${f ? `&f=${f}` : ""}`;

  return (
    <div className="space-y-4">
      <PageHead
        title="Leads"
        note="Projects that just raised, are launching, hiring marketing or asking for help — researched and written to Liam's sales tracker every morning. 👍 / 👎 with a few words teaches the agent what a good lead is."
      />
      <Saved msg={sp.msg} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form method="get" className="flex flex-wrap items-center gap-2">
          <select name="day" defaultValue={day} className={`${input} !w-auto`}>
            {days.map((d) => <option key={d}>{d}</option>)}
          </select>
          <select name="f" defaultValue={f} className={`${input} !w-auto`}>
            <option value="">All</option>
            <option value="unrated">Unrated</option>
            <option value="good">Good</option>
            <option value="bad">Bad</option>
          </select>
          <button className={btnGhost}>Show</button>
          <span className="text-[12px] text-[var(--ink-3)]">{list.length} leads</span>
        </form>
        {leadTelegram() && list.length > 0 && (
          <form method="post" action={`${api}/send-telegram`}>
            <input type="hidden" name="day" value={day} />
            <button className={btnGhost}>Send {day} to Telegram</button>
          </form>
        )}
        <form method="post" action={`${api}/run`} className="flex items-center gap-3">
          {last && (
            <span className="text-[11.5px] text-[var(--ink-3)]">
              Last run {localStamp(last.startedAt)} · {last.status} · {last.counts.written} leads · {usd(last.costUsd)}
            </span>
          )}
          {isRunning() ? <span className="text-[12px] text-[var(--ink-3)]">Run in progress — refresh in a few minutes</span> : <button className={btnPrimary}>Run now</button>}
        </form>
      </div>
      {list.length ? (
        list.map((l) => <LeadCard key={l.id} l={l} api={api} back={back} />)
      ) : (
        <div className="card p-6 text-[12.5px] text-[var(--ink-3)]">No leads yet. Click “Run now”, or wait for the daily run.</div>
      )}
    </div>
  );
}
