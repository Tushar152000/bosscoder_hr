/** Profile-completion checklist, shared by the server logic (profile-completion.ts) and the HR table. */

export type ProfileItemKey =
  | 'photo'
  | 'phone'
  | 'personalEmail'
  | 'dob'
  | 'pan'
  | 'aadhaar'
  | 'address'
  | 'permanentAddress'
  | 'family'
  | 'emergency'
  | 'aadhaarFront'
  | 'aadhaarBack'
  | 'panCard';

type Where = 'photo' | 'phone' | 'identity' | 'address' | 'family' | 'emergency' | 'documents';

export const PROFILE_ITEMS: { key: ProfileItemKey; label: string; where: Where }[] = [
  { key: 'photo', label: 'Profile photo', where: 'photo' },
  { key: 'phone', label: 'Mobile number', where: 'phone' },
  { key: 'personalEmail', label: 'Personal email', where: 'phone' },
  { key: 'dob', label: 'Date of birth', where: 'identity' },
  { key: 'pan', label: 'PAN number', where: 'identity' },
  { key: 'aadhaar', label: 'Aadhaar number', where: 'identity' },
  { key: 'address', label: 'Current address', where: 'address' },
  { key: 'permanentAddress', label: 'Permanent address', where: 'address' },
  { key: 'family', label: "Father's / mother's details", where: 'family' },
  { key: 'emergency', label: 'Emergency contact', where: 'emergency' },
  { key: 'aadhaarFront', label: 'Aadhaar card photo (front)', where: 'documents' },
  { key: 'aadhaarBack', label: 'Aadhaar card photo (back)', where: 'documents' },
  { key: 'panCard', label: 'PAN card photo', where: 'documents' },
];

export interface ProfileCompletion {
  percent: number;
  done: number;
  total: number;
  missing: ProfileItemKey[];
}

/** Where the employee goes to fill an item in. */
export function profileItemHref(where: Where, employeeId: string): string {
  if (where === 'photo') return `/directory/${employeeId}`;
  if (where === 'documents') return `/directory/${employeeId}#id-documents`;
  return `/profile/edit#${where}`;
}

export interface ProfileCompletionRow extends ProfileCompletion {
  employeeId: string;
  employeeCode: string;
  name: string;
  email: string;
  department: string;
  manager: string;
  signedIn: boolean;
}
