# Lead Generator (Coinpresso)

A module in the Coinpresso workspace: **coinpresso.pexalo.com → Coinpresso → Lead Generator**.
Every morning it finds crypto projects likely to need Web3 marketing (fresh raises, launches,
marketing hires, trending, people asking for help), researches the best ones and writes them to
Liam's sales tracker ("New Prospects" tab), with the decision-maker, contacts, rapport notes and an
opener. Liam's 👍/👎 and the Stage he sets in the sheet teach it what a good lead is.

Pages: **Leads** · **Runs** · **Budget** (hard monthly/daily limits, pacing, pause) · **Settings**
(leads per day, run time, X volume, sheet link, never-include list, connection status).

## Where things live

| | |
|---|---|
| Code | `src/lib/leads/*` (pipeline, sources, budget guard, sheet), `src/app/client/[ref]/lead-gen/*` (pages), `src/app/api/clients/[ref]/leads/[action]` (form actions) |
| Schedule | `src/instrumentation.ts` → `src/lib/leads/scheduler.ts`, in-process, production only. Catches up after a restart/redeploy the same day (until 22:00). |
| Data | `DATA_DIR/leads/` on the Railway volume (leads, runs, spend ledger, settings). Mock runs use `DATA_DIR/leads/mock/`. |
| Costs | Each run is also written to the workspace spend log as "Lead Generator", so it shows on **API costs**. |
| Login | The portal login — no separate passcode. |
| Alerts | The workspace's Telegram bot → internal chat (Settings page of the workspace). |

## Environment (Railway service variables)

Already set for the platform and reused: `ANTHROPIC_API_KEY` (or the Pexalo AI gateway), `GOOGLE_SERVICE_ACCOUNT_B64`, `DATA_DIR=/data`.

| Variable | Needed | Notes |
|---|---|---|
| `X_BEARER_TOKEN` | yes | X API pay-per-use. Set a monthly spend limit in the X developer console too. |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | optional | Free "script" app; Reddit blocks anonymous access. |
| `COINGECKO_DEMO_KEY` | optional | Fewer rate limits on trending coins. |
| `LEADS_SHEET_ID` | optional | Can be pasted on the Settings page instead. |
| `LEADS_MONTHLY_BUDGET_USD`, `LEADS_DAILY_BUDGET_USD` | optional | Starting values only — the Budget page overrides them. Defaults 200 / 8. |
| `LEADS_MODEL`, `LEADS_TRIAGE_MODEL` | optional | Default `claude-sonnet-5` / `claude-haiku-4-5`, priced via `LEADS_MODEL_PRICE_IN/OUT` (2/10) and `LEADS_TRIAGE_PRICE_IN/OUT` (1/5). |
| `LEADS_SCHEDULER` | optional | `0` turns the daily run off; `1` turns it on under `next dev`. |
| `LEADS_MOCK` | optional | `1` = fixtures only, no paid calls (local testing). |

The sales tracker must be a **Google Sheet** (not the .xlsm) shared, as Editor, with the service
account email shown on Lead Generator → Settings.

## Running locally

```bash
LEADS_MOCK=1 LEADS_SCHEDULER=0 npm run dev   # then open /client/coinpresso/lead-gen and click Run now
```
