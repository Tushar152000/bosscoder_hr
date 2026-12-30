# Payroll vault (`/payroll`)

HR uploads Razorpay payroll CSVs. They are encrypted **in the browser** and
opened with the uploader's passkey (Touch ID / Windows Hello). The server,
Firestore and developers only ever hold ciphertext.

## How it works

```
passkey ──WebAuthn PRF──► 32-byte secret (only that device, after a fingerprint)
   └─HKDF──► member wrap key ──AES-GCM──► member's ECDH private key
                                             └─ECDH + HKDF──► vault key (AES-256)
vault key ──AES-GCM──► one sealed box per pay month
printed recovery key ──HKDF──► a second copy of the vault key
```

- Code: `src/lib/payroll/vault-crypto.ts` (all crypto, browser only),
  `src/lib/payroll/csv.ts` (parsing and column detection, browser only),
  `src/app/(app)/payroll/actions.ts` (stores and returns ciphertext only).
- Firestore: `hr_payroll_vaults/{vaultId}` with `members/{uid}` and
  `runs/{YYYY-MM}`. Client access is denied in `firestore.rules`.
- Every box carries additional data naming its vault, member and month, so a
  box copied onto another record won't open. Month boxes are padded to 4 KB
  steps, so their size doesn't reveal headcount.
- Each browser checks `keyCheck` on unlock and pins it in localStorage, so a
  swapped vault key is caught.
- New members are approved by an existing member, who compares a **safety
  code** (a hash of the newcomer's public key) out loud before approving.
- The page has a strict Content-Security-Policy (`next.config.js`) and forces a
  full page load so that policy applies. It auto-locks after 10 idle minutes,
  or after 2 minutes in a background tab.
- Audit log actions: `payroll.vault_create`, `unlock`, `upload`, `view`,
  `delete`, `member_request`, `member_approve`, `member_remove`,
  `member_recover`, `recovery_rotate`.

## Make payment

One-off payments between payrolls (reimbursement, bonus, arrears, anything typed),
one sealed box per month at `payments/{YYYY-MM}`. Code: `src/lib/payroll/payments.ts`
and `src/components/payroll/payments-panel.tsx`.

- It keeps the record and works out TDS. The money is sent from Razorpay.
- Reimbursements and salary advances have no TDS. Interns are grossed up for 2%.
  Full-time new regime: the extra tax the payment causes, at most 31.2% of it; the
  rest is spread by the monthly payroll. Old regime and contractors: HR types it.
- Only payments marked as paid count in Prepare payroll's TDS. They are read from
  the payments boxes each time, never copied into the salary master.
- They don't show in employees' My Pay.

## Environments

| Where | Vault id | Notes |
|---|---|---|
| `next dev` (localhost) | `dev` | Developer test vault |
| hr-staging (`APP_ENV=staging`) | `staging` | Same Firestore as prod, separate vault |
| production | `main` | **HR's real vault** |

Override with `PAYROLL_VAULT_ID`. Passkeys are bound to the exact hostname, so
a passkey made on localhost or staging can't open production.

`PAYROLL_ALLOWED_EMAILS` (comma-separated) decides who sees the page. Unset
means the feature is off. Being on the list only shows the page; reading
payroll still needs an approved passkey.

## Going live (production)

1. **Never add a developer to the `main` vault.** That would let a developer
   read payroll.
2. Allow HR only. gcloud needs the `^;^` delimiter because the value contains
   commas:
   ```bash
   gcloud run services update bosscoder-hr --region=asia-south1 \
     --update-env-vars='^;^PAYROLL_ALLOWED_EMAILS=hr1@bosscoderacademy.com,hr2@bosscoderacademy.com'
   ```
3. The first HR person opens https://hr.bosscoderacademy.com/payroll, clicks
   **Create vault**, and prints the recovery key. The founders keep the paper.
4. Other HR people click **Set up Touch ID**. The first person approves them
   after comparing safety codes on a call.
5. Protect `src/lib/payroll/`, `src/components/payroll/`,
   `src/app/(app)/payroll/` and `next.config.js` with CODEOWNERS (a founder)
   and branch protection. Anyone who can change this code could ship a version
   that copies data after unlock.

## What it does not protect against

- Someone who can deploy modified code (see step 5 above).
- An HR laptop with a known login password (passkeys accept it instead of a
  fingerprint), a shared Apple ID or Microsoft account, or browser extensions
  allowed to read all websites. The "Before you start" checklist on the page
  covers these.
- Plain copies: the original CSV, **Download CSV** exports, and the recovery
  key file.

## Browser support

PRF passkeys work in Chrome and Safari on macOS with Touch ID, in Chrome and
Edge on recent Windows 11 with Windows Hello, and with hardware keys such as a
YubiKey. Unsupported setups show a clear error at setup.
