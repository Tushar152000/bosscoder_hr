import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { getEmployeeByUserUid, getEmployeeFull } from '@/lib/firestore/employees';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { PhoneSection } from '@/components/settings/phone-section';
import { MyDetailsForm } from '@/components/employees/my-details-form';
import type { AddressFields } from '@/types/employee';

export const metadata = { title: 'Edit my details' };

const isBlank = (a: AddressFields) => !a.line1 && !a.line2 && !a.city && !a.state && !a.pincode;
const sameAddress = (a: AddressFields, b: AddressFields) =>
  a.line1 === b.line1 && a.line2 === b.line2 && a.city === b.city && a.state === b.state && a.pincode === b.pincode;

/** The employee edits their own personal details — reached from My profile. */
export default async function EditMyDetailsPage() {
  const user = await requireUser();
  const me = await getEmployeeByUserUid(user.uid);
  if (!me) redirect('/settings/account');
  const full = await getEmployeeFull(me.employeeId);
  if (!full) redirect('/settings/account');

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-5 md:px-8">
      <div>
        <Breadcrumbs
          items={[{ label: 'My profile', href: `/directory/${me.employeeId}` }, { label: 'Edit my details' }]}
          className="mb-1.5"
        />
        <h1 className="text-[22px] font-bold tracking-tight text-[#202658]">Edit my details</h1>
        <p className="mt-0.5 text-[13px] text-slate-500">
          Keep your ID numbers, address and contacts up to date. Only you, HR and founders can see these.
        </p>
      </div>

      <PhoneSection phone={me.phone} />

      <MyDetailsForm
        employeeId={me.employeeId}
        initial={{
          personalEmail: full.personalEmail,
          identity: full.identity,
          uan: full.uan,
          address: full.address,
          permanentAddress: full.permanentAddress,
          permanentSame: isBlank(full.permanentAddress) || sameAddress(full.address, full.permanentAddress),
          family: full.family,
          emergencyContact: full.emergencyContact,
          dob: full.dob,
          previousEmployment: full.previousEmployment,
        }}
      />
    </div>
  );
}
