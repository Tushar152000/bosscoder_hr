import Link from 'next/link';
import { ArrowRight, Bell, Bug, EyeOff, Inbox, ShieldCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { countNewHrFeedback, listMyHrFeedback } from '@/lib/firestore/hr-feedback';
import { canManageHrFeedback } from '@/lib/hr-feedback/access';
import { initials } from '@/lib/utils';
import { colorForName } from '@/lib/directory/colors';
import { displayPhotoURL, getHrUser } from '@/lib/firestore/users';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { HrFeedbackSendForm } from '@/components/hr-feedback/send-form';
import { MyQueries } from '@/components/hr-feedback/my-queries';

export const metadata = { title: 'Ask HR' };

export default async function HrFeedbackPage() {
  const user = await requireUser();
  const isHr = canManageHrFeedback(user);
  const [mine, newCount, hrUser] = await Promise.all([
    listMyHrFeedback(user.uid),
    isHr ? countNewHrFeedback() : Promise.resolve(0),
    getHrUser(user.uid),
  ]);
  const myName = user.displayName ?? user.email;

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-6 px-4 py-6 md:px-8">
      <div className="space-y-1.5">
        <Breadcrumbs items={[{ label: 'Ask HR' }]} />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold text-slate-900">Ask HR</h1>
            <p className="mt-1 max-w-xl text-[13px] text-slate-500">
              Raise a query with the HR team: leave, pay, policies, documents, or a concern. Track it here
              until it’s resolved. You can send it with your name or anonymously.
            </p>
          </div>
          {isHr && (
            <Link
              href="/hr-feedback/inbox"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <Inbox className="h-4 w-4" />
              HR inbox
              {newCount > 0 && (
                <span className="rounded-full bg-[#0C447C] px-1.5 text-[11px] font-semibold tabular-nums text-white">
                  {newCount} new
                </span>
              )}
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,1fr)]">
        {/* Left: write a query */}
        <div className="min-w-0 space-y-4">
          <HrFeedbackSendForm
            sender={{
              name: myName,
              initials: initials(myName, user.email),
              color: colorForName(myName),
              photoURL: displayPhotoURL(hrUser, user.photoURL),
            }}
          />

          {/* What happens next — compact */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
            {[
              { icon: ShieldCheck, title: 'Private', text: 'Only HR and the founders read it — never your manager.' },
              { icon: Bell, title: 'You’re notified', text: 'When HR replies or resolves it, you get a notification.' },
              { icon: EyeOff, title: 'Anonymous option', text: 'Sent without your name, email or department.' },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#E6F1FB]">
                  <Icon className="h-4 w-4 text-[#0C447C]" />
                </span>
                <div>
                  <p className="text-[12.5px] font-semibold text-slate-800">{title}</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{text}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="flex items-center gap-1.5 px-1 text-[12px] text-slate-400">
            <Bug className="h-3.5 w-3.5" />
            Found a bug in the HR portal itself? Use the Feedback button on the home page instead.
          </p>
        </div>

        {/* Right: your queries, status and HR's replies */}
        <MyQueries items={mine} />
      </div>
    </div>
  );
}
