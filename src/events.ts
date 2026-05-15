import type { Env } from './index';

interface EventRow {
  id: string;
  name: string;
  description: string | null;
  llm_notes: string | null;
  date: string;
  venue_name: string | null;
  venue_area: string | null;
  price: number;
  capacity: number;
  price_includes: string | null;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
let cache: { events: EventRow[]; fetchedAt: number } | null = null;

export async function getUpcomingEventsContext(env: Env): Promise<string> {
  const events = await loadEvents(env);
  if (events.length === 0) return 'NO UPCOMING EVENTS — nothing on the calendar right now.';

  const [next, ...rest] = events;
  const sections: string[] = [];

  sections.push(
    'NEXT EVENT (this is the implied referent for "this", "the event", "tell me more", "more info on this", "what is it about", etc. unless the user names a different event):',
    formatEventDetailed(next),
  );

  if (rest.length > 0) {
    sections.push(
      '',
      'OTHER UPCOMING EVENTS (only mention if the user asks for "what else", "full calendar", or names one specifically):',
      ...rest.slice(0, 10).map(formatEventBrief),
    );
  }

  return sections.join('\n');
}

async function loadEvents(env: Env): Promise<EventRow[]> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < CACHE_TTL_MS) return cache.events;

  const todayIso = new Date().toISOString();
  const url =
    `${env.SUPABASE_URL}/rest/v1/events` +
    `?select=id,name,description,llm_notes,date,venue_name,venue_area,price,capacity,price_includes` +
    `&is_published=eq.true` +
    `&date=gte.${encodeURIComponent(todayIso)}` +
    `&order=date.asc`;

  try {
    const res = await fetch(url, {
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      },
    });
    if (!res.ok) {
      console.error('[events] supabase fetch failed', res.status);
      return cache?.events ?? [];
    }
    const events = (await res.json()) as EventRow[];
    cache = { events, fetchedAt: now };
    return events;
  } catch (err) {
    console.error('[events] fetch error', err);
    return cache?.events ?? [];
  }
}

function formatEventDetailed(e: EventRow): string {
  const when = formatWhen(e.date);
  const venue = [e.venue_name, e.venue_area].filter(Boolean).join(', ') || 'Venue TBA';
  const priceStr = e.price === 0 ? 'Free' : `₹${e.price} per person${e.price_includes ? ` (includes ${e.price_includes})` : ''}`;
  const notes = e.llm_notes?.trim() || e.description?.trim() || '(no extra notes)';
  return [
    `  name: ${e.name}`,
    `  when: ${when}`,
    `  venue: ${venue}`,
    `  price: ${priceStr}`,
    `  notes: ${notes}`,
    `  register link (only share when user asks to register / says they're interested): boardgamecompany.in/register?event=${e.id}`,
  ].join('\n');
}

function formatEventBrief(e: EventRow): string {
  const when = formatWhen(e.date);
  const venue = [e.venue_name, e.venue_area].filter(Boolean).join(', ') || 'Venue TBA';
  return `  • ${e.name} — ${when} @ ${venue} (id: ${e.id})`;
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const time = d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  return `${date}, ${time}`;
}

