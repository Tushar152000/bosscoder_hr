import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { appBaseUrl } from '@/lib/app-url';
import { holidayOn } from '@/lib/holidays';
import { isSundayISO, leaveDates } from '@/lib/leave-days';
import { postAwayTodayToSlack, type AwayToday } from '@/lib/slack';
import { LEAVE_LABELS, type LeaveRequest } from '@/types/attendance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** hr_settings doc remembering the last day the digest went out (so it posts once a day). */
const DIGEST_DOC = 'leaveTodayDigest';
const PROJECT_SA_SUFFIX = '@bosscoderplatformindia.iam.gserviceaccount.com';

/**
 * Called each working morning by the "Leave today" GitHub Action: posts who's on
 * leave / working from home today to the HR Slack channel.
 *
 * Auth: a Google-signed ID token (Authorization: Bearer …) for one of the project's
 * own service accounts, with this site as the audience — the Action mints it from the
 * deploy service account, so no extra secret is needed.
 *
 *   ?dryRun=1   return what would be posted, without posting
 *   ?force=1    post even if today's digest already went out
 */
export async function POST(req: NextRequest) {
  if (!(await isTrustedCaller(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const dryRun = url.searchParams.get('dryRun') === '1';
  const force = url.searchParams.get('force') === '1';

  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10); // India date
  if (isSundayISO(today) || holidayOn(today)) {
    return NextResponse.json({ ok: true, skipped: 'day off', today });
  }

  const digestRef = adminDb.collection(HR.settings).doc(DIGEST_DOC);
  if (!force && !dryRun && (await digestRef.get()).get('date') === today) {
    return NextResponse.json({ ok: true, skipped: 'already posted', today });
  }

  // Leave that hasn't ended yet (single-field range — no composite index needed);
  // narrowed to approved requests that include today.
  const snap = await adminDb.collection(HR.leaveRequests).where('toDate', '>=', today).get();
  const todays = snap.docs
    .map((d) => d.data() as LeaveRequest)
    .filter((r) => r.status === 'approved' && r.fromDate <= today && leaveDates(r).includes(today));

  // One entry per person (if two requests overlap, the first wins); departments from
  // their employee record; anyone no longer active is left out.
  const ids = [...new Set(todays.map((r) => r.employeeId))];
  const emps = ids.length
    ? await adminDb.getAll(...ids.map((id) => adminDb.collection(HR.employees).doc(id)))
    : [];
  const empById = new Map(emps.filter((e) => e.exists).map((e) => [e.id, e.data()!]));

  const seen = new Set<string>();
  const onLeave: AwayToday[] = [];
  const wfh: AwayToday[] = [];
  for (const r of todays) {
    if (seen.has(r.employeeId)) continue;
    const emp = empById.get(r.employeeId);
    if (!emp || emp.active === false || emp.status === 'left') continue;
    seen.add(r.employeeId);
    const entry: AwayToday = {
      name: (emp.displayName as string) || r.employeeName,
      department: (emp.department as string) || null,
      leaveLabel: LEAVE_LABELS[r.leaveType] ?? r.leaveType,
    };
    (r.leaveType === 'wfh' ? wfh : onLeave).push(entry);
  }
  const byName = (a: AwayToday, b: AwayToday) => a.name.localeCompare(b.name);
  onLeave.sort(byName);
  wfh.sort(byName);

  const dateLabel = new Date(`${today}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
  });

  if (dryRun) return NextResponse.json({ ok: true, today, dateLabel, onLeave, wfh });
  if (!onLeave.length && !wfh.length) {
    return NextResponse.json({ ok: true, skipped: 'nobody away', today });
  }
  const posted = await postAwayTodayToSlack({ dateLabel, onLeave, wfh });
  if (posted) await digestRef.set({ date: today, postedAt: new Date() }, { merge: true });
  return NextResponse.json({ ok: posted, today, onLeave: onLeave.length, wfh: wfh.length }, { status: posted ? 200 : 502 });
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
