import { Users, TrendingUp, PieChart, Mail, FileText, Megaphone, CalendarCheck, UserPlus, UserRound, MessageCircleQuestion, Vault, Wallet } from "lucide-react";
import { requireUser } from "@/lib/auth/guard";
import { isPrivileged } from "@/lib/auth/roles";
import {
  getEmployeeById,
  getEmployeeByUserUid,
  listEmployeesForBirthdays,
} from "@/lib/firestore/employees";
import { displayPhotoURL, getHrUser } from "@/lib/firestore/users";
import { canAccessAttendance } from "@/lib/attendance/access";
import { canUsePayroll, payslipsEnabledFor } from "@/lib/payroll/config";
import { requestIsMobile } from "@/lib/payroll/device-server";
import { getUpcomingBirthdays } from "@/lib/birthday";
import { initials } from "@/lib/utils";
import { colorForName } from "@/lib/directory/colors";
import { QuickCard } from "@/components/dashboard/quick-card";
import { QuickAccessGrid, type QuickAccessItem } from "@/components/dashboard/quick-access-grid";
import { FeedbackWidget } from "@/components/feedback/feedback-widget";
import { getQuickCardOrder } from "@/lib/firestore/hr-settings";
import { listOnboarding } from "@/lib/firestore/onboarding";
import { BirthdayBanner } from "@/components/home/birthday-banner";
import { ProfileCompletionCard } from "@/components/profile/profile-completion-card";
import { getProfileCompletion } from "@/lib/profile-completion";
import { PhoneMissingBanner } from "@/components/home/phone-missing-banner";
import { isValidMobile } from "@/lib/phone";
import { AskHrBanner } from "@/components/home/ask-hr-banner";
import { HomeHero, type HeroAction } from "@/components/home/home-hero";
import { HomeSidebar } from "@/components/home/home-sidebar";
import { HomeSocials } from "@/components/home/home-socials";
import { SleighScene } from "@/components/festive/sleigh-scene";
import { NewYearScene } from "@/components/festive/new-year-scene";
import { festiveSeason, newYearNumber } from "@/lib/festive";
import { ReopenedFormsBanner } from "@/components/performance/reopened-forms-banner";
import { listSubmissionsForReviewer } from "@/lib/firestore/review-submissions";
import { isReopenPending } from "@/types/review";
import { occasionToday, previewOccasion } from "@/lib/celebrations/today";

export const metadata = { title: "Home" };

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; celebrate?: string }>;
}) {
  const user = await requireUser();
  const { error, celebrate } = await searchParams;

  const [me, hrUser, birthdayEmployees, cardOrder, myReviewSubs] = await Promise.all([
    getEmployeeByUserUid(user.uid),
    getHrUser(user.uid),
    listEmployeesForBirthdays(),
    getQuickCardOrder(),
    listSubmissionsForReviewer(user.email).catch(() => []),
  ]);
  // Forms HR reopened for this person (with a deadline) — surfaced on Home too.
  const reopenedForms = myReviewSubs.filter((s) => isReopenPending(s));

  const [reportingManager, completion] = await Promise.all([
    me?.managerId ? getEmployeeById(me.managerId) : null,
    me ? getProfileCompletion(me.employeeId) : null,
  ]);
  const occasion = me ? previewOccasion(celebrate, me.joiningDate) ?? occasionToday(me) : null;
  const upcomingBirthdays = getUpcomingBirthdays(birthdayEmployees);
  const todayBirthdays = upcomingBirthdays.filter((e) => e.daysUntil === 0);

  const isFounder = user.roles.includes("founder");
  const isHR = isPrivileged(user.roles);

  // Every employee + HR/founder (see canAccessAttendance).
  const canSeeAttendance = await canAccessAttendance(user.roles, me ?? null);
  const canManageOffers = user.permissions.includes("manage_offer_letters");
  // HR's onboarding card shows how many submitted forms are waiting to be checked.
  const canOnboard = isHR && user.permissions.includes("manage_employees");
  const waitingOnboarding = canOnboard
    ? (await listOnboarding()).filter((r) => r.status === "submitted").length
    : 0;

  const photoURL = displayPhotoURL(hrUser, user.photoURL);
  const displayName = me?.displayName ?? user.displayName ?? user.email;
  const userInitials = initials(user.displayName, user.email);
  const avatarBg = colorForName(displayName);
  const firstName = (user.displayName ?? user.email).split(/[\s@]/)[0];
  // Server runs in UTC (Cloud Run) — greet and date in India time.
  const now = new Date();
  const timeOfDay = greetingFor(now);
  const season = festiveSeason(now);
  const dateLabel = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const heroActions: HeroAction[] = [
    ...(canSeeAttendance ? [{ href: "/attendance", label: "Apply leave", icon: CalendarCheck }] : []),
    ...(me ? [{ href: `/directory/${me.employeeId}`, label: "My profile", icon: UserRound }] : []),
    { href: "/hr-feedback", label: "Ask HR", icon: MessageCircleQuestion },
  ];

  const defaultCards: QuickAccessItem[] = [
    {
      key: "directory",
      node: <QuickCard href="/directory" icon={Users} iconBg="#E6F1FB" iconColor="#0C447C"
        title="Employee directory" description="Browse teams and reporting lines" />,
    },
    ...(canOnboard
      ? [{
          key: "onboarding",
          node: <QuickCard href="/onboarding" icon={UserPlus} iconBg="#E1F5EE" iconColor="#0F6E56"
            title="Onboarding"
            description={
              waitingOnboarding
                ? `${waitingOnboarding} form${waitingOnboarding === 1 ? "" : "s"} waiting for your check · send the joining form and track who's filled it`
                : "Send the joining form to new joiners and track who has filled it in"
            } />,
        }]
      : []),
    {
      key: "performance",
      node: <QuickCard href="/performance" icon={TrendingUp} iconBg="#E1F5EE" iconColor="#0F6E56"
        title="Performance evaluation" description="Ratings, goals and self-evaluation" />,
    },
    {
      key: "esop",
      node: <QuickCard href="/esop" icon={PieChart} iconBg="#EEEDFE" iconColor="#534AB7"
        title="ESOPs" description="Vested grants and statements" />,
    },
    {
      key: "leave",
      node: canSeeAttendance ? (
        <QuickCard href="/attendance" icon={CalendarCheck} iconBg="#EBF3FE" iconColor="#1D4ED8"
          title="Leave" description="Apply for leave, track work-from-home and view your balance" />
      ) : (
        <QuickCard href="/" icon={CalendarCheck} iconBg="#EBF3FE" iconColor="#1D4ED8"
          title="Leave" description="Apply for leave, track work-from-home and view your balance — launching soon"
          comingSoon />
      ),
    },
    ...(isHR
      ? [{
          key: "communications",
          node: <QuickCard href="/communications" icon={Megaphone} iconBg="#FEF3E7" iconColor="#B45309"
            title="Communications" description="Send broadcast emails by department" />,
        }]
      : []),
    {
      key: "newsletter",
      node: <QuickCard href="/" icon={Mail} iconBg="#F1EFE8" iconColor="#5F5E5A"
        title="Bosscoder newsletter" description="Company updates and stories" comingSoon />,
    },
    // An employee's own payslips, opened with their own fingerprint.
    ...(me && payslipsEnabledFor(user)
      ? [{
          key: "payslips",
          node: <QuickCard href="/payslips" icon={Wallet} iconBg="#E1F5EE" iconColor="#0F6E56"
            title="My Pay" description="Payslips, salary graph and compensation — opened with your fingerprint" />,
        }]
      : []),
    // Only for people on PAYROLL_ALLOWED_EMAILS, and only on a laptop/desktop; salaries still need their passkey to open.
    ...(canUsePayroll(user) && !(await requestIsMobile())
      ? [{
          key: "payroll",
          node: <QuickCard href="/payroll" icon={Vault} iconBg="#E6F1FB" iconColor="#0C447C"
            title="Payroll" description="Prepare monthly payroll and payslips — laptop only, unlocked by your fingerprint" />,
        }]
      : []),
    ...(canManageOffers
      ? [{
          key: "letters",
          node: <QuickCard href="/offers" icon={FileText} iconBg="#FEF3E7" iconColor="#B45309"
            title="Employment letters" description="Generate offer, relieving & experience letters on the letterhead" />,
        }]
      : []),
  ];
  // Saved keys first in HR's order; anything not in it (new cards) keeps its default spot at the end.
  const rank = new Map(cardOrder.map((k, i) => [k, i]));
  const quickCards = [...defaultCards].sort((a, b) => {
    const ra = rank.get(a.key) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.key) ?? Number.MAX_SAFE_INTEGER;
    return ra - rb; // stable sort keeps unsaved cards in default order
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] items-start min-h-[calc(100vh-4rem)]">
    
      {/* Fills the window height so the Stay connected card sits at the very bottom. */}
      <div className="relative isolate flex min-h-[calc(100vh-3.5rem)] min-w-0 flex-col gap-5 px-6 pb-24 pt-6 md:min-h-[calc(100vh-70px)] md:px-10 md:pb-5">
        {error === "forbidden" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-700">
            You don&apos;t have permission to view that page.
          </div>
        )}

        <HomeHero firstName={firstName} timeOfDay={timeOfDay} dateLabel={dateLabel} actions={heroActions} newYear={season === "new-year" ? newYearNumber(now) : null} />

        <ReopenedFormsBanner subs={reopenedForms} />

        <AskHrBanner />

        {me && !isValidMobile(me.phone) && <PhoneMissingBanner hasWrongNumber={!!me.phone} />}

        {me && completion && <ProfileCompletionCard completion={completion} employeeId={me.employeeId} />}

        <BirthdayBanner people={todayBirthdays} />

        <QuickAccessGrid items={quickCards} canEdit={isHR} />

        {/* On desktop it stops short of the right edge so the floating Feedback
            button sits beside it rather than over the icons. */}
        {/* Stay connected card at the bottom. */}
        <div className="relative mt-auto md:mr-32">
          {/* Christmas season: Santa's sleigh scene standing on the card's top edge, edge
              to edge across the content area on every screen size (past the page
              padding and, on md+, the card's 8rem right margin), behind the rest of the
              page — the Quick access cards cover it where they overlap. Never adds
              height. */}
          {season === "christmas" && (
            <SleighScene className="absolute bottom-full -left-6 -right-6 -z-10 h-[340px] md:-left-10 md:-right-[168px]" />
          )}
          {/* New Year season: a night skyline with fireworks and confetti, in the same spot. */}
          {season === "new-year" && (
            <NewYearScene className="absolute bottom-full -left-6 -right-6 -z-10 h-[340px] md:-left-10 md:-right-[168px]" />
          )}
          <HomeSocials />
        </div>
        <FeedbackWidget firstName={firstName} />
      </div>

      <HomeSidebar
        displayName={displayName}
        designation={me?.designation}
        department={me?.department}
        employeeId={me?.employeeId}
        employeeCode={me?.employeeCode}
        joiningDate={me?.joiningDate}
        photoURL={photoURL}
        userInitials={userInitials}
        avatarBg={avatarBg}
        role={user.roles[0] ?? ""}
        isHR={isHR}
        isFounder={isFounder}
        reportingManager={reportingManager}
        occasion={occasion}
        upcomingBirthdays={upcomingBirthdays}
      />
    </div>
  );
}

function greetingFor(date: Date): string {
  const h = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(date),
  );
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}
