'use client';

import { useState, useTransition } from 'react';
import { Clock, Plus, X, ChevronRight } from 'lucide-react';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { AttendanceCalendar } from './AttendanceCalendar';
import { LeaveBalanceCard } from './LeaveBalanceCard';
import { ApplyLeaveModal } from './ApplyLeaveModal';
import { MyLeaveRequestsCard } from './MyLeaveRequestsCard';
import { HolidaysCard } from './HolidaysCard';
import { getMonthAttendance } from '../actions';
import type { AttendanceRecord, LeaveBalance, LeaveRequest, LeaveRequestStatus } from '@/types/attendance';
import { LEAVE_LABELS } from '@/types/attendance';
import { formatLeaveDates } from '@/lib/leave-days';

interface Props {
  employeeId: string;
  employeeName: string;
  initialRecords: AttendanceRecord[];
  balance: LeaveBalance;
  initialYear: number;
  initialMonth: number;
  today: string;
  initialLeaveRequests?: LeaveRequest[];
  greeting?: string;
  firstName?: string;
  fullDate?: string;
  weekNum?: number;
}

const STATUS_BADGE: Record<LeaveRequestStatus, { bg: string; text: string; label: string }> = {
  pending:  { bg: 'bg-amber-50',  text: 'text-amber-700', label: 'Pending' },
  approved: { bg: 'bg-green-50',  text: 'text-green-700', label: 'Approved' },
  rejected: { bg: 'bg-red-50',    text: 'text-red-600',   label: 'Rejected' },
};



export function EmployeeView({
  employeeId,
  employeeName,
  initialRecords,
  balance,
  initialYear,
  initialMonth,
  today,
  initialLeaveRequests = [],
  greeting,
  firstName,
  fullDate,
  weekNum,
}: Props) {
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [records, setRecords] = useState<AttendanceRecord[]>(initialRecords);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>(initialLeaveRequests);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [isFetching, startTransition] = useTransition();

  const pendingCount = leaveRequests.filter((r) => r.status === 'pending').length;

  function handleLeaveApplied(req: LeaveRequest) {
    setLeaveRequests((prev) => [req, ...prev]);
  }

  function handleMonthChange(newYear: number, newMonth: number) {
    setYear(newYear);
    setMonth(newMonth);
    startTransition(async () => {
      const fresh = await getMonthAttendance(employeeId, newYear, newMonth);
      setRecords(fresh);
    });
  }

  const applyButton = (
    <button
      onClick={() => setLeaveOpen(true)}
      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0C447C] px-5 py-3 text-[14px] font-semibold text-white shadow-sm transition hover:bg-[#0a3a6b] active:scale-[0.99]"
    >
      <Plus className="h-4 w-4" />
      Apply for leave
    </button>
  );

  const previewRequests = leaveRequests.slice(0, 3);
  const extraCount = leaveRequests.length - 3;

  return (
    <div className="pb-8">
      {/* Greeting (only when supplied — manager / single-employee views pass none).
          "Apply for leave" sits here on phones; on desktop it heads the left column. */}
      {greeting && (
        <div className="pt-7 mb-6">
          <Breadcrumbs items={[{ label: 'Attendance' }]} className="mb-1.5" />
          <h1 className="text-[20px] md:text-[28px] font-semibold text-dark-blue">
            {greeting}, {firstName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 font-medium">
            <span className="text-[14px] text-zinc-500">{fullDate}</span>
            <span className="mx-0.5 text-zinc-300">·</span>
            <span className="text-[14px] text-zinc-500">Week {weekNum}</span>
          </div>
        </div>
      )}

      <div className={greeting ? 'mb-5 lg:hidden' : 'mb-5 pt-2 lg:hidden'}>{applyButton}</div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[300px_1fr]">

        {/* Right on desktop — pending status + calendar + holidays. Both columns stretch to
            the same height; the last card in each grows so their bottoms line up. */}
        <div className="flex min-w-0 flex-col gap-3">
          {pendingCount > 0 && (
            <div className="flex items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
              <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <p className="text-[12px] text-amber-800">
                <span className="font-semibold">
                  {pendingCount} leave request{pendingCount > 1 ? 's' : ''}
                </span>{' '}
                pending approval — shown in orange on the calendar.
              </p>
            </div>
          )}

          <div
            className={
              isFetching ? 'pointer-events-none opacity-60 transition-opacity' : 'transition-opacity'
            }
          >
            <AttendanceCalendar
              year={year}
              month={month}
              records={records}
              today={today}
              leaveRequests={leaveRequests}
              onMonthChange={handleMonthChange}
            />
          </div>

          <HolidaysCard today={today} className="lg:flex-1" />
        </div>

        {/* Side column — left on desktop, after the calendar on phones. */}
        <div className="flex flex-col gap-4 lg:order-first">
          <div className="hidden lg:block">{applyButton}</div>
          <LeaveBalanceCard balance={balance} records={records} />

      
          <button
            onClick={() => setLeaveModalOpen(true)}
            className="flex w-full flex-col justify-start rounded-[10px] border border-zinc-200 bg-white p-4 text-left transition hover:border-zinc-300 hover:shadow-sm lg:flex-1"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">
                Leave Requests
              </p>
              <div className="flex items-center gap-1.5">
                {leaveRequests.length > 0 && (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500">
                    {leaveRequests.length}
                  </span>
                )}
                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              </div>
            </div>

            {leaveRequests.length === 0 ? (
              <p className="text-[12px] text-zinc-400">No leave requests yet.</p>
            ) : (
              <div className="space-y-2.5">
                {previewRequests.map((req) => {
                  const badge = STATUS_BADGE[req.status];
                  return (
                    <div
                      key={req.id ?? req.createdAt}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-medium text-zinc-700">
                          {LEAVE_LABELS[req.leaveType]}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {formatLeaveDates(req)}
                        </p>
                      </div>
                      <span
                        className={[
                          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                          badge.bg,
                          badge.text,
                        ].join(' ')}
                      >
                        {badge.label}
                      </span>
                    </div>
                  );
                })}
                {extraCount > 0 && (
                  <p className="text-[11px] text-zinc-400">+{extraCount} more</p>
                )}
              </div>
            )}
          </button>
        </div>
      </div>

      {leaveModalOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px]"
            onClick={() => setLeaveModalOpen(false)}
          />
          <div className="fixed inset-x-4 top-1/2 z-50 -translate-y-1/2 sm:inset-x-auto sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2">
            <div className="relative max-h-[80vh] overflow-y-auto rounded-xl shadow-xl">
              <button
                onClick={() => setLeaveModalOpen(false)}
                className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 transition hover:bg-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <MyLeaveRequestsCard requests={leaveRequests} />
            </div>
          </div>
        </>
      )}

      <ApplyLeaveModal
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        employeeId={employeeId}
        employeeName={employeeName}
        balance={balance}
        existingRequests={leaveRequests}
        onApplied={handleLeaveApplied}
      />
    </div>
  );
}
