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
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
