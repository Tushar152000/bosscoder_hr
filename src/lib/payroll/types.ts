/**
 * Payroll vault — shapes shared by the server (which only ever stores and
 * returns these) and the browser (the only place they are opened).
 *
 * Nothing in here is plaintext payroll. Every `SealedBox` is AES-256-GCM
 * ciphertext whose key exists only inside an HR member's browser, unlocked by
 * their passkey (Touch ID / Windows Hello). See docs/payroll-vault.md.
 */

/** AES-256-GCM ciphertext. Base64 fields. */
export interface SealedBox {
  iv: string;
  ct: string;
}

/** The vault key sealed to one member's ECDH public key (ephemeral-static ECDH → HKDF → AES-GCM). */
export interface SealedForMember extends SealedBox {
  /** The sender's one-time ECDH public key. */
  epk: JsonWebKey;
}

export type PayrollMemberStatus = 'pending' | 'active';

/** What a browser sends when it enrols a passkey for the vault. */
export interface PayrollMemberEnrolment {
  credentialId: string;
  prfSalt: string;
  rpId: string;
  publicKey: JsonWebKey;
  /** Short, human-readable hash of `publicKey`, read aloud when another member approves. */
  safetyCode: string;
  /** This member's ECDH private key, sealed with a key derived from their passkey's PRF output. */
  sealedPrivateKey: SealedBox;
}

export interface PayrollMember extends PayrollMemberEnrolment {
  uid: string;
  email: string;
  displayName: string;
  status: PayrollMemberStatus;
  /** Null until another member (or the recovery key) grants the vault key. */
  sealedVaultKey: SealedForMember | null;
  requestedAt: number | null;
  approvedAt: number | null;
  approvedByEmail: string | null;
}

export interface PayrollVault {
  vaultId: string;
  /** Hash of the vault key; browsers check it on every unlock so a swapped key is caught. */
  keyCheck: string;
  /** The vault key sealed with the printed recovery key. */
  recovery: SealedBox;
  createdAt: number | null;
  createdByEmail: string;
}

export interface PayrollRunMeta {
  /** Pay month, `YYYY-MM`. Also the document id. */
  month: string;
  version: number;
  uploadedByEmail: string;
  uploadedAt: number | null;
  /** Ciphertext size (padded), not the row count — that stays inside the box. */
  sizeBytes: number;
}

export interface PayrollRun extends PayrollRunMeta {
  box: SealedBox;
}

/** Directory entries the browser uses to match payroll rows to people. Public directory data only. */
export interface PayrollEmployeeRef {
  employeeId: string;
  employeeCode: string | null;
  displayName: string;
  email: string;
  department: string;
  /** For preparing payroll in the dashboard (no salary data). */
  designation?: string;
  employmentType?: 'full-time' | 'intern' | 'contractor';
  /** YYYY-MM-DD */
  joiningDate?: string | null;
  /** YYYY-MM-DD, set once they've left or are leaving. */
  exitDate?: string | null;
  status?: 'active' | 'on-notice' | 'left';
}

/** A month's payroll being prepared in the dashboard — ciphertext, like a run. */
export interface PayrollDraftMeta {
  month: string;
  version: number;
  updatedAt: number | null;
  updatedByEmail: string;
}

export interface PayrollDraftBox extends PayrollDraftMeta {
  box: SealedBox;
}

/** One month's one-off payments, sealed with the vault key. */
export type PayrollPaymentsBox = PayrollDraftBox;

/** The salary master, sealed with the vault key. */
export interface PayrollMasterBox {
  box: SealedBox;
  version: number;
  updatedAt: number | null;
  updatedByEmail: string;
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// ─── Payslips: one person's row, one month ───────────────────────────────────

/** What a payslip box contains: one employee's row of one month's payroll. */
export interface PayslipRecord {
  v: 1;
  month: string;
  employeeId: string;
  employeeCode: string | null;
  name: string;
  headers: string[];
  values: string[];
  /** Indexes into `headers` of the money columns. */
  money: number[];
  summary: { ctc: number | null; gross: number | null; deductions: number | null; net: number | null };
}

/** A payslip sealed to one employee's own payslip key; `keyId` names which key. */
export interface SealedForEmployee extends SealedForMember {
  keyId: string;
}

/** What an employee's browser sends when it sets up payslip access. */
export interface PayslipKeyEnrolment {
  credentialId: string;
  prfSalt: string;
  rpId: string;
  publicKey: JsonWebKey;
  /** Short hash of `publicKey` (same format as a safety code). */
  keyId: string;
  /** The employee's ECDH private key, sealed by their passkey's PRF output. */
  sealedPrivateKey: SealedBox;
}

export interface PayslipKey extends PayslipKeyEnrolment {
  uid: string;
  employeeId: string;
  email: string;
  createdAt: number | null;
}

/** The public half HR's browser needs to seal a payslip for someone. */
export interface PayslipKeyPublic {
  uid: string;
  employeeId: string;
  publicKey: JsonWebKey;
  keyId: string;
}

/** One person's records for one month, as sent by HR's browser on upload. */
export interface PayslipUpload {
  employeeId: string;
  hrBox: SealedBox;
  selfBox: SealedForEmployee | null;
}

export interface PayslipMonth {
  month: string;
  version: number;
  uploadedAt: number | null;
  hrBox?: SealedBox;
  selfBox?: SealedForEmployee | null;
}

/** A month whose employee copy is missing or sealed to an old key — HR's browser re-seals it. */
export interface StaleSelfSlip {
  employeeId: string;
  month: string;
  version: number;
  hrBox: SealedBox;
  key: PayslipKeyPublic;
}
