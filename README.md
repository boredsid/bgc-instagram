# bgc-instagram

Cloudflare Worker that auto-replies to Instagram DMs for Board Game Company using Claude.

## Architecture

```
IG DM → Meta webhook → this Worker → Claude API → reply via Graph API
```

- **Webhook URL (prod):** `https://bgc-instagram.<your-subdomain>.workers.dev/webhook`
- Meta IG account: `@boardgamecompany` (IG User ID `17841466013280921`)
- Meta App: "DM manager-IG" (App ID `912784161787685`)

## Files

- `src/index.ts` — fetch handler + router (`/webhook` GET verify, POST event)
- `src/ig-dm.ts` — Meta signature verification, payload parsing, Claude call, IG send
- `wrangler.toml` — worker config
- System prompt with brand voice + escalation rules lives at top of `ig-dm.ts`

## Setup

```bash
npm install
```

Set the four secrets:

```bash
npx wrangler secret put IG_VERIFY_TOKEN     # any random string you choose
npx wrangler secret put IG_APP_SECRET       # Meta App settings → Basic → App Secret
npx wrangler secret put IG_ACCESS_TOKEN     # the IGAA… token from API setup page
npx wrangler secret put ANTHROPIC_API_KEY   # sk-ant-… from console.anthropic.com
```

Deploy:

```bash
npm run deploy
```

Then in the Meta App Dashboard → Instagram → API setup with Instagram login → section 3 (Configure webhooks):
- **Callback URL:** `https://bgc-instagram.<your-subdomain>.workers.dev/webhook`
- **Verify token:** the same string you used for `IG_VERIFY_TOKEN`
- Click **Verify and save**
- Then in section 2, toggle **Webhook Subscription** to **On** for `boardgamecompany`

## Local dev

```bash
echo "IG_VERIFY_TOKEN=test\nIG_APP_SECRET=...\nIG_ACCESS_TOKEN=...\nANTHROPIC_API_KEY=sk-ant-..." > .dev.vars
npm run dev
```

## Logs

```bash
npm run tail
```

## Editing brand voice / answers

`SYSTEM_PROMPT` in `src/ig-dm.ts`. Redeploy to apply.
