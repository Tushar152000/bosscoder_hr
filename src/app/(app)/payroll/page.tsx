import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { listEmployees } from '@/lib/firestore/employees';
import { canUsePayroll, payrollVaultId } from '@/lib/payroll/config';
import { getVault, listMembers, listRunMeta } from '@/lib/payroll/store';
import type { PayrollEmployeeRef } from '@/lib/payroll/types';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { PayrollVaultApp } from '@/components/payroll/payroll-vault-app';

export const metadata = { title: 'Payroll vault · Bosscoder HR' };
export const dynamic = 'force-dynamic';

export default async function PayrollPage() {
  const user = await requireUser();
  if (!canUsePayroll(user)) redirect('/?error=forbidden');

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
      <PayrollVaultApp
        vaultId={vaultId}
        me={{ uid: user.uid, email: user.email, displayName: user.displayName ?? user.email }}
        vault={vault}
        members={members}
        runs={runs}
        directory={directory}
      />
    </div>
  );
}
