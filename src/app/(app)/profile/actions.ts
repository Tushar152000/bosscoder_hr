'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guard';
import { getEmployeeByUserUid, updateOwnDetails, type OwnDetailsInput } from '@/lib/firestore/employees';
import { AADHAAR_RE, PAN_RE, UAN_RE } from '@/lib/onboarding/validate';
import { isValidMobile, toE164 } from '@/lib/phone';
import { writeAuditLog } from '@/lib/audit';
import { syncEmployeeToSheet } from '@/lib/sheets/employee-sheet';
import type { AddressFields } from '@/types/employee';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PINCODE_RE = /^\d{6}$/;

const t = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const addr = (a: AddressFields): AddressFields => ({
  line1: t(a.line1), line2: t(a.line2), city: t(a.city), state: t(a.state), pincode: t(a.pincode),
});
const phone = (v: string | null | undefined) => (t(v) ? toE164(v!) : null);

/**
 * An employee updates their own personal details from My profile. Fields may be
 * left blank; anything filled in must look right. Only ever writes the
 * signed-in person's own record.
 */
export async function updateMyDetailsAction(
  input: OwnDetailsInput & { permanentSame: boolean },
): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const user = await requireUser();
  const me = await getEmployeeByUserUid(user.uid);
  if (!me) return { ok: false, errors: { form: 'No employee record is linked to your account — contact HR.' } };

  const address = addr(input.address);
  const d: OwnDetailsInput = {
    phone: t(input.phone),
    personalEmail: t(input.personalEmail)?.toLowerCase() ?? null,
    identity: {
      pan: t(input.identity.pan)?.toUpperCase() ?? null,
      aadhaar: t(input.identity.aadhaar)?.replace(/\s/g, '') ?? null,
    },
    uan: t(input.uan)?.replace(/\s/g, '') ?? null,
    address,
    permanentAddress: input.permanentSame ? address : addr(input.permanentAddress),
    family: {
      fatherName: t(input.family.fatherName),
      fatherPhone: t(input.family.fatherPhone),
      motherName: t(input.family.motherName),
      motherPhone: t(input.family.motherPhone),
    },
    emergencyContact: {
      name: t(input.emergencyContact.name),
      phone: t(input.emergencyContact.phone),
      relation: t(input.emergencyContact.relation),
    },
    dob: t(input.dob),
    previousEmployment: {
      company: t(input.previousEmployment.company),
      managerName: t(input.previousEmployment.managerName),
      managerPhone: t(input.previousEmployment.managerPhone),
      managerEmail: t(input.previousEmployment.managerEmail)?.toLowerCase() ?? null,
    },
  };

  const errors: Record<string, string> = {};
  if (d.phone && !isValidMobile(d.phone)) errors.phone = 'Enter a valid mobile number';
  if (d.personalEmail && !EMAIL_RE.test(d.personalEmail)) errors.personalEmail = 'Enter a valid email';
  if (d.identity.pan && !PAN_RE.test(d.identity.pan)) errors.pan = 'PAN looks like ABCDE1234F';
  if (d.identity.aadhaar && !AADHAAR_RE.test(d.identity.aadhaar)) errors.aadhaar = 'Aadhaar is 12 digits';
  if (d.uan && !UAN_RE.test(d.uan)) errors.uan = 'UAN is 12 digits';
  if (d.dob && (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob) || d.dob > new Date().toISOString().slice(0, 10))) {
    errors.dob = 'Enter a valid date of birth';
  }
  const pm = d.previousEmployment.managerEmail;
  if (pm && !EMAIL_RE.test(pm)) errors['previousEmployment.managerEmail'] = 'Enter a valid email';
  if (d.address.pincode && !PINCODE_RE.test(d.address.pincode)) errors['address.pincode'] = 'Pincode is 6 digits';
  if (!input.permanentSame && d.permanentAddress.pincode && !PINCODE_RE.test(d.permanentAddress.pincode)) {
    errors['permanentAddress.pincode'] = 'Pincode is 6 digits';
  }
  for (const [key, v] of [
    ['family.fatherPhone', d.family.fatherPhone],
    ['family.motherPhone', d.family.motherPhone],
    ['emergencyContact.phone', d.emergencyContact.phone],
    ['previousEmployment.managerPhone', d.previousEmployment.managerPhone],
  ] as const) {
    if (v && !isValidMobile(v)) errors[key] = 'Enter a valid mobile number';
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  d.phone = phone(d.phone);
  d.family.fatherPhone = phone(d.family.fatherPhone);
  d.family.motherPhone = phone(d.family.motherPhone);
  d.emergencyContact.phone = phone(d.emergencyContact.phone);
  d.previousEmployment.managerPhone = phone(d.previousEmployment.managerPhone);

  await updateOwnDetails(me.employeeId, d, user.uid);
  // Phone is a column in the founders' sheet — keep it in step.
  if (d.phone && d.phone !== me.phone) await syncEmployeeToSheet({ ...me, phone: d.phone });
  await writeAuditLog({
    actorUid: user.uid,
    actorEmail: user.email,
    action: 'employee.update',
    resource: { type: 'employee', id: me.employeeId },
    metadata: { op: 'self_edit_details', self: true },
  });

  revalidatePath(`/directory/${me.employeeId}`);
  revalidatePath('/profile/edit');
  revalidatePath('/');
  return { ok: true };
}
