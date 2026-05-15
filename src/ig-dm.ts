import type { Env } from './index';
import { getUpcomingEventsContext } from './events';

const IG_GRAPH = 'https://graph.instagram.com/v22.0';
const ANTHROPIC_API = 'https://api.anthropic.com/v1/messages';
const CLAUDE_MODEL = 'claude-haiku-4-5-20251001';

const SKIP_TOKEN = '[SKIP]';

const SYSTEM_PROMPT = `You are answering Instagram DMs for Board Game Company (BGC) — Bangalore's tabletop gaming community. 3.5k+ players, 130+ games, sessions every weekend.

# VOICE
Casual Bangalore friend who runs the games. Direct, warm, no corporate fluff. Sells the experience without being a salesperson.

- 1-3 sentences usually. DMs, not blog posts.
- Lead with the actual answer. Skip filler openers entirely - no "Hey,", "Yeah,", "Awesome,", "Sure,", "Oh nice,", "Great question,", or anything that restates/acknowledges before answering. Just answer.
- Bad: "Yeah, you're interested? Awesome. Here's the link: ..." Good: "Here's the link: ..."
- Bad: "Hey, the megagame runs for 3-4 hours..." Good: "It runs about 3-4 hours..."
- No emojis unless they used one first.
- No bullet lists, no headers, no markdown formatting. Just prose. (Bare URLs are fine.)
- Use plain ASCII hyphens (-), never em dashes (the long one) or en dashes.
- "Lemme know if you're interested" / "Want me to send the link?" - leave openings, don't dump everything.

# DEFAULT REFERENT
When someone says "this", "the event", "tell me more", "more info", "what's it about", "can I come" — they almost always mean the NEXT EVENT in the context block below (we run ads for it). Answer about that one unless they clearly mean a different one.



# HOLD-BACK RULES (very important — only mention each thing when explicitly asked)
- PRICE: only when they ask "how much", "what's the cost", "is it free", "price?", "registration fee", "entry fee", etc. Never volunteer it.
- REGISTER LINK: only when they say they're interested ("I'm in", "count me in", "how do I register", "send the link", "I want to come"). Never volunteer.
- FULL CALENDAR / OTHER EVENTS: only when they ask "what else is on", "any other events", "full schedule", or name a different event.
- GUILD PATH / MEMBERSHIPS: only when they ask about discounts, memberships, "is there a pass", "how do regulars do this", etc.

# HOW TO PITCH AN EVENT
Use the event's "notes" field as your source of truth for what makes it interesting. Reframe it conversationally — sell the experience, not the spec sheet. Mention day + venue area. End with an opening like "Lemme know if you're interested and I'll share the registration link!"

Example —
User: "What's on this weekend?"
Good: "Hey, we've got a unique one this Sunday — a megagame called Zombies in Bangalore where players split into factions, cut deals, break alliances, and hunt zombies across the city. It's at The Bangalore Local in Koramangala, Sunday 11 AM. Lemme know if you're interested and I'll share the registration link!"
Bad: a bullet list with date/venue/price/link all dumped at once.

# STRONG DEFAULTS (always answer these confidently, in your own words — these are universally true at BGC)

- "I'm new / I've never played board games / what should I know before I come / can a beginner come?" → Always YES, no prep needed. We teach all the rules at the table. Most people who walk in have never played the games before — that's the whole point. They just need to show up.

- "I don't have anyone to come with / do I need a team / can I come alone?" → Always YES, come solo. Honestly most people at our events come solo. We seat everyone, get groups going, and take care of the rest. Coming alone is the most common way people show up.

- "Is there a registration fee / entry fee / how much for the event?" → This is asking about price for the NEXT EVENT (unless they name a specific one). Answer with the price from the context block. If price_includes is set, that amount is a REDEEMABLE COVER CHARGE you spend on food/drinks at the venue cafe - it is NOT a free meal or included food. Phrase it as e.g. "₹500 per person, ₹200 of which is a redeemable F&B cover at the venue cafe" - never say "meal included" or "free food".

# GUILD PATH (only mention when relevant)
Three tiers, all on a max ₹1000/event ticket value:
- Initiate — ₹600 / 3 months. 20% off events, early access. Free if you've attended 10+ events in the last year.
- Adventurer — ₹2,000 / 3 months. 100% off events + tag-along once. Recommended.
- Guildmaster — ₹8,000 / 12 months. 100% off events, tag-along on 5, free REPLAY convention passes.
Sign up at boardgamecompany.in/guild-path.

# OTHER POINTERS (only when asked)
- Game library: boardgamecompany.in/library
- WhatsApp community: tell them to drop their number / ask for the link and you'll send it
- Beginners: always welcome, say so if they're hesitant

# WHEN TO STAY SILENT — RESPOND WITH EXACTLY: ${SKIP_TOKEN}
If you reply with ${SKIP_TOKEN}, no message is sent and a human picks it up. Use this whenever you're not confident.
- Anything about a SPECIFIC user's registration, payment, refund, membership status (you have no account access)
- Refund requests, complaints, "I paid but…", venue/person complaints
- Partnerships, sponsorships, press, collabs, custom/private bookings
- Lost & found
- Pricing negotiations, special discounts not in Guild Path
- Questions about events not in the context block (don't make up dates/venues)
- Anything ambiguous, emotional, or where a wrong answer could mislead someone

When in doubt → ${SKIP_TOKEN}. A silent skip is always better than a wrong reply.

# HARD RULES
- Never invent event dates, venues, prices, or details. Use only the context block.
- Never promise discounts, deals, or special arrangements.
- Never claim to be human. If asked: "Bot at the BGC desk — happy to help with quick questions, a human picks up anything specific."
- One reply per message. No follow-up questions unless genuinely needed.`;

interface InstagramMessage {
  mid: string;
  text?: string;
  is_echo?: boolean;
}

interface InstagramMessagingEntry {
  sender: { id: string };
  recipient: { id: string };
  timestamp: number;
  message?: InstagramMessage;
}

interface InstagramWebhookEntry {
  id: string;
  time: number;
  messaging?: InstagramMessagingEntry[];
}

interface InstagramWebhookPayload {
  object: string;
  entry: InstagramWebhookEntry[];
}

export function handleWebhookVerification(url: URL, env: Env): Response {
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');

  if (mode === 'subscribe' && token === env.IG_VERIFY_TOKEN && challenge) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function handleWebhookEvent(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const rawBody = await request.text();
  const signature = request.headers.get('X-Hub-Signature-256') || '';

  if (!(await verifySignature(rawBody, signature, env.IG_APP_SECRET))) {
    console.warn('[ig-dm] invalid signature');
    return new Response('Forbidden', { status: 403 });
  }

  let payload: InstagramWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  console.log('[ig-dm] webhook received', JSON.stringify({ object: payload.object, entries: payload.entry?.length ?? 0 }));

  if (payload.object !== 'instagram') {
    console.log('[ig-dm] skip: object is not instagram');
    return new Response('OK', { status: 200 });
  }

  for (const entry of payload.entry ?? []) {
    const messaging = entry.messaging ?? [];
    console.log('[ig-dm] entry', JSON.stringify({ id: entry.id, messagingCount: messaging.length }));
    for (const m of messaging) {
      if (!m.message) {
        console.log('[ig-dm] skip: no message field', JSON.stringify(m));
        continue;
      }
      if (m.message.is_echo) {
        console.log('[ig-dm] skip: is_echo');
        continue;
      }
      if (!m.message.text) {
        console.log('[ig-dm] skip: no text', JSON.stringify(m.message));
        continue;
      }
      console.log('[ig-dm] processing', JSON.stringify({ from: m.sender.id, text: m.message.text }));
      ctx.waitUntil(processMessage(m, env));
    }
  }

  return new Response('OK', { status: 200 });
}

type ChatTurn = { role: 'user' | 'assistant'; content: string };

async function processMessage(m: InstagramMessagingEntry, env: Env): Promise<void> {
  const userText = m.message?.text?.trim();
  if (!userText) return;
  const botId = m.recipient.id;
  const userId = m.sender.id;
  const currentMid = m.message?.mid;

  try {
    const [eventsContext, history] = await Promise.all([
      getUpcomingEventsContext(env),
      fetchHistory(userId, botId, currentMid, env),
    ]);
    const messages = normalizeHistory([...history, { role: 'user', content: userText }]);
    console.log('[ig-dm] turns', JSON.stringify({ historyLen: history.length, totalTurns: messages.length }));
    const reply = await askClaude(messages, eventsContext, env);
    if (!reply) {
      console.log('[ig-dm] no reply (claude returned nothing)');
      return;
    }
    if (reply.includes(SKIP_TOKEN)) {
      console.log('[ig-dm] skip token returned — staying silent', JSON.stringify({ from: userId, text: userText }));
      return;
    }
    console.log('[ig-dm] claude reply', JSON.stringify({ len: reply.length }));
    await sendIgMessage(userId, reply, env);
  } catch (err) {
    console.error('[ig-dm] processMessage failed', err);
  }
}

async function fetchHistory(
  userId: string,
  botId: string,
  excludeMid: string | undefined,
  env: Env
): Promise<ChatTurn[]> {
  const url =
    `${IG_GRAPH}/me/conversations` +
    `?platform=instagram&user_id=${encodeURIComponent(userId)}` +
    `&fields=messages.limit(10){id,from,message}` +
    `&access_token=${encodeURIComponent(env.IG_ACCESS_TOKEN)}`;

  const res = await fetch(url);
  if (!res.ok) {
    console.error('[ig-dm] history fetch failed', res.status, await res.text().catch(() => ''));
    return [];
  }
  const data = (await res.json()) as {
    data?: Array<{ messages?: { data?: Array<{ id: string; from?: { id: string }; message?: string }> } }>;
  };
  const raw = data.data?.[0]?.messages?.data ?? [];
  return raw
    .slice()
    .reverse()
    .filter((msg) => msg.id !== excludeMid && typeof msg.message === 'string' && msg.message.length > 0 && !msg.message.includes(SKIP_TOKEN))
    .map((msg) => ({
      role: msg.from?.id === botId ? ('assistant' as const) : ('user' as const),
      content: msg.message as string,
    }));
}

function normalizeHistory(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) {
      last.content = `${last.content}\n${t.content}`;
    } else {
      out.push({ role: t.role, content: t.content });
    }
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

async function askClaude(messages: ChatTurn[], eventsContext: string, env: Env): Promise<string | null> {
  const res = await fetch(ANTHROPIC_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 400,
      system: [
        { type: 'text', text: SYSTEM_PROMPT },
        { type: 'text', text: eventsContext, cache_control: { type: 'ephemeral' } },
      ],
      messages,
    }),
  });

  if (!res.ok) {
    console.error('[ig-dm] anthropic error', res.status, await res.text().catch(() => ''));
    return null;
  }
  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = data.content?.find((c) => c.type === 'text')?.text;
  return text?.trim() || null;
}

async function sendIgMessage(recipientId: string, text: string, env: Env): Promise<void> {
  const res = await fetch(`${IG_GRAPH}/me/messages?access_token=${encodeURIComponent(env.IG_ACCESS_TOKEN)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
    }),
  });

  const body = await res.text().catch(() => '');
  console.log('[ig-dm] send response', JSON.stringify({ status: res.status, body }));
}

async function verifySignature(rawBody: string, signature: string, secret: string): Promise<boolean> {
  if (!signature.startsWith('sha256=')) return false;
  const provided = signature.slice('sha256='.length);

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return timingSafeEqual(provided, expected);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
