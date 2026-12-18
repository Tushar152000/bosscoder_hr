import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { getEmployeeByUserUid, getEmployeeFull } from '@/lib/firestore/employees';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { MyDetailsForm } from '@/components/employees/my-details-form';
import { getIdDocuments } from '@/lib/firestore/documents';
import { documentOwnerKey } from '@/lib/documents-config';
import { getProfileCompletion } from '@/lib/profile-completion';
import { ProfileCompletionCard } from '@/components/profile/profile-completion-card';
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
  const [full, idDocs, completion] = await Promise.all([
    getEmployeeFull(me.employeeId),
    getIdDocuments(documentOwnerKey(me)),
    getProfileCompletion(me.employeeId),
  ]);
  if (!full) redirect('/settings/account');

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-5 px-4 py-5 md:px-8">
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

      {/* Phones/tablets: the strip; on desktop the left rail shows progress instead. */}
      {completion && (
        <div className="lg:hidden">
          <ProfileCompletionCard completion={completion} employeeId={me.employeeId} compact />
        </div>
      )}

      <MyDetailsForm
        employeeId={me.employeeId}
        idDocs={idDocs}
        completion={completion}
        initial={{
          phone: me.phone,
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
