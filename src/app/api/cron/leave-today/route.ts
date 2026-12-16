import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { appBaseUrl } from '@/lib/app-url';
import { holidayOn } from '@/lib/holidays';
import { formatLeaveDates, isSundayISO, leaveDates } from '@/lib/leave-days';
import { postAwayTodayToSlack, type AwayTodayCard } from '@/lib/slack';
import { HALF_DAY_LEAVE_TYPES, LEAVE_LABELS, type LeaveRequest } from '@/types/attendance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** hr_settings doc remembering the last day the cards went out (so they post once a day). */
const DIGEST_DOC = 'leaveTodayDigest';
const PROJECT_SA_SUFFIX = '@bosscoderplatformindia.iam.gserviceaccount.com';

/**
 * Called each working morning by the "Leave today" GitHub Action: posts one card per
 * person on leave / working from home today to the HR Slack channel, saying whether
 * their leave is approved or still waiting for approval (rejected requests are left out).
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

  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10); // India date
  if (isSundayISO(today) || holidayOn(today)) {
    return NextResponse.json({ ok: true, skipped: 'day off', today });
  }

  const digestRef = adminDb.collection(HR.settings).doc(DIGEST_DOC);
  if (!force && !dryRun && (await digestRef.get()).get('date') === today) {
    return NextResponse.json({ ok: true, skipped: 'already posted', today });
  }

  const cards = await cardsFor(today);
  if (dryRun) return NextResponse.json({ ok: true, today, cards });
  if (!cards.length) return NextResponse.json({ ok: true, skipped: 'nobody away', today });

  // Mark the day first so a retry after a partial failure can't post duplicates.
  await digestRef.set({ date: today, postedAt: new Date() }, { merge: true });
  let posted = 0;
  for (const card of cards) if (await postAwayTodayToSlack(card)) posted++;
  return NextResponse.json({ ok: posted === cards.length, today, cards: cards.length, posted });
}

/** Cards for everyone off on `today`: approved first, then pending; leave before WFH; by name. */
async function cardsFor(today: string): Promise<AwayTodayCard[]> {
  // Leave that hasn't ended yet (single-field range — no composite index needed),
  // narrowed to approved / pending requests that include today.
  const snap = await adminDb.collection(HR.leaveRequests).where('toDate', '>=', today).get();
  const reqs = snap.docs
    .map((d) => d.data() as LeaveRequest)
    .filter((r) => (r.status === 'approved' || r.status === 'pending') && r.fromDate <= today && leaveDates(r).includes(today))
    // If someone has two requests for today, the approved one wins.
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'approved' ? -1 : 1));

  const empIds = [...new Set(reqs.map((r) => r.employeeId))];
  const emps = empIds.length ? await adminDb.getAll(...empIds.map((id) => adminDb.collection(HR.employees).doc(id))) : [];
  const empById = new Map(emps.filter((e) => e.exists).map((e) => [e.id, e.data()!]));

  // Approver names: approved → the user who approved (hr_users/{uid}); pending → the manager.
  const managerIds = [...new Set([...empById.values()].map((e) => e.managerId as string | null).filter((x): x is string => !!x))];
  const approverUids = [...new Set(reqs.map((r) => r.approvedBy).filter((x): x is string => !!x))];
  const [managers, approvers] = await Promise.all([
    managerIds.length ? adminDb.getAll(...managerIds.map((id) => adminDb.collection(HR.employees).doc(id))) : [],
    approverUids.length ? adminDb.getAll(...approverUids.map((id) => adminDb.collection(HR.users).doc(id))) : [],
  ]);
  const nameOf = new Map<string, string>();
  for (const d of [...managers, ...approvers]) {
    const n = d.exists ? (d.get('displayName') as string | null) : null;
    if (n) nameOf.set(d.id, n);
  }

  const todayLabel = new Date(`${today}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
  });

  const seen = new Set<string>();
  const cards: AwayTodayCard[] = [];
  for (const r of reqs) {
    if (seen.has(r.employeeId)) continue;
    const emp = empById.get(r.employeeId);
    if (!emp || emp.active === false || emp.status === 'left') continue;
    seen.add(r.employeeId);
    const n = leaveDates(r).length;
    const approved = r.status === 'approved';
    cards.push({
      todayLabel,
      employeeName: (emp.displayName as string) || r.employeeName,
      department: (emp.department as string) || null,
      leaveTypeLabel: LEAVE_LABELS[r.leaveType] ?? r.leaveType,
      datesLabel: formatLeaveDates(r),
      durationLabel: HALF_DAY_LEAVE_TYPES.has(r.leaveType) ? 'Half day' : `${n} day${n === 1 ? '' : 's'}`,
      wfh: r.leaveType === 'wfh',
      status: approved ? 'approved' : 'pending',
      approverName: approved
        ? (r.approvedBy && nameOf.get(r.approvedBy)) || null
        : (emp.managerId && nameOf.get(emp.managerId as string)) || 'HR',
    });
  }
  const rank = (c: AwayTodayCard) => (c.status === 'approved' ? 0 : 2) + (c.wfh ? 1 : 0);
  return cards.sort((a, b) => rank(a) - rank(b) || a.employeeName.localeCompare(b.employeeName));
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
