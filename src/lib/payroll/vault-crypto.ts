/**
 * Payroll vault — browser-only cryptography.
 *
 * Nothing here runs on the server, and the server never receives a key.
 *
 *   passkey (Touch ID / Windows Hello) ──PRF──► 32-byte secret, only this device can produce it
 *        └─HKDF──► member wrap key ──AES-GCM──► member's ECDH private key
 *                                                   └─ECDH + HKDF──► opens the vault key
 *   vault key (AES-256) ──AES-GCM──► each month's payroll
 *   printed recovery key ──HKDF──► a second copy of the vault key
 *
 *   payslips (one person, one month), sealed twice:
 *     vault key ──AES-GCM──► HR's copy
 *     employee's own passkey key pair ◄──ECDH── HR's browser ──► the employee's copy
 *
 * Every ciphertext carries "additional data" naming the vault, member and
 * month it belongs to, so a box copied onto another record fails to open.
 */
import type {
  PayrollMember,
  PayrollMemberEnrolment,
  PayslipKey,
  PayslipKeyEnrolment,
  PayslipKeyPublic,
  PayslipRecord,
  SealedBox,
  SealedForEmployee,
  SealedForMember,
} from '@/lib/payroll/types';

type Bytes = Uint8Array<ArrayBuffer>;

const te = new TextEncoder();
const td = new TextDecoder();
const HKDF_SALT = te.encode('bosscoder-payroll-vault/v1');
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

export type VaultErrorCode =
  | 'unsupported'
  | 'prf-unsupported'
  | 'cancelled'
  | 'wrong-site'
  | 'wrong-key'
  | 'key-mismatch'
  | 'too-large'
  | 'bad-recovery-key';

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'VaultError';
  }
}

const PRF_UNSUPPORTED =
  "This browser or device can't use a passkey as an encryption key (WebAuthn PRF). " +
  'Use Chrome or Safari on a Mac with Touch ID, Chrome or Edge on Windows 11 with Windows Hello, or a YubiKey.';

function subtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new VaultError('unsupported', 'Encryption needs a secure page (https or localhost) and a current browser.');
  }
  return globalThis.crypto.subtle;
}

// ─── Bytes ────────────────────────────────────────────────────────────────────

export function randomBytes(n: number): Bytes {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function toB64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s: string): Bytes {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = data instanceof Uint8Array ? concat(data) : data;
  return hex(await subtle().digest('SHA-256', bytes));
}

// ─── AES-GCM + HKDF ───────────────────────────────────────────────────────────

const AAD = {
  memberPrivateKey: (vaultId: string, uid: string) => `payroll|${vaultId}|member|${uid}|private-key`,
  memberVaultKey: (vaultId: string, uid: string) => `payroll|${vaultId}|member|${uid}|vault-key`,
  recovery: (vaultId: string) => `payroll|${vaultId}|recovery`,
  run: (vaultId: string, month: string) => `payroll|${vaultId}|run|${month}`,
  draft: (vaultId: string, month: string) => `payroll|${vaultId}|draft|${month}`,
  payments: (vaultId: string, month: string) => `payroll|${vaultId}|payments|${month}`,
  master: (vaultId: string) => `payroll|${vaultId}|salary-master`,
  slipHr: (vaultId: string, employeeId: string, month: string) => `payroll|${vaultId}|slip|${employeeId}|${month}|hr`,
  slipSelf: (vaultId: string, employeeId: string, month: string, keyId: string) =>
    `payroll|${vaultId}|slip|${employeeId}|${month}|self|${keyId}`,
  slipKeyPrivate: (vaultId: string, uid: string) => `payroll|${vaultId}|payslip-key|${uid}|private-key`,
};

async function seal(key: CryptoKey, plain: Bytes, aad: string): Promise<SealedBox> {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, plain);
  return { iv: toB64(iv), ct: toB64(ct) };
}

async function open(key: CryptoKey, box: SealedBox, aad: string): Promise<Bytes> {
  try {
    const pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromB64(box.iv), additionalData: te.encode(aad) },
      key,
      fromB64(box.ct),
    );
    return new Uint8Array(pt);
  } catch {
    throw new VaultError('wrong-key', "This data can't be opened with your key.");
  }
}

async function hkdfAesKey(secret: Bytes, info: string, usages: KeyUsage[]): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: te.encode(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

/** Only the curve point — no `key_ops`/`ext`, so the same key always serialises the same way. */
function publicJwk(jwk: JsonWebKey): JsonWebKey {
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

// ─── Passkeys (WebAuthn PRF) ──────────────────────────────────────────────────

interface PrfOutput {
  enabled?: boolean;
  results?: { first?: ArrayBuffer };
}

function prfExtension(salt: Bytes): AuthenticationExtensionsClientInputs {
  return { prf: { eval: { first: salt } } } as unknown as AuthenticationExtensionsClientInputs;
}

function readPrf(cred: PublicKeyCredential): PrfOutput | undefined {
  return (cred.getClientExtensionResults() as { prf?: PrfOutput }).prf;
}

function webAuthnFailure(e: unknown): never {
  if (e instanceof VaultError) throw e;
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') {
    throw new VaultError('cancelled', 'The fingerprint check was cancelled or timed out.');
  }
  if (name === 'SecurityError') {
    throw new VaultError('unsupported', 'Passkeys only work on https pages (or localhost).');
  }
  if (name === 'NotSupportedError') throw new VaultError('prf-unsupported', PRF_UNSUPPORTED);
  throw new VaultError('unsupported', (e as Error | null)?.message || 'The passkey request failed.');
}

export function passkeysAvailable(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && 'PublicKeyCredential' in window;
}

/** "Touch ID", "Windows Hello" or a generic name, for button labels. */
export function unlockMethodLabel(): string {
  if (typeof navigator === 'undefined') return 'your passkey';
  const ua = navigator.userAgent;
  if (/Macintosh|Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua)) return 'Touch ID';
  if (/Windows/.test(ua)) return 'Windows Hello';
  if (/iPhone|iPad/.test(ua)) return 'Face ID';
  return 'your passkey';
}

async function evaluatePasskey(credentialId: string, salt: Bytes): Promise<Bytes> {
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: fromB64(credentialId) }],
        userVerification: 'required',
        timeout: 120_000,
        extensions: prfExtension(salt),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    webAuthnFailure(e);
  }
  const first = cred ? readPrf(cred)?.results?.first : undefined;
  if (!first) throw new VaultError('prf-unsupported', PRF_UNSUPPORTED);
  return new Uint8Array(first);
}

async function createPasskey(opts: {
  email: string;
  displayName: string;
  vaultId: string;
  purpose?: 'vault' | 'payslips';
}): Promise<{ credentialId: string; prfSalt: Bytes; secret: Bytes; rpId: string }> {
  if (!passkeysAvailable()) {
    throw new VaultError('unsupported', 'Passkeys need a current browser on an https page (or localhost).');
  }
  const prfSalt = randomBytes(32);
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        // No rp.id: the passkey belongs to this exact host, so no other
        // bosscoderacademy.com site can ask it for the same secret.
        rp: { name: opts.purpose === 'payslips' ? 'Bosscoder Payslips' : 'Bosscoder Payroll Vault' },
        user: {
          id: randomBytes(16),
          name: opts.email,
          displayName:
            opts.purpose === 'payslips'
              ? `${opts.displayName} — my payslips`
              : `${opts.displayName} — payroll vault (${opts.vaultId})`,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
        attestation: 'none',
        timeout: 120_000,
        extensions: prfExtension(prfSalt),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    webAuthnFailure(e);
  }
  if (!cred) throw new VaultError('cancelled', 'No passkey was created.');
  const prf = readPrf(cred);
  const first = prf?.results?.first;
  if (!first && !prf?.enabled) throw new VaultError('prf-unsupported', PRF_UNSUPPORTED);
  const credentialId = toB64(cred.rawId);
  // Most authenticators only say "PRF enabled" at creation; reading the secret takes a second touch.
  const secret = first ? new Uint8Array(first) : await evaluatePasskey(credentialId, prfSalt);
  return { credentialId, prfSalt, secret, rpId: location.hostname };
}

// ─── Members ──────────────────────────────────────────────────────────────────

/** 48-bit hash of a public key, shown as `A1B2-C3D4-E5F6` and compared out loud before approving. */
export async function safetyCodeFor(publicKey: JsonWebKey): Promise<string> {
  const h = hex(await subtle().digest('SHA-256', te.encode(`${publicKey.x}.${publicKey.y}`)))
    .slice(0, 12)
    .toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
}

/**
 * Creates a passkey (one or two touches) and a fresh ECDH key pair for this
 * person; the private half leaves the browser only sealed by the passkey.
 */
export async function enrolMember(opts: {
  vaultId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<PayrollMemberEnrolment> {
  const pk = await createPasskey(opts);
  try {
    const keys = await memberKeysFromSecret(pk.secret, opts.vaultId, opts.uid);
    return { credentialId: pk.credentialId, prfSalt: toB64(pk.prfSalt), rpId: pk.rpId, ...keys };
  } finally {
    pk.secret.fill(0);
  }
}

/** The passkey-independent half of enrolment: a key pair whose private half is sealed by `secret`. */
export async function memberKeysFromSecret(
  secret: Bytes,
  vaultId: string,
  uid: string,
): Promise<Pick<PayrollMemberEnrolment, 'publicKey' | 'safetyCode' | 'sealedPrivateKey'>> {
  const wrapKey = await hkdfAesKey(secret, 'member-private-key', ['encrypt']);
  const pair = (await subtle().generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey));
  const publicKey = publicJwk(await subtle().exportKey('jwk', pair.publicKey));
  const sealedPrivateKey = await seal(wrapKey, pkcs8, AAD.memberPrivateKey(vaultId, uid));
  pkcs8.fill(0);
  return { publicKey, safetyCode: await safetyCodeFor(publicKey), sealedPrivateKey };
}

/** Seals the vault key so only `memberPublicKey`'s owner can open it. */
export async function sealVaultKeyForMember(
  rawVaultKey: Bytes,
  memberPublicKey: JsonWebKey,
  vaultId: string,
  uid: string,
): Promise<SealedForMember> {
  const eph = (await subtle().generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const theirs = await subtle().importKey('jwk', publicJwk(memberPublicKey), ECDH, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: theirs }, eph.privateKey, 256));
  const boxKey = await hkdfAesKey(shared, 'member-vault-key', ['encrypt']);
  shared.fill(0);
  const box = await seal(boxKey, rawVaultKey, AAD.memberVaultKey(vaultId, uid));
  return { ...box, epk: publicJwk(await subtle().exportKey('jwk', eph.publicKey)) };
}

/**
 * The fingerprint step: asks the passkey for its secret, opens this member's
 * private key, then the vault key. Returns the raw vault key — callers import
 * it with `importVaultKey` and wipe the bytes.
 */
export async function openVaultKeyWithPasskey(member: PayrollMember, vaultId: string): Promise<Bytes> {
  if (member.rpId !== location.hostname) {
    throw new VaultError(
      'wrong-site',
      `Your payroll passkey was made on ${member.rpId}. Open the vault there, or use the recovery key to set up this site.`,
    );
  }
  if (!member.sealedVaultKey) throw new VaultError('wrong-key', 'You have not been given the vault key yet.');

  const secret = await evaluatePasskey(member.credentialId, fromB64(member.prfSalt));
  try {
    return await openVaultKeyWithSecret(member, secret, vaultId);
  } finally {
    secret.fill(0);
  }
}

/** The passkey-independent half of unlocking: `secret` is the passkey's PRF output. */
export async function openVaultKeyWithSecret(
  member: Pick<PayrollMember, 'uid' | 'sealedPrivateKey' | 'sealedVaultKey'>,
  secret: Bytes,
  vaultId: string,
): Promise<Bytes> {
  if (!member.sealedVaultKey) throw new VaultError('wrong-key', 'You have not been given the vault key yet.');
  const wrapKey = await hkdfAesKey(secret, 'member-private-key', ['decrypt']);
  const pkcs8 = await open(wrapKey, member.sealedPrivateKey, AAD.memberPrivateKey(vaultId, member.uid));
  const privateKey = await subtle().importKey('pkcs8', pkcs8, ECDH, false, ['deriveBits']);
  pkcs8.fill(0);

  const epk = await subtle().importKey('jwk', member.sealedVaultKey.epk, ECDH, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: epk }, privateKey, 256));
  const boxKey = await hkdfAesKey(shared, 'member-vault-key', ['decrypt']);
  shared.fill(0);
  return open(boxKey, member.sealedVaultKey, AAD.memberVaultKey(vaultId, member.uid));
}

// ─── Vault key ────────────────────────────────────────────────────────────────

export function newVaultKeyBytes(): Bytes {
  return randomBytes(32);
}

/** Non-extractable: page code can use it to encrypt/decrypt but can never read its bytes. */
export function importVaultKey(raw: Bytes): Promise<CryptoKey> {
  return subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** A one-way fingerprint of the vault key. Matching it on unlock proves nobody swapped the key. */
export async function keyCheckOf(raw: Bytes, vaultId: string): Promise<string> {
  return (await sha256Hex(concat(te.encode(`payroll|${vaultId}|key-check|`), raw))).slice(0, 32);
}

// ─── Recovery key ─────────────────────────────────────────────────────────────

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford: no I, L, O, U
const RECOVERY_BYTES = 20; // 160 bits → 32 characters

function base32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function unbase32(text: string): Bytes | null {
  const clean = text
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (clean.length !== Math.ceil((RECOVERY_BYTES * 8) / 5)) return null;
  const out = new Uint8Array(RECOVERY_BYTES);
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      if (i < out.length) out[i++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

/** e.g. `7K2M-9QXD-...` (8 groups of 4). Shown once at setup; never stored. */
export function newRecoveryKey(): { bytes: Bytes; display: string } {
  const bytes = randomBytes(RECOVERY_BYTES);
  const display = base32(bytes).match(/.{1,4}/g)!.join('-');
  return { bytes, display };
}

export async function sealWithRecoveryKey(rawVaultKey: Bytes, recovery: Bytes, vaultId: string): Promise<SealedBox> {
  const key = await hkdfAesKey(recovery, 'recovery', ['encrypt']);
  return seal(key, rawVaultKey, AAD.recovery(vaultId));
}

export async function openWithRecoveryKey(box: SealedBox, recoveryText: string, vaultId: string): Promise<Bytes> {
  const bytes = unbase32(recoveryText);
  if (!bytes) throw new VaultError('bad-recovery-key', 'That recovery key is the wrong length — it has 32 letters and digits.');
  const key = await hkdfAesKey(bytes, 'recovery', ['decrypt']);
  bytes.fill(0);
  try {
    return await open(key, box, AAD.recovery(vaultId));
  } catch {
    throw new VaultError('bad-recovery-key', "That recovery key doesn't open this vault.");
  }
}

// ─── Monthly payroll ──────────────────────────────────────────────────────────

/** Ciphertext is padded to 4 KB steps so its size doesn't reveal headcount. */
const PAD = 4096;
/** Firestore caps a document at 1 MiB; base64 adds a third. */
const MAX_PADDED = 640 * 1024;

async function sealPadded(key: CryptoKey, payload: unknown, aad: string): Promise<{ box: SealedBox; sizeBytes: number }> {
  const json = te.encode(JSON.stringify(payload));
  const total = Math.ceil((json.length + 4) / PAD) * PAD;
  if (total > MAX_PADDED) {
    throw new VaultError('too-large', 'This file is too large for one month (over ~600 KB). Remove unused columns and try again.');
  }
  const buf = new Uint8Array(total);
  new DataView(buf.buffer).setUint32(0, json.length);
  buf.set(json, 4);
  const box = await seal(key, buf, aad);
  buf.fill(0);
  return { box, sizeBytes: total };
}

async function openPadded<T>(key: CryptoKey, box: SealedBox, aad: string): Promise<T> {
  const buf = await open(key, box, aad);
  const len = new DataView(buf.buffer).getUint32(0);
  if (len > buf.length - 4) throw new VaultError('wrong-key', 'This month’s data is damaged.');
  return JSON.parse(td.decode(buf.subarray(4, 4 + len))) as T;
}

export function encryptRun(vaultKey: CryptoKey, vaultId: string, month: string, payload: unknown) {
  return sealPadded(vaultKey, payload, AAD.run(vaultId, month));
}

export function decryptRun<T>(vaultKey: CryptoKey, vaultId: string, month: string, box: SealedBox): Promise<T> {
  return openPadded<T>(vaultKey, box, AAD.run(vaultId, month));
}

/** A month's payroll being prepared — same vault key, its own label, so a draft can't pass for a finished month. */
export function encryptDraft(vaultKey: CryptoKey, vaultId: string, month: string, payload: unknown) {
  return sealPadded(vaultKey, payload, AAD.draft(vaultId, month));
}

export function decryptDraft<T>(vaultKey: CryptoKey, vaultId: string, month: string, box: SealedBox): Promise<T> {
  return openPadded<T>(vaultKey, box, AAD.draft(vaultId, month));
}

/** A month's one-off payments, under their own label. */
export function encryptPayments(vaultKey: CryptoKey, vaultId: string, month: string, payload: unknown) {
  return sealPadded(vaultKey, payload, AAD.payments(vaultId, month));
}

export function decryptPayments<T>(vaultKey: CryptoKey, vaultId: string, month: string, box: SealedBox): Promise<T> {
  return openPadded<T>(vaultKey, box, AAD.payments(vaultId, month));
}

/** The salary master: each person's fixed salary, PF and TDS, which every new month starts from. */
export function encryptMaster(vaultKey: CryptoKey, vaultId: string, payload: unknown) {
  return sealPadded(vaultKey, payload, AAD.master(vaultId));
}

export function decryptMaster<T>(vaultKey: CryptoKey, vaultId: string, box: SealedBox): Promise<T> {
  return openPadded<T>(vaultKey, box, AAD.master(vaultId));
}

// ─── Payslips ─────────────────────────────────────────────────────────────────

/** Payslip boxes are padded to 1 KB steps so their size says little about the row. */
const SLIP_PAD = 1024;
const SLIP_MAX = 64 * 1024;

function padJson(payload: unknown, step: number, max: number): Bytes {
  const json = te.encode(JSON.stringify(payload));
  const total = Math.ceil((json.length + 4) / step) * step;
  if (total > max) throw new VaultError('too-large', 'One person’s payroll row is unusually large. Remove unused columns and try again.');
  const buf = new Uint8Array(total);
  new DataView(buf.buffer).setUint32(0, json.length);
  buf.set(json, 4);
  return buf;
}

function unpadJson<T>(buf: Bytes): T {
  const len = new DataView(buf.buffer, buf.byteOffset).getUint32(0);
  if (len > buf.length - 4) throw new VaultError('wrong-key', 'This payslip is damaged.');
  return JSON.parse(td.decode(buf.subarray(4, 4 + len))) as T;
}

function checkRecord(rec: PayslipRecord, employeeId: string, month: string): PayslipRecord {
  // The box opened, so it is authentic — but make sure it is the one we asked for.
  if (rec?.v !== 1 || rec.employeeId !== employeeId || rec.month !== month) {
    throw new VaultError('wrong-key', 'This payslip belongs to a different person or month.');
  }
  return rec;
}

/** HR's copy, sealed with the vault key. */
export async function sealPayslipForHr(vaultKey: CryptoKey, vaultId: string, rec: PayslipRecord): Promise<SealedBox> {
  const buf = padJson(rec, SLIP_PAD, SLIP_MAX);
  try {
    return await seal(vaultKey, buf, AAD.slipHr(vaultId, rec.employeeId, rec.month));
  } finally {
    buf.fill(0);
  }
}

export async function openPayslipForHr(
  vaultKey: CryptoKey,
  vaultId: string,
  employeeId: string,
  month: string,
  box: SealedBox,
): Promise<PayslipRecord> {
  const buf = await open(vaultKey, box, AAD.slipHr(vaultId, employeeId, month));
  try {
    return checkRecord(unpadJson<PayslipRecord>(buf), employeeId, month);
  } finally {
    buf.fill(0);
  }
}

/**
 * The employee's copy: sealed in HR's browser to the employee's own public key,
 * so only their passkey can open it. Refuses a key whose id doesn't match its
 * public key — the server can't relabel one key as another.
 */
export async function sealPayslipForEmployee(
  rec: PayslipRecord,
  key: PayslipKeyPublic,
  vaultId: string,
): Promise<SealedForEmployee> {
  if (key.employeeId !== rec.employeeId) throw new VaultError('key-mismatch', 'That payslip key belongs to someone else.');
  if ((await safetyCodeFor(key.publicKey)) !== key.keyId) {
    throw new VaultError('key-mismatch', 'A payslip key failed its check — not sharing with it.');
  }
  const eph = (await subtle().generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const theirs = await subtle().importKey('jwk', publicJwk(key.publicKey), ECDH, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: theirs }, eph.privateKey, 256));
  const boxKey = await hkdfAesKey(shared, 'payslip', ['encrypt']);
  shared.fill(0);
  const buf = padJson(rec, SLIP_PAD, SLIP_MAX);
  try {
    const box = await seal(boxKey, buf, AAD.slipSelf(vaultId, rec.employeeId, rec.month, key.keyId));
    return { ...box, epk: publicJwk(await subtle().exportKey('jwk', eph.publicKey)), keyId: key.keyId };
  } finally {
    buf.fill(0);
  }
}

/** Sets up an employee's payslip key: a passkey (one or two touches) and a fresh key pair sealed by it. */
export async function enrolPayslipKey(opts: {
  vaultId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<PayslipKeyEnrolment> {
  const pk = await createPasskey({ ...opts, purpose: 'payslips' });
  try {
    const keys = await payslipKeysFromSecret(pk.secret, opts.vaultId, opts.uid);
    return { credentialId: pk.credentialId, prfSalt: toB64(pk.prfSalt), rpId: pk.rpId, ...keys };
  } finally {
    pk.secret.fill(0);
  }
}

export async function payslipKeysFromSecret(
  secret: Bytes,
  vaultId: string,
  uid: string,
): Promise<Pick<PayslipKeyEnrolment, 'publicKey' | 'keyId' | 'sealedPrivateKey'>> {
  const wrapKey = await hkdfAesKey(secret, 'payslip-private-key', ['encrypt']);
  const pair = (await subtle().generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey));
  const publicKey = publicJwk(await subtle().exportKey('jwk', pair.publicKey));
  const sealedPrivateKey = await seal(wrapKey, pkcs8, AAD.slipKeyPrivate(vaultId, uid));
  pkcs8.fill(0);
  return { publicKey, keyId: await safetyCodeFor(publicKey), sealedPrivateKey };
}

/** The employee's fingerprint step: returns their private key (non-extractable) for opening payslips. */
export async function openPayslipKey(key: PayslipKey, vaultId: string): Promise<CryptoKey> {
  if (key.rpId !== location.hostname) {
    throw new VaultError('wrong-site', `Your payslip passkey was made on ${key.rpId}. Open your payslips there, or set up access again here.`);
  }
  const secret = await evaluatePasskey(key.credentialId, fromB64(key.prfSalt));
  try {
    return await openPayslipKeyWithSecret(key, secret, vaultId);
  } finally {
    secret.fill(0);
  }
}

/**
 * Opens the private key and checks it belongs to the public key on record. A
 * mismatch means someone replaced the record (payslips HR shared since then
 * were sealed to their key, not yours) — say so loudly.
 */
export async function openPayslipKeyWithSecret(
  key: Pick<PayslipKey, 'uid' | 'publicKey' | 'sealedPrivateKey'>,
  secret: Bytes,
  vaultId: string,
): Promise<CryptoKey> {
  const wrapKey = await hkdfAesKey(secret, 'payslip-private-key', ['decrypt']);
  const pkcs8 = await open(wrapKey, key.sealedPrivateKey, AAD.slipKeyPrivate(vaultId, key.uid));
  try {
    const probe = await subtle().importKey('pkcs8', pkcs8, ECDH, true, ['deriveBits']);
    const jwk = await subtle().exportKey('jwk', probe);
    if (jwk.x !== key.publicKey.x || jwk.y !== key.publicKey.y) {
      throw new VaultError('key-mismatch', 'Your payslip key on record was changed by someone else. Tell HR straight away.');
    }
    return await subtle().importKey('pkcs8', pkcs8, ECDH, false, ['deriveBits']);
  } finally {
    pkcs8.fill(0);
  }
}

export async function openPayslipForEmployee(
  privateKey: CryptoKey,
  vaultId: string,
  employeeId: string,
  month: string,
  box: SealedForEmployee,
): Promise<PayslipRecord> {
  const epk = await subtle().importKey('jwk', publicJwk(box.epk), ECDH, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: epk }, privateKey, 256));
  const boxKey = await hkdfAesKey(shared, 'payslip', ['decrypt']);
  shared.fill(0);
  const buf = await open(boxKey, box, AAD.slipSelf(vaultId, employeeId, month, box.keyId));
  try {
    return checkRecord(unpadJson<PayslipRecord>(buf), employeeId, month);
  } finally {
    buf.fill(0);
  }
}
