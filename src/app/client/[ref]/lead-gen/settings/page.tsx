import { canCallModels } from "@/lib/providers/routing";
import { alertsConfigured, leadTelegram } from "@/lib/leads/alerts";
import { config } from "@/lib/leads/config";
import { appSettings, cronToRunTime, TIMEZONES } from "@/lib/leads/runtime";
import { serviceAccountEmail, sheetConfigured } from "@/lib/leads/sheet";
import { PageHead, Saved, btnDanger, btnGhost, btnPrimary, input, label } from "@/components/leads/LeadUi";

function Status({ ok, yes = "set", no }: { ok: boolean; yes?: string; no: string }) {
  return <span className={ok ? "text-[var(--success)]" : "text-[var(--danger)]"}>{ok ? yes : no}</span>;
}

export default async function LeadSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams?: Promise<{ msg?: string; err?: string }>;
}) {
  const { ref } = await params;
  const sp = (await searchParams) ?? {};
  const api = `/api/clients/${ref}/leads`;
  const overridden = Object.keys(appSettings()).some((k) => !k.startsWith('telegram'));
  const sa = serviceAccountEmail();
  const tg = await alertsConfigured();
  const tgSaved = leadTelegram();
  const tgSettings = appSettings();
  const sheetUrl = config.sheet.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${config.sheet.spreadsheetId}/edit` : "";
  const rows: [string, React.ReactNode][] = [
    ["Mode", config.mock ? <b key="m">MOCK — fixtures only, no paid calls</b> : "live"],
    ["Models", `${config.model} (research) · ${config.triageModel} (triage)`],
    ["Anthropic", <Status key="a" ok={canCallModels().anthropic} no="not configured" yes="ready (same key / gateway as the rest of the workspace)" />],
    ["X API", <Status key="x" ok={!!config.xBearer} no="X_BEARER_TOKEN not set — X search off" />],
    ["Reddit", <Status key="r" ok={!!config.redditClientId} yes="OAuth app" no="not set — Reddit skipped (it blocks anonymous access)" />],
    ["Google service account", sa ? <span key="s">{sa} <span className="text-[var(--ink-3)]">— share the tracker with this address as Editor</span></span> : <Status key="s" ok={false} no="none (set GOOGLE_SERVICE_ACCOUNT_B64)" />],
    ["Sales tracker", sheetConfigured() ? <a key="t" className="text-[var(--accent)]" href={sheetUrl} target="_blank" rel="noreferrer">open sheet → tab “{config.sheet.tab}”</a> : <Status key="t" ok={false} no="not connected — leads stay here until it is" />],
    ["Telegram alerts", <Status key="g" ok={tg} yes="on — Lead Generator's own chat (below)" no="off — set the bot and chat below" />],
    ["Subreddits", config.subreddits.join(", ")],
  ];

  return (
    <div className="space-y-4">
      <PageHead title="Settings" note="Changes apply from the next run — no redeploy. API keys stay in the deployment's environment and never pass through the browser." />
      <Saved msg={sp.msg} err={sp.err} />

      <div className="card p-5">
        <h2 className="font-bold text-sm mb-4">Agent</h2>
        <form method="post" action={`${api}/settings`} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          <label className={label}>Leads per day<input className={input} type="number" name="dailyTarget" min={1} max={100} defaultValue={config.dailyTarget} required /></label>
          <label className={label}>Projects researched per run<input className={input} type="number" name="enrichPool" min={1} max={150} defaultValue={config.enrichPool} required />
            <span className="normal-case tracking-normal text-[11px] text-[var(--ink-4)]">the best “leads per day” are kept · ~$0.10–0.30 each</span></label>
          <label className={label}>Daily run time<input className={input} type="time" name="runTime" defaultValue={cronToRunTime(config.schedule) ?? "07:40"} required /></label>
          <label className={label}>Time zone
            <select className={input} name="timezone" defaultValue={config.timezone}>
              {(TIMEZONES.some(([z]) => z === config.timezone) ? TIMEZONES : [[config.timezone, config.timezone] as [string, string], ...TIMEZONES]).map(([z, l]) => (
                <option key={z} value={z}>{l}</option>
              ))}
            </select>
            <span className="normal-case tracking-normal text-[11px] text-[var(--ink-4)]">for the run time, “today” and the budget day/month</span></label>
          <label className={label}>X posts read per run<input className={input} type="number" name="xMaxPostsPerRun" min={0} max={1000} step={10} defaultValue={config.xMaxPostsPerRun} required />
            <span className="normal-case tracking-normal text-[11px] text-[var(--ink-4)]">$0.005 each · 0 turns X search off</span></label>
          <label className={`${label} sm:col-span-2 lg:col-span-4`}>Sales tracker — Google Sheet link
            <input className={input} name="sheet" placeholder="https://docs.google.com/spreadsheets/d/…/edit" defaultValue={sheetUrl} />
            <span className="normal-case tracking-normal text-[11px] text-[var(--ink-4)]">Must be a Google Sheet (not .xlsm) shared with the service account below as Editor. Leads go to the “{config.sheet.tab}” tab.</span></label>
          <label className={`${label} sm:col-span-2 lg:col-span-4`}>Never include — one name per line
            <textarea className={`${input} font-normal normal-case tracking-normal`} name="exclude" rows={5} defaultValue={config.exclude.join("\n")} /></label>
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
            <button className={btnPrimary}>Save settings</button>
            {overridden && <button formAction={`${api}/settings?reset=1`} className={btnDanger}>Reset to defaults</button>}
          </div>
        </form>
        <p className="text-[11.5px] text-[var(--ink-3)] mt-3">Budget limits are on the <a className="text-[var(--accent)]" href={`/client/${ref}/lead-gen/budget`}>Budget</a> page.</p>
      </div>

      <div className="card p-5">
        <h2 className="font-bold text-sm mb-1">Telegram alerts</h2>
        <p className="text-[11.5px] text-[var(--ink-3)] mb-4">
          Lead Generator&apos;s own bot and chat — separate from the blog / daily report chat in workspace Settings. After each run: how many leads, the top 3, cost; plus failures and budget warnings.
        </p>
        <form method="post" action={`${api}/telegram`} className="grid sm:grid-cols-2 gap-4 items-start" autoComplete="off">
          <label className={label}>Bot token
            <input className={input} type="password" name="telegramBotToken" placeholder={tgSaved ? `saved ••••${tgSaved.token.slice(-4)} — leave blank to keep` : "123456789:AA… from @BotFather"} />
          </label>
          <label className={label}>Chat ID
            <input className={input} name="telegramChatId" defaultValue={tgSettings.telegramChatId ?? ""} placeholder="-5500689088" />
            <span className="normal-case tracking-normal text-[11px] text-[var(--ink-4)]">the group&apos;s id from getUpdates, minus sign included</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button name="test" value="1" className={btnPrimary}>Save &amp; send test</button>
            <button className={btnGhost}>Save</button>
            {tgSaved && <button name="clear" value="1" className={btnDanger}>Turn off</button>}
          </div>
        </form>
      </div>

      <div className="card p-5">
        <h2 className="font-bold text-sm mb-3">Connections</h2>
        <div className="grid grid-cols-[180px_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <div className="text-[var(--ink-3)]">{k}</div>
              <div className="text-[var(--ink-2)] min-w-0">{v}</div>
            </div>
          ))}
        </div>
        <form method="post" action={`${api}/sync`} className="mt-4 flex items-center gap-3">
          <button className={btnGhost}>Sync stages + retry sheet writes</button>
          <span className="text-[11.5px] text-[var(--ink-3)]">pulls the Stage column back so “Responded / Call Booked” teach the agent</span>
        </form>
      </div>
    </div>
  );
}
