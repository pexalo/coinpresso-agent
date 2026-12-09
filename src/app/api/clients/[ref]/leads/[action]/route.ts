// ---------------------------------------------------------------------------
// Lead Generator form actions. Plain HTML forms post here and are redirected
// back (303) to the page they came from, so the module needs no client JS.
// The proxy has already checked the portal login before this runs.
// ---------------------------------------------------------------------------

import { NextResponse, type NextRequest } from "next/server";
import { getClient, hasModule } from "@/lib/clients";
import { config } from "@/lib/leads/config";
import { flushPendingToSheet, runPipeline, syncStages } from "@/lib/leads/pipeline";
import { applyAppSettings, cronToRunTime, resetAppSettings, saveAppSettings, sheetIdFrom, validTimezone } from "@/lib/leads/runtime";
import { store } from "@/lib/leads/store";
import { sendLeadDigest, sendLeadTelegram } from "@/lib/leads/alerts";
import { localDay } from "@/lib/leads/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reject form posts from other sites (on top of the SameSite login cookie). */
function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (origin === "null") return false;
  try {
    const host = new URL(origin).host;
    return host === req.headers.get("host") || host === req.headers.get("x-forwarded-host");
  } catch {
    return false;
  }
}

const num = (v: FormDataEntryValue | null, lo: number, hi: number) => {
  const x = Number(v);
  return v !== null && v !== "" && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : undefined;
};

export async function POST(req: NextRequest, { params }: { params: Promise<{ ref: string; action: string }> }) {
  const { ref, action } = await params;
  const client = getClient(ref);
  if (!client || !hasModule(client, "lead-gen") || ref !== config.clientRef) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (!sameOrigin(req)) return NextResponse.json({ error: "cross-site request blocked" }, { status: 403 });
  applyAppSettings();

  const base = `/client/${ref}/lead-gen`;
  // relative Location: correct behind Railway's proxy without knowing the public host
  const back = (path: string, q?: Record<string, string>, hash = "") => {
    const qs = new URLSearchParams(q ?? {}).toString();
    return new Response(null, { status: 303, headers: { location: `${path}${qs ? `${path.includes("?") ? "&" : "?"}${qs}` : ""}${hash}` } });
  };
  const form = await req.formData().catch(() => new FormData());

  switch (action) {
    case "run": {
      void runPipeline("manual").catch((e) => console.error("[lead-gen] manual run failed", e));
      return back(`${base}/runs`);
    }

    case "feedback": {
      const id = String(form.get("id") ?? "");
      const lead = store.leads().find((l) => l.id === id);
      const v = form.get("verdict");
      const verdict = v === "good" || v === "bad" ? v : lead?.feedback?.verdict;
      const note = String(form.get("note") ?? "").slice(0, 300) || undefined;
      if (lead && verdict) store.updateLead(id, { feedback: { verdict, note, at: new Date().toISOString() } });
      const ret = String(form.get("back") ?? "");
      // only ever bounce back inside this module
      const safe = ret.startsWith(`${base}?`) || ret === base ? ret : `${base}?day=${lead ? lead.day ?? localDay(lead.createdAt) : ""}`;
      return back(safe, undefined, `#${encodeURIComponent(id)}`);
    }

    case "budget": {
      const cur = store.budget();
      store.saveBudget({
        monthlyBudgetUsd: num(form.get("monthlyBudgetUsd"), 0, 5000) ?? cur.monthlyBudgetUsd,
        dailyBudgetUsd: num(form.get("dailyBudgetUsd"), 0, 500) ?? cur.dailyBudgetUsd,
        alertPct: num(form.get("alertPct"), 10, 100) ?? cur.alertPct,
        pace: form.get("pace") === "1",
        paused: form.get("paused") === "1",
      });
      return back(`${base}/budget`, { msg: "Limits saved." });
    }

    case "settings": {
      if (req.nextUrl.searchParams.get("reset") === "1") {
        resetAppSettings();
        return back(`${base}/settings`, { msg: "Back to the defaults." });
      }
      const sheetRaw = String(form.get("sheet") ?? "").trim();
      const sheetId = sheetRaw ? sheetIdFrom(sheetRaw) : "";
      if (sheetRaw && !sheetId) return back(`${base}/settings`, { err: "That doesn't look like a Google Sheets link." });
      const runTime = String(form.get("runTime") ?? "");
      const exclude = String(form.get("exclude") ?? "")
        .split(/\r?\n|,/)
        .map((x) => x.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 300);
      const dailyTarget = num(form.get("dailyTarget"), 1, 100);
      const enrichPool = num(form.get("enrichPool"), 1, 150);
      saveAppSettings({
        dailyTarget: dailyTarget && Math.round(dailyTarget),
        enrichPool: enrichPool && Math.round(Math.max(enrichPool, dailyTarget ?? 1)),
        xMaxPostsPerRun: num(form.get("xMaxPostsPerRun"), 0, 1000),
        runTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(runTime) ? runTime : undefined,
        exclude,
        sheetId: sheetId || undefined,
        timezone: validTimezone(String(form.get("timezone") ?? "")) ? String(form.get("timezone")) : undefined,
      });
      return back(`${base}/settings`, { msg: `Saved. Next run at ${cronToRunTime(config.schedule) ?? config.schedule} ${config.timezone}.` });
    }

    case "telegram": {
      const token = String(form.get("telegramBotToken") ?? "").trim();
      const chatId = String(form.get("telegramChatId") ?? "").trim();
      if (token && !/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) return back(`${base}/settings`, { err: "That bot token doesn't look right — copy it again from BotFather." });
      if (chatId && !/^-?\d{5,20}$/.test(chatId)) return back(`${base}/settings`, { err: "Chat ID should be a number like -5500689088." });
      if (form.get("clear") === "1") {
        saveAppSettings({ telegramBotToken: undefined, telegramChatId: undefined });
        return back(`${base}/settings`, { msg: "Telegram alerts turned off." });
      }
      // a blank token field keeps the saved one (it is never sent back to the page)
      saveAppSettings({ ...(token ? { telegramBotToken: token } : {}), telegramChatId: chatId || undefined });
      if (form.get("test") === "1") {
        const r = await sendLeadTelegram("✅ Lead Generator is connected. Daily lead summaries will arrive here.");
        return back(`${base}/settings`, r.ok ? { msg: "Saved — test message sent to the chat." } : { err: `Saved, but the test failed: ${r.detail}` });
      }
      return back(`${base}/settings`, { msg: "Telegram settings saved." });
    }

    case "send-telegram": {
      const day = String(form.get("day") ?? "");
      const list = store
        .leads()
        .filter((l) => (l.day ?? localDay(l.createdAt)) === day && l.score >= config.minScore)
        .sort((a, b) => b.score - a.score);
      const ret = `${base}?day=${encodeURIComponent(day)}`;
      if (!list.length) return back(ret, { msg: "No leads on that day to send." });
      const sheetUrl = config.sheet.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${config.sheet.spreadsheetId}/edit` : undefined;
      const r = await sendLeadDigest(list, `📋 ${list.length} leads — ${day}`, sheetUrl);
      return back(ret, r.ok ? { msg: `${r.detail} to the Lead Generator Telegram chat.` } : { msg: `Telegram failed: ${r.detail}` });
    }

    case "sync": {
      const f = await flushPendingToSheet();
      let n = 0;
      try {
        n = await syncStages();
      } catch (e: any) {
        return back(`${base}/settings`, { err: `Sync failed: ${e.message}` });
      }
      return back(`${base}/settings`, {
        msg: `Synced ${n} stage change(s)${f.written ? `, wrote ${f.written} pending lead(s)` : ""}${f.error ? ` — sheet write failed: ${f.error}` : ""}.`,
      });
    }

    default:
      return NextResponse.json({ error: "unknown action" }, { status: 404 });
  }
}
