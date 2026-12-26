import {
  Briefcase,
  Building2,
  CalendarDays,
  IdCard,
  UserCircle2,
} from 'lucide-react';
import { BirthdayPanel } from '@/components/home/birthday-panel';
import { ProfileAvatarUpload } from '@/components/home/profile-avatar-upload';
import { OccasionBackdrop, OccasionChip } from '@/components/celebrations/occasion-avatar';
import type { TodayOccasion } from '@/lib/celebrations/today';
import { festiveSeason } from '@/lib/festive';
import { initials } from '@/lib/utils';
import { colorForName } from '@/lib/directory/colors';
import { formatDate } from '@/lib/format';
import type { EmployeePublic } from '@/types/employee';

const ROLE_LABELS: Record<string, string> = {
  founder: 'Founder',
  hr: 'HR',
  manager: 'Manager',
  employee: 'Employee',
};

const ROLE_COLORS: Record<string, string> = {
  founder: 'bg-purple-50 text-purple-700 border-purple-200',
  hr: 'bg-[#E6F1FB] text-[#0C447C] border-[#C3D9EF]',
  manager: 'bg-sky-50 text-sky-700 border-sky-200',
  employee: 'bg-slate-100 text-slate-600 border-slate-200',
};

interface HomeSidebarProps {
  displayName: string;
  designation?: string;
  department?: string;
  employeeId?: string;
  /** E001, E002… */
  employeeCode?: string | null;
  joiningDate?: Date;
  photoURL?: string | null;
  userInitials: string;
  avatarBg: string;
  role: string;
  isHR: boolean;
  isFounder: boolean;
  reportingManager?: EmployeePublic | null;
  upcomingBirthdays: { id: string; name: string; department?: string; daysUntil: number }[];
  /** Your birthday / work anniversary today. */
  occasion?: TodayOccasion | null;
}

export function HomeSidebar({
  displayName,
  designation,
  department,
  employeeCode,
  joiningDate,
  photoURL,
  userInitials,
  avatarBg,
  role,
  isFounder,
  reportingManager,
  upcomingBirthdays,
  occasion = null,
}: HomeSidebarProps) {
  const hasProfile = !!designation || !!department || !!joiningDate;
  const roleLabel = ROLE_LABELS[role] ?? role;
  const roleColor = ROLE_COLORS[role] ?? ROLE_COLORS.employee;

  return (
    // Profile panel: left column on desktop (order-first), below the main content on mobile.
    <aside className="bg-white border-r border-slate-200 lg:order-first lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:overflow-hidden lg:self-start flex flex-col">

      {/* ── Profile hero ── */}
      <div className="relative px-5 pt-9 pb-6 bg-gradient-to-b from-[#EEF5FF] via-[#F5F9FF] to-white border-b border-slate-200 overflow-hidden">
        {/* decorative blobs */}
        <div className="pointer-events-none absolute -top-6 -right-6 w-28 h-28 rounded-full bg-[#0C447C]/10 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-0 w-16 h-16 rounded-full bg-[#0C447C]/5 blur-2xl" />
        {/* Birthday / work anniversary: glow, confetti and balloons behind the avatar */}
        <OccasionBackdrop occasion={occasion} />

        <div className="relative flex flex-col items-center text-center gap-3">
          {/* Avatar — click to upload a new photo */}
          <ProfileAvatarUpload photoURL={photoURL} userInitials={userInitials} avatarBg={avatarBg} festive={festiveSeason() !== null} />

          {/* Name */}
          <div className="w-full min-w-0 px-1">
            <p
              className="text-[15px] font-bold text-slate-900 leading-tight truncate"
              title={displayName}
            >
              {displayName}
            </p>

            {/* Designation — clamp to 2 lines max so it never crashes layout */}
            {designation && (
              <p
                className="text-[11.5px] text-slate-500 mt-0.5 leading-snug line-clamp-2"
                title={designation}
              >
                {designation}
              </p>
            )}

            {/* Role badge */}
            {role && (
              <span
                className={`inline-block mt-2 text-[10px] font-semibold tracking-wider uppercase px-2.5 py-0.5 rounded-full border ${roleColor}`}
              >
                {roleLabel}
              </span>
            )}
            {employeeCode && (
              <span className="ml-1.5 inline-block mt-2 rounded-full border border-slate-200 bg-white/80 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-slate-600 tabular-nums">
                {employeeCode}
              </span>
            )}
            {occasion && (
              <div className="mt-2">
                <OccasionChip occasion={occasion} own />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Body ── */}
      <div className="flex-1 flex flex-col px-4 py-4 gap-3 overflow-y-auto min-h-0">

        {/* ── Profile info card ── */}
        {hasProfile ? (
          <div className="flex-shrink-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.06)]">
            <p className="border-b border-slate-100 px-4 pb-2 pt-3 text-[12px] font-semibold text-slate-700">My details</p>
            <div className="grid divide-y divide-slate-100/80">
              {employeeCode && (
                <InfoRow icon={<IdCard className="w-3.5 h-3.5" />} label="Employee ID">
                  <span className="truncate tabular-nums">{employeeCode}</span>
                </InfoRow>
              )}
              {designation && (
                <InfoRow icon={<Briefcase className="w-3.5 h-3.5" />} label="Designation">
                  <span className="truncate" title={designation}>{designation}</span>
                </InfoRow>
              )}
              {!isFounder && department && (
                <InfoRow icon={<Building2 className="w-3.5 h-3.5" />} label="Department">
                  <span className="truncate" title={department}>{department}</span>
                </InfoRow>
              )}
              {!isFounder && reportingManager && (
                <InfoRow icon={<UserCircle2 className="w-3.5 h-3.5" />} label="Reports to">
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full text-white text-[8px] font-bold mr-1.5 shrink-0"
                    style={{
                      background: colorForName(
                        reportingManager.displayName ?? reportingManager.email,
                      ),
                    }}
                  >
                    {initials(reportingManager.displayName, reportingManager.email).slice(0, 1)}
                  </span>
                  <span className="truncate" title={reportingManager.displayName}>{reportingManager.displayName}</span>
                </InfoRow>
              )}
              {joiningDate && (
                <InfoRow icon={<CalendarDays className="w-3.5 h-3.5" />} label="Joined">
                  <span className="truncate">{formatDate(joiningDate)}</span>
                </InfoRow>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center flex-shrink-0">
            <p className="text-[12px] font-medium text-slate-500">Profile not linked</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Contact HR to link your account.</p>
          </div>
        )}

        {/* ── Upcoming Birthdays ── */}
        <div className="flex max-h-[320px] flex-shrink-0 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.06)]">
          <div className="flex flex-shrink-0 items-center gap-2.5 border-b border-slate-100 px-4 pb-2.5 pt-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-pink-50 text-[14px] leading-none">🎂</span>
            <p className="flex-1 text-[12px] font-semibold text-slate-700">
              Upcoming birthdays
              {upcomingBirthdays.length > 0 && (
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-semibold text-slate-500">
                  {upcomingBirthdays.length}
                </span>
              )}
            </p>
            {upcomingBirthdays.filter((b) => b.daysUntil === 0).length > 0 && (
              <span className="text-[9px] font-semibold bg-pink-50 text-pink-700 border border-pink-100 px-1.5 py-0.5 rounded-full">
                Today 🎉
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pt-1.5">
            <BirthdayPanel entries={upcomingBirthdays} />
          </div>
        </div>



      </div>
    </aside>
  );
}

function InfoRow({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-2.5">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500 ring-1 ring-slate-100">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[10.5px] font-medium text-slate-400">{label}</p>
        <div className="flex min-w-0 items-center overflow-hidden text-[12.5px] font-semibold text-slate-800">{children}</div>
      </div>
    </div>
  );
}
