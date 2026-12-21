import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { getHrUser } from '@/lib/firestore/users';
import { payrollVaultId, payslipsEnabledFor } from '@/lib/payroll/config';
import { getPayslipKey, listSlips } from '@/lib/payroll/store';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { MyPayslips } from '@/components/payroll/my-payslips';

export const metadata = { title: 'My Pay · Bosscoder HR' };
export const dynamic = 'force-dynamic';

export default async function PayslipsPage() {
  const user = await requireUser();
  if (!payslipsEnabledFor(user)) redirect('/?error=forbidden');
  const employeeId = (await getHrUser(user.uid))?.employeeId ?? null;
  const vaultId = payrollVaultId();

  const [stored, slips] = employeeId
    ? await Promise.all([getPayslipKey(vaultId, user.uid), listSlips(vaultId, employeeId, 'self')])
    : [null, []];
  // A key registered for another employee record (e.g. after a merge) doesn't count.
  const payslipKey = stored && stored.employeeId === employeeId ? (({ cert: _cert, ...k }) => k)(stored) : null;
  // Only which months are ready goes to the page; the sealed copies are fetched (and logged) on unlock.
  const months = slips.map((m) => ({ month: m.month, ready: !!payslipKey && m.selfBox?.keyId === payslipKey.keyId }));

  return (
    <div className="w-full space-y-5 px-6 py-5 md:px-10">
      <div>
        <Breadcrumbs items={[{ label: 'My Pay' }]} className="mb-1.5" />
        <h1 className="text-[24px] font-semibold text-dark-blue">My Pay</h1>
        <p className="mt-0.5 max-w-[720px] text-[15px] text-slate-500">
          Your salary, month by month — opened only with your fingerprint. HR shares each month locked to your key; the
          server, the database and the developers see locked data only.
        </p>
      </div>
      {employeeId ? (
        <MyPayslips
          vaultId={vaultId}
          me={{ uid: user.uid, email: user.email, displayName: user.displayName ?? user.email }}
          employeeId={employeeId}
          payslipKey={payslipKey}
          months={months}
        />
      ) : (
        <div className="rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center text-[14px] text-slate-500">
          Your login isn&apos;t linked to an employee record, so there are no payslips to show. Ask HR if this looks wrong.
        </div>
      )}
    </div>
  );
}
