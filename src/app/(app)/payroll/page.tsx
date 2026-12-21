import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { listEmployees } from '@/lib/firestore/employees';
import { canUsePayroll, payrollVaultId, payslipsEnabledFor } from '@/lib/payroll/config';
import { requestIsMobile } from '@/lib/payroll/device-server';
import { getVault, listMembers, listRunMeta } from '@/lib/payroll/store';
import type { PayrollEmployeeRef } from '@/lib/payroll/types';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { PayrollVaultApp } from '@/components/payroll/payroll-vault-app';
import { DesktopOnly, DesktopOnlyNotice } from '@/components/payroll/desktop-only';

export const metadata = { title: 'Payroll vault · Bosscoder HR' };
export const dynamic = 'force-dynamic';

/** A date as YYYY-MM-DD in India time (stored dates are midnight IST). */
function istDate(d: Date | null | undefined): string | null {
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : null;
}

export default async function PayrollPage() {
  const user = await requireUser();
  if (!canUsePayroll(user)) redirect('/?error=forbidden');
  const showMyPay = payslipsEnabledFor(user);

  // Phones and tablets: laptop/desktop only — and no vault data is loaded for them.
  if (await requestIsMobile()) {
    return (
      <div className="w-full space-y-5 px-6 py-5 md:px-10">
        <Breadcrumbs items={[{ label: 'Payroll' }]} className="mb-1.5" />
        <DesktopOnlyNotice showMyPay={showMyPay} />
      </div>
    );
  }

  const vaultId = payrollVaultId();
  const [vault, members, runs, employees] = await Promise.all([
    getVault(vaultId),
    listMembers(vaultId),
    listRunMeta(vaultId),
    listEmployees({ status: 'any', limit: 1000 }),
  ]);

  const directory: PayrollEmployeeRef[] = employees.map((e) => ({
    employeeId: e.employeeId,
    employeeCode: e.employeeCode,
    displayName: e.displayName,
    email: e.email,
    department: e.department,
    designation: e.designation,
    employmentType: e.employmentType,
    joiningDate: istDate(e.joiningDate),
    exitDate: istDate(e.exitDate),
    status: e.status,
  }));

  return (
    <div className="w-full space-y-5 px-6 py-5 md:px-10">
      <div>
        <Breadcrumbs items={[{ label: 'Payroll' }]} className="mb-1.5" />
        <h1 className="text-[24px] font-semibold text-dark-blue">Payroll vault</h1>
        <p className="mt-0.5 max-w-[720px] text-[15px] text-slate-500">
          Salary data is encrypted on your computer before it&apos;s saved and opened only with your fingerprint.
          The server, the database and the developers see locked data only.
        </p>
      </div>
      <DesktopOnly showMyPay={showMyPay}>
      <PayrollVaultApp
        vaultId={vaultId}
        me={{ uid: user.uid, email: user.email, displayName: user.displayName ?? user.email }}
        vault={vault}
        members={members}
        runs={runs}
        directory={directory}
      />
      </DesktopOnly>
    </div>
  );
}
