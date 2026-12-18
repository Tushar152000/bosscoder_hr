import 'server-only';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { isValidMobile } from '@/lib/phone';
import { documentOwnerKey } from '@/lib/documents-config';
import { PROFILE_ITEMS, type ProfileCompletion, type ProfileCompletionRow, type ProfileItemKey } from '@/lib/profile-items';

export { PROFILE_ITEMS, profileItemHref, type ProfileCompletion, type ProfileCompletionRow, type ProfileItemKey } from '@/lib/profile-items';

/**
 * How complete an employee's own profile is — shown to the employee (home + My profile)
 * and to HR (Settings → Profile completion, with a CSV export). Every item counts the
 * same. Only presence is checked: encrypted fields are never decrypted here.
 *
 * Left out on purpose: UAN (not everyone has PF) and previous employment (freshers).
 */

type Raw = FirebaseFirestore.DocumentData;

function compute(raw: Raw, docTypes: Set<string>, hasPhoto: boolean): ProfileCompletion {
  const has: Record<ProfileItemKey, boolean> = {
    photo: hasPhoto,
    phone: isValidMobile(raw.phone ?? null),
    personalEmail: !!raw.personalEmail,
    dob: !!raw.dob,
    pan: !!raw.identity?.pan,
    aadhaar: !!raw.identity?.aadhaar,
    address: !!raw.address?.line1,
    permanentAddress: !!raw.permanentAddress?.line1,
    family: !!(raw.family?.fatherName || raw.family?.motherName),
    emergency: !!(raw.emergencyContact?.name && raw.emergencyContact?.phone),
    aadhaarFront: docTypes.has('aadhaar'),
    aadhaarBack: docTypes.has('aadhaar_back'),
    panCard: docTypes.has('pan'),
  };
  const missing = PROFILE_ITEMS.filter((i) => !has[i.key]).map((i) => i.key);
  const total = PROFILE_ITEMS.length;
  const done = total - missing.length;
  return { percent: Math.round((done / total) * 100), done, total, missing };
}

const hasPhotoIn = (u: Raw | undefined) => !!u?.photoURL && !u?.photoRemoved;

/** One employee's completion (home page / My profile). */
export async function getProfileCompletion(employeeId: string): Promise<ProfileCompletion | null> {
  const snap = await adminDb.collection(HR.employees).doc(employeeId).get();
  if (!snap.exists) return null;
  const raw = snap.data()!;
  const userUid: string | null = raw.userUid ?? null;
  const [docs, user] = await Promise.all([
    adminDb.collection(HR.documents).where('uid', '==', documentOwnerKey({ employeeId, userUid })).get(),
    userUid ? adminDb.collection(HR.users).doc(userUid).get() : Promise.resolve(null),
  ]);
  return compute(raw, new Set(docs.docs.map((d) => d.get('docType') as string)), hasPhotoIn(user?.data()));
}


/** Every current employee's completion, least complete first (HR view). */
export async function getAllProfileCompletion(): Promise<ProfileCompletionRow[]> {
  const [emps, docs, users] = await Promise.all([
    adminDb.collection(HR.employees).get(),
    adminDb.collection(HR.documents).get(),
    adminDb.collection(HR.users).get(),
  ]);
  const docTypesByOwner = new Map<string, Set<string>>();
  for (const d of docs.docs) {
    const owner = d.get('uid') as string;
    if (!docTypesByOwner.has(owner)) docTypesByOwner.set(owner, new Set());
    docTypesByOwner.get(owner)!.add(d.get('docType') as string);
  }
  const userById = new Map(users.docs.map((u) => [u.id, u.data()]));
  const nameById = new Map(emps.docs.map((e) => [e.id, (e.get('displayName') as string) ?? '']));

  return emps.docs
    .map((e) => ({ id: e.id, raw: e.data() }))
    .filter(({ raw }) => raw.active !== false && raw.status !== 'left')
    .map(({ id, raw }) => {
      const userUid: string | null = raw.userUid ?? null;
      const owner = documentOwnerKey({ employeeId: id, userUid });
      const c = compute(raw, docTypesByOwner.get(owner) ?? new Set(), hasPhotoIn(userUid ? userById.get(userUid) : undefined));
      return {
        ...c,
        employeeId: id,
        employeeCode: (raw.employeeCode as string) || id,
        name: (raw.displayName as string) || '',
        email: (raw.email as string) || '',
        department: (raw.department as string) || '',
        manager: raw.managerId ? nameById.get(raw.managerId) ?? '' : '',
        signedIn: !!userUid,
      };
    })
    .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name));
}
