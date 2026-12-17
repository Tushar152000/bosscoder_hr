import { requireUser } from '@/lib/auth/guard';
import { isPrivileged, type Permission } from '@/lib/auth/roles';
import { displayPhotoURL, getHrUser } from '@/lib/firestore/users';
import { getDocumentsForUser } from '@/lib/firestore/documents';
import { getEmployeeByUserUid } from '@/lib/firestore/employees';
import { KeyRound, Pencil, ShieldCheck, UserCircle2, UserRound, type LucideIcon } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { AvatarUploader } from '@/components/settings/avatar-uploader';
import { DocumentsSection } from '@/components/settings/documents-section';
import Link from 'next/link';
import type { DocumentRecord } from '@/components/settings/documents-section';

export const metadata = { title: 'Account · Settings' };

const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  manage_employees: 'Create, edit, and remove employees.',
  manage_review_cycles: 'Open, close, and configure evaluation cycles.',
  view_compensation: 'View salary, ESOPs, and bank details.',
  view_personal_documents: "View employees' personal documents (PAN, Aadhaar, address).",
  manage_offer_letters: 'Generate and revoke offer letters.',
  manage_roles: 'Assign roles and permissions to other users.',
  view_audit_log: 'View the platform audit log.',
};

const ROLE_LABELS: Record<string, string> = {
  founder: 'Founder',
  hr: 'HR',
  manager: 'Manager',
  employee: 'Employee',
};

export default async function AccountPage() {
  const user = await requireUser();
  const [hrUser, rawDocs, me] = await Promise.all([
    getHrUser(user.uid),
    getDocumentsForUser(user.uid),
    getEmployeeByUserUid(user.uid),
  ]);

  const photoURL = displayPhotoURL(hrUser, user.photoURL);
  const displayName = user.displayName ?? user.email;

  // True only when the user has uploaded a custom photo via the app.
  // hrUser.photoURL is overwritten with the Google OAuth picture on every login,
  // so we distinguish by URL prefix: custom uploads go to Firebase Storage.
  const hasCustomPhoto = hrUser?.photoURL?.startsWith('https://storage.googleapis.com/') ?? false;

  const initialDocs: DocumentRecord[] = rawDocs.map((d) => ({
    docType: d.docType,
    fileName: d.fileName,
    fileUrl: d.fileUrl,
    uploadedAt: d.uploadedAt?.toISOString() ?? null,
  }));

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs items={[{ label: 'Settings' }]} className="mb-1.5" />
        <h1 className="text-[22px] font-bold tracking-tight text-[#202658]">Account</h1>
        <p className="text-[13px] text-slate-500 mt-0.5">Your profile, documents and platform access.</p>
      </div>

      {!hasCustomPhoto && (
        <div className="flex items-start gap-3 rounded-2xl border border-sky-200/80 bg-gradient-to-r from-sky-50 via-[#F3F8FF] to-white px-4 py-3.5">
          <div className="w-8 h-8 rounded-lg bg-sky-100 border border-sky-200 flex items-center justify-center shrink-0 mt-0.5">
            <UserCircle2 className="w-4 h-4 text-sky-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-sky-900">Add a profile photo</p>
            <p className="text-[12px] text-sky-700 mt-0.5 leading-relaxed">
              A photo helps your teammates recognise you across the directory and reviews.
              Click your avatar in the <span className="font-medium">Profile</span> section below to upload one.
            </p>
          </div>
        </div>
      )}

      <SectionCard icon={UserRound} tone="blue" title="Profile" subtitle="Your photo, name and employee details">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <AvatarUploader
            uid={user.uid}
            photoURL={photoURL}
            displayName={user.displayName}
            email={user.email}
          />
          <div className="min-w-0 sm:border-l sm:border-slate-100 sm:pl-5">
            <p className="truncate text-[17px] font-semibold text-slate-900">{displayName}</p>
            <p className="mt-0.5 truncate text-[12.5px] text-slate-500">{user.email}</p>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <ProfileRow label="Display name" value={displayName} />
          <ProfileRow label="Email" value={user.email} copyable />
          {me && (
            <>
              <ProfileRow label="Employee ID" value={me.employeeCode ?? 'Not set — ask HR'} copyable={!!me.employeeCode} />
              <ProfileRow label="Company" value={me.company ?? '—'} />
              <ProfileRow label="Charter" value={me.charter ?? '—'} />
              {isPrivileged(user.roles) && (
                <ProfileRow label="Payroll run company" value={me.payrollCompany ?? '—'} />
              )}
            </>
          )}
        </dl>
      </SectionCard>

      <DocumentsSection initialDocs={initialDocs} />

      {me && (
        <SectionCard icon={UserRound} tone="blue" title="Personal details" subtitle="Phone, date of birth, ID numbers, address, family and emergency contact">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-slate-600">These now live on your profile, so everything about you is in one place.</p>
            <Link
              href="/profile/edit"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg bg-[#0C447C] px-3.5 py-2 text-[12px] font-semibold text-white transition hover:bg-[#0a3a6b] sm:self-auto"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit on My profile
            </Link>
          </div>
        </SectionCard>
      )}

      <SectionCard icon={ShieldCheck} tone="violet" title="Roles" subtitle="Assigned by HR or founders — contact them to request changes">
        <div>
          {user.roles.length === 0 ? (
            <p className="text-[13px] text-slate-400">No roles assigned.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {user.roles.map((role) => (
                <span
                  key={role}
                  className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#E6F1FB] text-[#0C447C] border border-[#C3D9EF]"
                >
                  {ROLE_LABELS[role] ?? role}
                </span>
              ))}
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard icon={KeyRound} tone="amber" title="Permissions" subtitle="What your roles let you do · read-only" flush>
        <div className="divide-y divide-slate-100">
          {user.permissions.length === 0 ? (
            <p className="px-4 md:px-5 py-4 text-[13px] text-slate-400">No extra permissions.</p>
          ) : (
            user.permissions.map((perm) => (
              <div key={perm} className="px-4 md:px-5 py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-4">
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-slate-700 font-mono break-all">{perm}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {PERMISSION_DESCRIPTIONS[perm as Permission] ?? ''}
                  </p>
                </div>
                <span className="self-start shrink-0 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Granted
                </span>
              </div>
            ))
          )}
        </div>
      </SectionCard>
    </div>
  );
}

const TONES = {
  blue: 'bg-[#E6F1FB] text-[#0C447C]',
  violet: 'bg-[#EEEDFE] text-[#534AB7]',
  amber: 'bg-[#FEF3E7] text-[#B45309]',
} as const;

/** A card with a header (coloured icon, title, subtitle) and content. `flush` drops the body padding. */
function SectionCard({
  icon: Icon,
  tone,
  title,
  subtitle,
  flush,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  subtitle?: string;
  flush?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.05)]">
      <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 md:px-5">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TONES[tone]}`}>
          <Icon size={16} strokeWidth={2.2} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-[#202658]">{title}</h2>
          {subtitle && <p className="text-[11.5px] text-slate-500">{subtitle}</p>}
        </div>
      </header>
      <div className={flush ? '' : 'px-4 py-4 md:px-5 md:py-5'}>{children}</div>
    </section>
  );
}

function ProfileRow({
  label,
  value,
  copyable,
}: {
  label: string;
  value: string;
  copyable?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
      <div className="min-w-0">
        <dt className="text-[11.5px] font-medium text-slate-500">{label}</dt>
        <dd className="mt-0.5 truncate text-[13.5px] font-medium text-slate-900">{value}</dd>
      </div>
      {copyable && <CopyButton value={value} />}
    </div>
  );
}
