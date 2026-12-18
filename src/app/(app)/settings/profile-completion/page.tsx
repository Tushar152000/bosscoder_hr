import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { isPrivileged } from '@/lib/auth/roles';
import { getAllProfileCompletion } from '@/lib/profile-completion';
import { ProfileCompletionTable } from '@/components/settings/profile-completion-table';

export const metadata = { title: 'Profile completion · Settings' };

/** HR / founders: how complete every current employee's profile is, with a CSV export. */
export default async function ProfileCompletionPage() {
  const user = await requireUser();
  if (!isPrivileged(user.roles)) redirect('/?error=forbidden');

  const rows = await getAllProfileCompletion();
  const total = rows.length;
  const complete = rows.filter((r) => r.percent === 100).length;
  const underHalf = rows.filter((r) => r.percent < 50).length;
  const average = total ? Math.round(rows.reduce((s, r) => s + r.percent, 0) / total) : 0;

  const stats = [
    { label: 'Average completion', value: `${average}%` },
    { label: 'Fully complete', value: `${complete}`, sub: `of ${total}` },
    { label: 'Still incomplete', value: `${total - complete}`, sub: `of ${total}` },
    { label: 'Below 50%', value: `${underHalf}`, sub: `of ${total}` },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[18px] font-semibold text-slate-900">Profile completion</h1>
        <p className="mt-0.5 text-[13px] text-slate-500">
          How much of their own profile each employee has filled in — photo, contact, ID numbers, address, family,
          emergency contact and ID card uploads. Employees see the same checklist on their home page.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="space-y-1 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500">{s.label}</p>
            <div className="flex items-end justify-between">
              <p className="text-[24px] font-bold leading-none text-slate-900">{s.value}</p>
              {s.sub && <p className="pb-0.5 text-[11px] text-slate-400">{s.sub}</p>}
            </div>
          </div>
        ))}
      </div>

      <ProfileCompletionTable rows={rows} />
    </div>
  );
}
