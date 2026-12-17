'use server';

import { requireUser } from '@/lib/auth/guard';
import { adminDb, adminStorage, adminAuth, FieldValue } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { docFirestoreId } from '@/lib/firestore/documents';
import { saveDocument } from '@/lib/documents/files';
import type { DocumentType } from '@/lib/firestore/documents';
import { revalidatePath } from 'next/cache';
import { isValidMobile, toE164 } from '@/lib/phone';
import { writeAuditLog } from '@/lib/audit';
import { syncEmployeeToSheet } from '@/lib/sheets/employee-sheet';
import type { EmployeeStored } from '@/types/employee';

export async function updateDobAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  const month = formData.get('month') as string | null;
  const day = formData.get('day') as string | null;
  if (!month || !day) throw new Error('Month and day are required');

  const mm = String(parseInt(month, 10)).padStart(2, '0');
  const dd = String(parseInt(day, 10)).padStart(2, '0');

  if (parseInt(mm) < 1 || parseInt(mm) > 12) throw new Error('Invalid month');
  if (parseInt(dd) < 1 || parseInt(dd) > 31) throw new Error('Invalid day');

  const dateOfBirth = `${mm}-${dd}`;

  const snap = await adminDb
    .collection(HR.employees)
    .where('userUid', '==', user.uid)
    .limit(1)
    .get();
  if (snap.empty) throw new Error('No employee record linked to your account');

  await snap.docs[0].ref.update({
    dateOfBirth,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: user.uid,
  });

  revalidatePath('/settings/account');
  revalidatePath('/');
}

const ALLOWED_DOC_TYPES: DocumentType[] = [
  'aadhaar',
  'aadhaar_back',
  'pan',
  'marksheet_10',
  'marksheet_12',
  'degree',
  'signed_offer_letter',
  'signed_employment_contract',
];

export async function uploadAvatarAction(formData: FormData): Promise<{ url: string }> {
  const user = await requireUser();

  const file = formData.get('avatar') as File | null;
  if (!file || file.size === 0) throw new Error('No file provided');
  if (file.size > 5 * 1024 * 1024) throw new Error('File too large — max 5 MB');
  if (!file.type.startsWith('image/')) throw new Error('File must be an image');

  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase();
  const path = `hr/avatars/${user.uid}/profile.${ext}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const bucket = adminStorage.bucket();
  const fileRef = bucket.file(path);

  await fileRef.save(buffer, { metadata: { contentType: file.type } });
  await fileRef.makePublic();

  // Same object path on every upload — version the URL so browsers drop the cached old photo.
  const url = `https://storage.googleapis.com/${bucket.name}/${path}?v=${Date.now()}`;

  await Promise.all([
    adminDb.collection(HR.users).doc(user.uid).update({
      photoURL: url,
      photoRemoved: false,
      updatedAt: FieldValue.serverTimestamp(),
    }),
    adminAuth.updateUser(user.uid, { photoURL: url }),
  ]);

  revalidatePath('/', 'layout');
  return { url };
}

/** Remove the profile photo (uploaded file + Auth/Firestore), falling back to initials. */
export async function removeAvatarAction(): Promise<void> {
  const user = await requireUser();
  await adminStorage.bucket().deleteFiles({ prefix: `hr/avatars/${user.uid}/` }).catch(() => {});
  await Promise.all([
    adminDb.collection(HR.users).doc(user.uid).update({
      photoURL: null,
      photoRemoved: true,
      updatedAt: FieldValue.serverTimestamp(),
    }),
    adminAuth.updateUser(user.uid, { photoURL: null }),
  ]);
  revalidatePath('/', 'layout');
}

export async function uploadDocumentAction(formData: FormData): Promise<{ url: string }> {
  const user = await requireUser();

  const docType = formData.get('docType') as DocumentType | null;
  if (!docType || !ALLOWED_DOC_TYPES.includes(docType)) throw new Error('Invalid document type');

  const url = await saveDocument({ uid: user.uid, docType, file: formData.get('file') as File });
  revalidatePath('/settings/account');
  return { url };
}

export async function deleteDocumentAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  const docType = formData.get('docType') as DocumentType | null;
  if (!docType || !ALLOWED_DOC_TYPES.includes(docType)) throw new Error('Invalid document type');

  const firestoreId = docFirestoreId(user.uid, docType);
  const snap = await adminDb.collection(HR.documents).doc(firestoreId).get();

  if (snap.exists) {
    const data = snap.data()!;
    if (data.uid !== user.uid) throw new Error('Forbidden');

    // Best-effort delete from storage (multiple extensions possible)
    const bucket = adminStorage.bucket();
    for (const ext of ['pdf', 'jpg', 'jpeg', 'png', 'webp']) {
      const fileRef = bucket.file(`hr/documents/${user.uid}/${docType}.${ext}`);
      try { await fileRef.delete(); } catch { /* file may not exist for this ext */ }
    }

    await adminDb.collection(HR.documents).doc(firestoreId).delete();
  }

  revalidatePath('/settings/account');
}

/** Save your own mobile number (Settings → Account). Also updates the founders' sheet. */
export async function updateMyPhoneAction(
  phone: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!isValidMobile(phone)) return { ok: false, error: 'Enter a valid mobile number.' };
  const e164 = toE164(phone);

  const snap = await adminDb.collection(HR.employees).where('userUid', '==', user.uid).limit(1).get();
  if (snap.empty) return { ok: false, error: 'No employee record is linked to your account — contact HR.' };
  const ref = snap.docs[0].ref;

  await ref.update({ phone: e164, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
  await writeAuditLog({
    actorUid: user.uid,
    actorEmail: user.email,
    action: 'employee.update',
    resource: { type: 'employee', id: ref.id },
    metadata: { field: 'phone', self: true },
  });

  const e = (await ref.get()).data() as EmployeeStored;
  await syncEmployeeToSheet({
    employeeId: ref.id,
    employeeCode: e.employeeCode ?? null,
    displayName: e.displayName,
    email: e.email,
    phone: e164,
    designation: e.designation,
    department: e.department,
    company: e.company ?? null,
    charter: e.charter ?? null,
    payrollCompany: e.payrollCompany ?? null,
    joiningDate: e.joiningDate.toDate(),
  });

  revalidatePath('/settings/account');
  revalidatePath('/profile/edit');
  revalidatePath(`/directory/${ref.id}`);
  revalidatePath('/');
  return { ok: true };
}
