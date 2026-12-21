import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { MyPayDemo } from '@/components/payroll/my-pay-demo';

export const metadata = { title: 'My Pay (demo) · Bosscoder HR' };
export const dynamic = 'force-dynamic';

/** Local preview of the employee "My Pay" view with made-up data. Never served in production. */
export default async function MyPayDemoPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  await requireUser();

  return (
    <div className="w-full space-y-5 px-6 py-5 md:px-10">
      <div>
        <Breadcrumbs items={[{ label: 'My Pay', href: '/payslips' }, { label: 'Demo' }]} className="mb-1.5" />
        <h1 className="text-[24px] font-semibold text-dark-blue">My Pay</h1>
        <p className="mt-0.5 max-w-[720px] text-[15px] text-slate-500">
          What an employee sees after unlocking with their fingerprint.
        </p>
      </div>
      <MyPayDemo />
    </div>
  );
}
