import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Briefcase, Building2, CalendarDays, Contact, History, IdCard, Lock, MapPin, Network, Pencil, PhoneCall, UserRound, Users, type LucideIcon } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { canEditEmployees, canViewEmployee, canViewSensitiveFor } from '@/lib/auth/employee-access';
import { isPrivileged } from '@/lib/auth/roles';
import { getEmployeeById, getEmployeeFull, listEmployees } from '@/lib/firestore/employees';
import { getHrUser, listHrUsers } from '@/lib/firestore/users';
import { getIdDocuments } from '@/lib/firestore/documents';
import { getOnboarding } from '@/lib/firestore/onboarding';
import { documentOwnerKey } from '@/lib/documents-config';
import { OnboardingPanel } from '@/components/onboarding/onboarding-panel';
import type { OnboardingSummary } from '@/types/onboarding';
import { IdentityDocuments, type IdDocument } from '@/components/employees/identity-documents';
import { ProfileAvatarUpload } from '@/components/home/profile-avatar-upload';
import { ProfileCompletionCard } from '@/components/profile/profile-completion-card';
import { getProfileCompletion } from '@/lib/profile-completion';
import { OccasionBackdrop, OccasionChip } from '@/components/celebrations/occasion-avatar';
import { occasionToday, previewOccasion } from '@/lib/celebrations/today';
import { writeAuditLog } from '@/lib/audit';
import { initials } from '@/lib/utils';
import { formatDate } from '@/lib/format';
import { colorForName } from '@/lib/directory/colors';
import { DeactivateEmployeeButton, DeleteEmployeeButton } from '@/components/employees/employee-actions';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import type { AddressFields, EmployeeFull, EmployeeStatus, EmploymentType } from '@/types/employee';
import { formatPhone } from '@/lib/phone';

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; celebrate?: string }>;
}

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const e = await getEmployeeById(id);
  return { title: e ? e.displayName : 'Employee' };
}

export default async function EmployeeDetailPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const { id } = await params;
  const { msg, celebrate } = await searchParams;
  const employee = await getEmployeeById(id);
  if (!employee) notFound();

  if (!(await canViewEmployee(user, employee))) redirect('/directory');

  let sensitive: EmployeeFull | null = null;
  if (await canViewSensitiveFor(user, employee)) {
    sensitive = await getEmployeeFull(id);
    if (sensitive) {
      await writeAuditLog({
        actorUid: user.uid,
        actorEmail: user.email,
        action: 'employee.read_sensitive',
        resource: { type: 'employee', id: employee.employeeId },
      });
    }
  }

  const canEdit = canEditEmployees(user);
  const isMe = !!employee.userUid && employee.userUid === user.uid;
  const [manager, directReports, hrUser, allHrUsers, idDocs, onboarding, completion] = await Promise.all([
    employee.managerId ? getEmployeeById(employee.managerId) : Promise.resolve(null),
    listEmployees({ managerId: employee.employeeId, status: 'any', limit: 200 }),
    employee.userUid ? getHrUser(employee.userUid) : Promise.resolve(null),
    listHrUsers(),
    sensitive ? getIdDocuments(documentOwnerKey(employee)) : Promise.resolve([]),
    canEdit ? getOnboarding(employee.employeeId) : Promise.resolve(null),
    isMe ? getProfileCompletion(employee.employeeId) : Promise.resolve(null),
  ]);
  const avatarColor = colorForName(employee.displayName);
  const occasion = employee.active
    ? previewOccasion(celebrate, employee.joiningDate) ?? occasionToday(employee)
    : null;
  const photoURL = hrUser?.photoURL ?? null;
  const reportPhotoByUid = new Map(
    allHrUsers.filter((u) => u.photoURL).map((u) => [u.uid, u.photoURL as string]),
  );

  return (
    <div className="px-6 md:px-10 py-5 space-y-5">
      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-[#A4DFC4] bg-[#E1F5EE] px-4 py-3 text-[12px] text-[#0F6E56]">
          <Pencil size={13} className="shrink-0" />
          {msg}
        </div>
      )}
      {/* Breadcrumb */}
      <Breadcrumbs items={[{ label: 'Directory', href: '/directory' }, { label: employee.displayName }]} />

      {/* Header card */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_8px_-2px_rgba(15,35,104,0.08)]">
        <div className="relative h-20 bg-gradient-to-r from-[#EEF5FF] via-[#E6F0FD] to-[#F6F9FF]">
          {/* Birthday / work anniversary: glow, confetti and balloons behind the header */}
          <OccasionBackdrop occasion={occasion} compact />
        </div>
        <div className="px-5 pb-5 md:px-6">
          <div className="relative -mt-10 flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              {isMe ? (
                <ProfileAvatarUpload
                  size="lg"
                  photoURL={photoURL}
                  userInitials={initials(employee.displayName, employee.email)}
                  avatarBg={avatarColor}
                />
              ) : photoURL ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoURL}
                  alt={employee.displayName}
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 shrink-0 rounded-2xl object-cover shadow-md ring-4 ring-white"
                />
              ) : (
                <div
                  className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl text-[26px] font-bold text-white shadow-md ring-4 ring-white"
                  style={{ backgroundColor: avatarColor }}
                >
                  {initials(employee.displayName, employee.email)}
                </div>
              )}
              <div className="pb-1">
                <h1 className="text-[20px] font-bold leading-tight text-[#202658] md:text-[22px]">{employee.displayName}</h1>
                <p className="mt-0.5 text-[13px] text-slate-500">
                  {employee.designation || '—'}
                  {employee.department && <> · {employee.department}</>}
                </p>
                {occasion && (
                  <OccasionChip
                    occasion={occasion}
                    own={isMe}
                    firstName={employee.displayName.split(' ')[0]}
                    className="mt-1.5"
                  />
                )}
              </div>
            </div>
            {isMe && !canEdit && (
              <div className="flex flex-wrap items-center gap-2 pb-1">
                <Link
                  href="/profile/edit"
                  className="flex items-center gap-1.5 rounded-lg bg-[#0C447C] px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-[#0a3a6b]"
                >
                  <Pencil size={12} />
                  Edit my details
                </Link>
              </div>
            )}
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pb-1">
                {isMe && (
                  <Link
                    href="/profile/edit"
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <Pencil size={12} />
                    Edit my details
                  </Link>
                )}
                <Link
                  href={`/directory/${employee.employeeId}/edit`}
                  className="flex items-center gap-1.5 rounded-lg bg-[#0C447C] px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-[#0a3a6b]"
                >
                  <Pencil size={12} />
                  Edit
                </Link>
                {employee.active && (
                  <DeactivateEmployeeButton
                    employeeId={employee.employeeId}
                    displayName={employee.displayName}
                  />
                )}
                <DeleteEmployeeButton
                  employeeId={employee.employeeId}
                  displayName={employee.displayName}
                />
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={employee.status} />
            <TypeBadge type={employee.employmentType} />
            {employee.userUid && (
              <span className="inline-flex items-center rounded-full bg-[#E6F1FB] px-2 py-0.5 text-[11px] font-medium text-[#0C447C]">
                Portal linked
              </span>
            )}
          </div>

          {/* Key facts */}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact icon={IdCard} label="Employee ID" value={employee.employeeCode ?? '—'} />
            <Fact icon={Building2} label="Department" value={employee.department || '—'} />
            <Fact icon={CalendarDays} label="Joined" value={formatDate(employee.joiningDate)} />
            <Fact
              icon={UserRound}
              label="Reports to"
              value={
                manager ? (
                  <Link href={`/directory/${manager.employeeId}`} className="text-[#0C447C] hover:underline">
                    {manager.displayName}
                  </Link>
                ) : (
                  '—'
                )
              }
            />
          </div>
        </div>
      </div>

      {completion && <ProfileCompletionCard completion={completion} employeeId={employee.employeeId} />}

      {/* Main grid */}
      <div className="grid lg:grid-cols-[1fr_280px] gap-5 items-start">
        {/* Left column */}
        <div className="space-y-4">
          <Section icon={Briefcase} tone="blue" title="Work & payroll" subtitle="Role, company and charter">
            <FieldGrid>
              <DataRow label="Designation" value={employee.designation || '—'} />
              <DataRow label="Company" value={employee.company ?? '—'} />
              <DataRow label="Charter" value={employee.charter ?? '—'} />
              {isPrivileged(user.roles) && (
                <DataRow label="Payroll run company" value={employee.payrollCompany ?? '—'} />
              )}
              <DataRow label="Employment type" value={EMPLOYMENT_LABEL[employee.employmentType]} />
              {employee.exitDate && <DataRow label="Exit date" value={formatDate(employee.exitDate)} />}
            </FieldGrid>
          </Section>

          <Section icon={Contact} tone="green" title="Contact & personal" subtitle="How to reach them">
            <FieldGrid>
              <DataRow label="Work email" value={employee.email} />
              <DataRow label="Phone" value={employee.phone ? formatPhone(employee.phone) : '—'} />
              {employee.personalEmail && <DataRow label="Personal email" value={employee.personalEmail} />}
              {employee.dateOfBirth && <DataRow label="Birthday" value={birthdayLabel(employee.dateOfBirth)} />}
            </FieldGrid>
          </Section>

          {/* Sensitive section */}
          {sensitive ? (
            <SensitiveCards
              sensitive={sensitive}
              idDocs={idDocs}
              employeeId={employee.employeeId}
              employeeName={employee.displayName}
              canUpload={canEdit || isMe}
              onboarding={onboarding}
            />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                <Lock size={15} className="text-slate-400 shrink-0" />
                <div>
                  <p className="text-[12px] font-medium text-slate-700">
                    Sensitive fields are encrypted
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Identity documents, addresses, family and emergency contact are visible to HR &amp; founders only.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-4">
          {canEdit && employee.active && (
            <OnboardingPanel
              employeeId={employee.employeeId}
              employeeName={employee.displayName}
              defaultEmail={employee.personalEmail ?? employee.email}
              record={onboarding}
              canReview={!!sensitive}
            />
          )}

          {/* Direct reports */}
          <Section
            icon={Network}
            tone="violet"
            title="Direct reports"
            badge={directReports.length > 0 ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{directReports.length}</span>
            ) : undefined}
          >
            {directReports.length === 0 ? (
              <p className="text-[12px] text-slate-400">No direct reports.</p>
            ) : (
              <div className="space-y-0.5">
                {directReports.map((r) => {
                  const rPhoto = r.userUid ? (reportPhotoByUid.get(r.userUid) ?? null) : null;
                  return (
                  <Link
                    key={r.employeeId}
                    href={`/directory/${r.employeeId}`}
                    className="flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-slate-50 transition group"
                  >
                    {rPhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={rPhoto}
                        alt={r.displayName}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold text-white shrink-0"
                        style={{ backgroundColor: colorForName(r.displayName) }}
                      >
                        {initials(r.displayName, r.email)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-slate-900 group-hover:text-[#0C447C] transition truncate">
                        {r.displayName}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{r.designation}</p>
                    </div>
                  </Link>
                  );
                })}
              </div>
            )}
          </Section>

          {/* Managed departments */}
          {employee.managedDepartments.length > 0 && (
            <Section icon={Building2} tone="amber" title="Manages departments">
              <div className="flex flex-wrap gap-1.5">
                {employee.managedDepartments.map((d) => (
                  <span
                    key={d}
                    className="px-2 py-1 bg-[#FAFAF7] border border-slate-200/70 rounded-md text-[11px] text-slate-700"
                  >
                    {d}
                  </span>
                ))}
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: EmployeeStatus }) {
  if (status === 'active')
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E1F5EE] text-[#0F6E56]">
        Active
      </span>
    );
  if (status === 'on-notice')
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700">
        On notice
      </span>
    );
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
      Left
    </span>
  );
}

function TypeBadge({ type }: { type: EmploymentType }) {
  if (type === 'full-time')
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E6F1FB] text-[#0C447C]">
        Full-time
      </span>
    );
  if (type === 'contractor')
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600">
        Contractor
      </span>
    );
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EEEDFE] text-[#534AB7]">
      Intern
    </span>
  );
}

const TONES = {
  blue: 'bg-[#E6F1FB] text-[#0C447C]',
  green: 'bg-[#E1F5EE] text-[#0F6E56]',
  violet: 'bg-[#EEEDFE] text-[#534AB7]',
  amber: 'bg-[#FEF3E7] text-[#B45309]',
  rose: 'bg-[#FDECEF] text-[#BE123C]',
  slate: 'bg-slate-100 text-slate-600',
} as const;

/** A titled card: coloured icon, heading, optional subtitle and badge, then content. */
function Section({
  icon: Icon,
  tone,
  title,
  subtitle,
  badge,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.05)]">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TONES[tone]}`}>
            <Icon size={16} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold text-[#202658]">{title}</h2>
            {subtitle && <p className="text-[11.5px] text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {badge}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function FieldGrid({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 }) {
  return (
    <div className={`grid grid-cols-1 gap-2.5 ${cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>{children}</div>
  );
}

function DataRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
      <p className="text-[11.5px] font-medium text-slate-500">{label}</p>
      <div className="mt-0.5 break-words text-[13.5px] font-medium text-slate-900">{value || '—'}</div>
    </div>
  );
}

/** Header key fact: small icon, label, value. */
function Fact({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
      <Icon size={15} className="shrink-0 text-slate-400" />
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        <div className="truncate text-[13px] font-semibold text-slate-900">{value}</div>
      </div>
    </div>
  );
}

/** "05-15" → "15 May". */
function birthdayLabel(mmdd: string): string {
  const [m, d] = mmdd.split('-').map(Number);
  if (!m || !d) return mmdd;
  return `${d} ${new Date(2000, m - 1, 1).toLocaleString('en-US', { month: 'short' })}`;
}

const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  'full-time': 'Full-time',
  contractor: 'Contractor',
  intern: 'Intern',
};

/** Badge for a protected section: "Decrypted" when it holds data, "Not filled yet" when empty. */
function protectedBadge(hasData: boolean) {
  return hasData ? DECRYPTED_BADGE : EMPTY_BADGE;
}

const EMPTY_BADGE = (
  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500">
    Not filled yet
  </span>
);

const DECRYPTED_BADGE = (
  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-100">
    Decrypted
  </span>
);

function SensitiveCards({
  sensitive,
  idDocs,
  employeeId,
  employeeName,
  canUpload,
  onboarding,
}: {
  sensitive: EmployeeFull;
  idDocs: IdDocument[];
  employeeId: string;
  employeeName: string;
  canUpload: boolean;
  onboarding: OnboardingSummary | null;
}) {
  const prev = sensitive.previousEmployment;
  const hasPrevious = !!(prev.company || prev.managerName || prev.managerPhone || prev.managerEmail);
  const phone = (v: string | null) => (v ? formatPhone(v) : '—');
  const any = (...v: (string | null | undefined)[]) => v.some((x) => !!x);
  const addr = (a: AddressFields) => any(a.line1, a.line2, a.city, a.state, a.pincode);
  const has = {
    identity: any(sensitive.identity.pan, sensitive.identity.aadhaar, sensitive.uan, sensitive.dob) || idDocs.length > 0,
    address: addr(sensitive.address) || addr(sensitive.permanentAddress),
    emergency: any(sensitive.emergencyContact.name, sensitive.emergencyContact.phone, sensitive.emergencyContact.relation),
    family: any(sensitive.family.fatherName, sensitive.family.fatherPhone, sensitive.family.motherName, sensitive.family.motherPhone),
    previous: hasPrevious || !!onboarding?.firstJob,
  };
  return (
    <div className="space-y-4">
      <Section icon={IdCard} tone="amber" title="Identity" subtitle="Viewing this is recorded in the audit log" badge={protectedBadge(has.identity)}>
        <FieldGrid>
          <DataRow label="PAN" value={sensitive.identity.pan ?? '—'} />
          <DataRow label="Aadhaar" value={sensitive.identity.aadhaar ?? '—'} />
          <DataRow label="UAN" value={sensitive.uan ?? (onboarding?.noUan ? "Doesn't have one" : '—')} />
          <DataRow label="Date of birth" value={sensitive.dob ?? '—'} />
        </FieldGrid>
        <div id="id-documents" className="mt-5 scroll-mt-20">
          <IdentityDocuments
            employeeId={employeeId}
            employeeName={employeeName}
            docs={idDocs}
            canUpload={canUpload}
          />
        </div>
      </Section>

      <Section icon={MapPin} tone="blue" title="Address" badge={protectedBadge(has.address)}>
        <FieldGrid>
          <AddressBlock title="Current address" address={sensitive.address} />
          <AddressBlock title="Permanent address" address={sensitive.permanentAddress} />
        </FieldGrid>
      </Section>

      <Section icon={PhoneCall} tone="rose" title="Emergency contact" badge={protectedBadge(has.emergency)}>
        <FieldGrid cols={3}>
          <DataRow label="Name" value={sensitive.emergencyContact.name ?? '—'} />
          <DataRow label="Phone" value={phone(sensitive.emergencyContact.phone)} />
          <DataRow label="Relation" value={sensitive.emergencyContact.relation ?? '—'} />
        </FieldGrid>
      </Section>

      <Section icon={Users} tone="green" title="Family" badge={protectedBadge(has.family)}>
        <FieldGrid>
          <DataRow label="Father" value={sensitive.family.fatherName ?? '—'} />
          <DataRow label="Father's mobile" value={phone(sensitive.family.fatherPhone)} />
          <DataRow label="Mother" value={sensitive.family.motherName ?? '—'} />
          <DataRow label="Mother's mobile" value={phone(sensitive.family.motherPhone)} />
        </FieldGrid>
      </Section>

      <Section icon={History} tone="slate" title="Previous employment" badge={protectedBadge(has.previous)}>
        {!hasPrevious && onboarding?.firstJob ? (
          <p className="text-[13px] text-slate-600">First job — no previous employer.</p>
        ) : (
          <FieldGrid>
            <DataRow label="Company" value={prev.company ?? '—'} />
            <DataRow label="Reporting manager" value={prev.managerName ?? '—'} />
            <DataRow label="Manager's mobile" value={phone(prev.managerPhone)} />
            <DataRow label="Manager's email" value={prev.managerEmail ?? '—'} />
          </FieldGrid>
        )}
      </Section>
    </div>
  );
}

/** One address as readable lines; "—" when nothing is saved. */
function AddressBlock({ title, address }: { title: string; address: AddressFields }) {
  const cityLine = [address.city, address.state].filter(Boolean).join(', ') + (address.pincode ? ` – ${address.pincode}` : '');
  const lines = [address.line1, address.line2, cityLine.trim()].filter((l): l is string => !!l && l !== '– ');
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
      <p className="text-[11.5px] font-medium text-slate-500">{title}</p>
      <div className="mt-0.5 text-[13.5px] font-medium leading-relaxed text-slate-900">
        {lines.length ? lines.map((l) => <div key={l}>{l}</div>) : '—'}
      </div>
    </div>
  );
}
