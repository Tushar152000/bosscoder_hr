import { NextRequest, NextResponse } from 'next/server';
import { appBaseUrl } from '@/lib/app-url';
import { syncEmployeeSheet } from '@/lib/sheets/employee-sheet';
import { alreadyPostedToday, awayCards, claimToday, isDayOff, istToday, postAwayCards } from '@/lib/leave-today';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PROJECT_SA_SUFFIX = '@bosscoderplatformindia.iam.gserviceaccount.com';

/**
 * Called each working morning by the "Leave today" GitHub Action: posts one card per
 * person on leave / working from home today to the HR Slack channel, saying whether
 * their leave is approved or still waiting for approval (src/lib/leave-today.ts).
 *
 * Auth: a Google-signed ID token (Authorization: Bearer …) for one of the project's
 * own service accounts, with this site as the audience — the Action mints it from the
 * deploy service account, so no extra secret is needed.
 *
 *   ?dryRun=1   return the cards that would be posted, without posting
 *   ?force=1    post even if today's cards already went out
 */
export async function POST(req: NextRequest) {
  if (!(await isTrustedCaller(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const dryRun = url.searchParams.get('dryRun') === '1';
  const force = url.searchParams.get('force') === '1';

  // Who is on leave changes daily, so refresh the founders' employee sheet too.
  if (!dryRun) await syncEmployeeSheet();

  const today = istToday();
  if (isDayOff(today)) return NextResponse.json({ ok: true, skipped: 'day off', today });
  if (!force && !dryRun && (await alreadyPostedToday())) {
    return NextResponse.json({ ok: true, skipped: 'already posted', today });
  }

  const cards = await awayCards(today);
  if (dryRun) return NextResponse.json({ ok: true, today, cards });
  if (!cards.length) return NextResponse.json({ ok: true, skipped: 'nobody away', today });
  // Several scheduled attempts run each morning — only the first one posts.
  if (!force && !(await claimToday())) return NextResponse.json({ ok: true, skipped: 'already posted', today });

  const posted = await postAwayCards(cards);
  return NextResponse.json({ ok: posted === cards.length, today, cards: cards.length, posted });
}

/** True for a valid Google ID token, issued to one of this project's service accounts, for this site. */
async function isTrustedCaller(req: NextRequest): Promise<boolean> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return false;
  try {
    // Google checks the signature and expiry.
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const info = (await res.json()) as { aud?: string; email?: string; email_verified?: string | boolean };
    const verified = info.email_verified === true || info.email_verified === 'true';
    return info.aud === appBaseUrl() && verified && !!info.email?.endsWith(PROJECT_SA_SUFFIX);
  } catch {
    return false;
  }
}
