import 'server-only';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { holidayOn } from '@/lib/holidays';
import { formatLeaveDates, isSundayISO, leaveDates } from '@/lib/leave-days';
import { postAwayTodayToSlack, type AwayTodayCard } from '@/lib/slack';
import { HALF_DAY_LEAVE_TYPES, LEAVE_LABELS, type LeaveRequest } from '@/types/attendance';

/**
 * "On leave today" Slack cards: one per person off on a day. Posted each working
 * morning by /api/cron/leave-today, and on demand by founders / HR from Attendance.
 */

/** hr_settings doc remembering the last day today's cards went out (so they post once a day). */
const DIGEST_DOC = 'leaveTodayDigest';

/** Today's date in India, YYYY-MM-DD. */
export function istToday(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Sundays and company holidays get no post. */
export function isDayOff(day: string): boolean {
  return isSundayISO(day) || !!holidayOn(day);
}

export async function alreadyPostedToday(): Promise<boolean> {
  return (await adminDb.collection(HR.settings).doc(DIGEST_DOC).get()).get('date') === istToday();
}

/**
 * Atomically claim today's post: true for exactly one caller per day, so several
 * scheduled attempts arriving together can't post the cards twice.
 */
export async function claimToday(): Promise<boolean> {
  const ref = adminDb.collection(HR.settings).doc(DIGEST_DOC);
  const today = istToday();
  return adminDb.runTransaction(async (tx) => {
    if ((await tx.get(ref)).get('date') === today) return false;
    tx.set(ref, { date: today, postedAt: new Date() }, { merge: true });
    return true;
  });
}

/** Post the cards; marks today as done first (when they're today's) so a retry can't post twice. */
export async function postAwayCards(cards: AwayTodayCard[]): Promise<number> {
  if (cards.some((c) => c.isToday)) {
    await adminDb.collection(HR.settings).doc(DIGEST_DOC).set({ date: istToday(), postedAt: new Date() }, { merge: true });
  }
  let posted = 0;
  for (const card of cards) if (await postAwayTodayToSlack(card)) posted++;
  return posted;
}

/** One card per person off on `day` (approved or still pending; rejected left out): approved
 *  first, then pending; leave before WFH; by name. Anyone who has left is skipped. */
export async function awayCards(day: string): Promise<AwayTodayCard[]> {
  // Leave that hasn't ended yet (single-field range — no composite index needed),
  // narrowed to approved / pending requests that include the day.
  const snap = await adminDb.collection(HR.leaveRequests).where('toDate', '>=', day).get();
  const reqs = snap.docs
    .map((d) => d.data() as LeaveRequest)
    .filter((r) => (r.status === 'approved' || r.status === 'pending') && r.fromDate <= day && leaveDates(r).includes(day))
    // If someone has two requests for the day, the approved one wins.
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

  const dayLabel = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', {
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
      dayLabel,
      isToday: day === istToday(),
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
