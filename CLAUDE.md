# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Cloudflare Worker that auto-replies to Instagram DMs for Board Game Company (BGC). Receives Meta webhook events, fetches recent thread history + upcoming events, asks Claude (Haiku 4.5) for a reply, sends it back via the Instagram Graph API. There is no database in this repo — events are read from the main BGC site's Supabase project.

## Commands

```bash
npm install
npm run dev           # wrangler dev (local worker)
npm run deploy        # wrangler deploy
npm run tail          # wrangler tail — live production logs
npx wrangler secret put <NAME>   # set a secret (see Env below)
```

No build, lint, or test scripts — TypeScript is compiled by Wrangler at deploy time. `tsc` is not invoked directly.

## Architecture

Two-layer skip logic governs every webhook. Understand both before changing reply behavior:

1. **Pre-LLM (structural, latest message only)** — `handleWebhookEvent` in `src/ig-dm.ts` drops events where `payload.object !== 'instagram'`, `is_echo` is true (the bot's own sends echo back), or `message.text` is missing. These never reach Claude.
2. **Post-LLM (semantic, full thread)** — Claude sees the last ~10 turns of history plus the new message. If it returns the literal token `[SKIP]` (defined as `SKIP_TOKEN` in `src/ig-dm.ts`), `processMessage` suppresses the send and a human picks it up. The `WHEN TO STAY SILENT` section of `SYSTEM_PROMPT` lists the cases that must escalate (refunds, account-specific questions, partnerships, anything ambiguous).

Webhook returns `200 OK` immediately; `processMessage` runs via `ctx.waitUntil` so Meta doesn't retry.

### Request flow (`src/ig-dm.ts`)

`handleWebhookEvent` → `verifySignature` (HMAC-SHA256 of raw body against `IG_APP_SECRET`, constant-time compare) → structural skip filters → `processMessage` per message →
- `Promise.all([getUpcomingEventsContext, fetchHistory])`
- `normalizeHistory` merges consecutive same-role turns and drops leading assistant turns (Anthropic API requires the messages array to start with `user`)
- Prior `[SKIP]` replies are filtered out of history so the model doesn't see its own escalations
- `askClaude` posts to Anthropic with `system` as a two-part array: `SYSTEM_PROMPT` (static) + `eventsContext` (marked `cache_control: ephemeral` so the events block participates in prompt caching)
- `sendIgMessage` POSTs to `graph.instagram.com/v22.0/me/messages`

### Events context (`src/events.ts`)

Reads published, future-dated events from Supabase via PostgREST (`/rest/v1/events?is_published=eq.true&date=gte.<now>&order=date.asc`) using the anon key. In-memory cache with 5-minute TTL; on fetch failure it returns the stale cache rather than nothing. The first event is formatted as the "NEXT EVENT" — the system prompt instructs Claude to treat it as the implied referent for "this", "the event", "tell me more", etc.

### Brand voice / answers

All voice rules, hold-back rules (don't volunteer price/register link unsolicited), strong defaults, escalation list, and hard rules live in `SYSTEM_PROMPT` at the top of `src/ig-dm.ts`. Edit there and redeploy. The events block is appended at request time and is the only dynamic context Claude sees.

## Env / secrets

Defined on `Env` in `src/index.ts`. Set via `wrangler secret put` except `SUPABASE_URL` which is a plain `[vars]` entry in `wrangler.toml`:

- `IG_VERIFY_TOKEN` — arbitrary string, must match what's configured in the Meta webhook dashboard
- `IG_APP_SECRET` — Meta app secret, used for webhook signature verification
- `IG_ACCESS_TOKEN` — long-lived IG user token (`IGAA…`), used for both history fetch and message send
- `ANTHROPIC_API_KEY`
- `SUPABASE_ANON_KEY` — same anon key as the main BGC site
- `SUPABASE_URL` — set in `wrangler.toml`, not as a secret

## Routes

- `GET /webhook` — Meta verification handshake (`hub.mode=subscribe` + token check)
- `POST /webhook` — signed event delivery
- `GET /` and `GET /health` — liveness

## Gotchas

- Never bypass `verifySignature`. Webhook handlers without signature checks will accept spoofed events.
- The `is_echo` filter is what prevents the bot from replying to its own messages — don't remove it.
- History is fetched per request from the IG Graph API (no local store), so the cost of every reply scales with one extra Graph call. The `excludeMid` arg drops the just-arrived message from history so it isn't duplicated when appended.
- `cache_control: ephemeral` on the events block only helps if `SYSTEM_PROMPT` stays stable — editing the prompt invalidates the cache for ~5 min until the next event-context refresh re-warms it.
- Model is pinned to `claude-haiku-4-5-20251001` in `CLAUDE_MODEL`. Anthropic API version is pinned to `2023-06-01`.
