'use client';

import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PayslipRecord } from '@/lib/payroll/types';
import { compactINR, formatINR, monthLabel, payslipBreakdown } from '@/lib/payroll/csv';

const BRAND = '#0C447C';

function shortMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

/** Indian financial year (Apr–Mar) a month falls in, e.g. "FY 2026–27". */
function fyOf(month: string) {
  const [y, m] = month.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return { start, label: `FY ${start}–${String(start + 1).slice(2)}` };
}

/** Net pay per month — one series, brand blue; hover shows gross and deductions. Click a bar to open that month. */
export function SalaryTrendChart({
  records,
  selected,
  onSelect,
  reveal = true,
}: {
  records: PayslipRecord[];
  selected: string | null;
  onSelect: (month: string) => void;
  reveal?: boolean;
}) {
  const data = useMemo(
    () =>
      records.map((r) => ({
        month: r.month,
        label: shortMonth(r.month),
        net: r.summary.net ?? r.summary.gross ?? 0,
        gross: r.summary.gross,
        deductions: r.summary.deductions,
      })),
    [records],
  );

  return (
    <div className={cn('h-[260px] w-full transition', !reveal && 'pointer-events-none blur-[6px]')} aria-hidden={!reveal}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="#E2E8F0" strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#CBD5E1' }} tick={{ fontSize: 12, fill: '#64748B' }} />
          <YAxis
            tickFormatter={compactINR}
            tickLine={false}
            axisLine={false}
            width={56}
            tick={{ fontSize: 12, fill: '#64748B' }}
          />
          <Tooltip cursor={{ fill: '#F1F5F9' }} content={<TrendTooltip />} />
          <Bar
            dataKey="net"
            name="Net pay"
            maxBarSize={36}
            radius={[4, 4, 0, 0]}
            onClick={(d: { payload?: { month?: string } }) => d?.payload?.month && onSelect(d.payload.month)}
            className="cursor-pointer"
          >
            {data.map((d) => (
              <Cell key={d.month} fill={BRAND} fillOpacity={selected && d.month !== selected ? 0.35 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: { month: string; net: number; gross: number | null; deductions: number | null } }[];
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[12.5px] shadow-lg">
      <p className="font-semibold text-slate-900">{monthLabel(p.month)}</p>
      <dl className="mt-1.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
        <dt className="text-slate-500">Net pay</dt>
        <dd className="text-right font-semibold text-slate-900">{formatINR(p.net)}</dd>
        {p.gross !== null && (
          <>
            <dt className="text-slate-500">Gross</dt>
            <dd className="text-right text-slate-700">{formatINR(p.gross)}</dd>
          </>
        )}
        {p.deductions !== null && (
          <>
            <dt className="text-slate-500">Deductions</dt>
            <dd className="text-right text-slate-700">−{formatINR(p.deductions)}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

/** Headline tiles for the selected month: net pay (vs previous), gross, deductions, and the financial year so far. */
export function SalaryStats({ records, selected, reveal = true }: { records: PayslipRecord[]; selected: PayslipRecord; reveal?: boolean }) {
  const i = records.findIndex((r) => r.month === selected.month);
  const prev = i > 0 ? records[i - 1] : null;
  const net = selected.summary.net ?? 0;
  const change = prev && prev.summary.net !== null ? net - prev.summary.net : null;
  const fy = fyOf(selected.month);
  const fyNet = records
    .filter((r) => fyOf(r.month).start === fy.start && r.month <= selected.month)
    .reduce((s, r) => s + (r.summary.net ?? 0), 0);
  const blur = !reveal && 'blur-[6px] select-none';

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Tile label={`Net pay · ${monthLabel(selected.month)}`}>
        <p className={cn('text-[24px] font-semibold tabular-nums text-slate-900', blur)}>{formatINR(net)}</p>
        {change !== null && prev && (
          <p
            className={cn(
              'mt-1 inline-flex items-center gap-1 text-[12px] font-medium',
              change > 0 ? 'text-emerald-700' : change < 0 ? 'text-red-700' : 'text-slate-500',
              blur,
            )}
          >
            {change > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : change < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            {change === 0 ? 'Same as' : `${change > 0 ? '+' : '−'}${formatINR(Math.abs(change))} vs`} {shortMonth(prev.month)}
          </p>
        )}
      </Tile>
      <Tile label="Gross pay">
        <p className={cn('text-[20px] font-semibold tabular-nums text-slate-900', blur)}>
          {selected.summary.gross !== null ? formatINR(selected.summary.gross) : '—'}
        </p>
      </Tile>
      <Tile label="Deductions">
        <p className={cn('text-[20px] font-semibold tabular-nums text-slate-900', blur)}>
          {selected.summary.deductions !== null ? formatINR(selected.summary.deductions) : '—'}
        </p>
      </Tile>
      <Tile label={`Net pay · ${fy.label} so far`}>
        <p className={cn('text-[20px] font-semibold tabular-nums text-slate-900', blur)}>{formatINR(fyNet)}</p>
        {selected.summary.ctc !== null && (
          <p className={cn('mt-1 text-[12px] text-slate-500', blur)}>CTC {formatINR(selected.summary.ctc)}</p>
        )}
      </Tile>
    </div>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
      <p className="text-[12px] font-medium text-slate-500">{label}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** The selected month as a payslip: earnings, deductions, net, and the other details from the row. */
export function PayslipBreakdown({ record, reveal = true }: { record: PayslipRecord; reveal?: boolean }) {
  const { earnings, deductions, details } = useMemo(() => payslipBreakdown(record), [record]);
  const blur = !reveal && 'blur-[5px] select-none';
  const List = ({ title, rows, minus }: { title: string; rows: { label: string; value: number }[]; minus?: boolean }) => (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{title}</p>
      {rows.length ? (
        <dl className="mt-2 divide-y divide-slate-100">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between py-2 text-[13.5px]">
              <dt className="text-slate-600">{r.label}</dt>
              <dd className={cn('font-medium tabular-nums text-slate-900', blur)}>
                {minus && r.value ? '−' : ''}
                {formatINR(r.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-[13px] text-slate-400">None this month</p>
      )}
    </div>
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <p className="text-[15px] font-semibold text-slate-900">Payslip · {monthLabel(record.month)}</p>
        {record.employeeCode && <p className="font-mono text-[12px] text-slate-400">{record.employeeCode}</p>}
      </div>
      <div className="grid gap-6 px-5 py-4 md:grid-cols-2">
        <List title="Earnings" rows={earnings} />
        <List title="Deductions" rows={deductions} minus />
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5">
        <p className="text-[14px] font-semibold text-slate-900">Net pay</p>
        <p className={cn('text-[18px] font-semibold tabular-nums text-[#0C447C]', blur)}>
          {record.summary.net !== null ? formatINR(record.summary.net) : '—'}
        </p>
      </div>
      {details.length > 0 && (
        <dl className="grid gap-x-6 gap-y-1.5 border-t border-slate-100 px-5 py-3.5 text-[12.5px] sm:grid-cols-2">
          {details.map((d) => (
            <div key={d.label} className="flex justify-between gap-3">
              <dt className="text-slate-500">{d.label}</dt>
              <dd className="text-right text-slate-700">{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Every month as rows — the readable alternative to the chart. */
export function PayslipMonthTable({
  records,
  selected,
  onSelect,
  reveal = true,
}: {
  records: PayslipRecord[];
  selected: string | null;
  onSelect: (month: string) => void;
  reveal?: boolean;
}) {
  const blur = !reveal && 'blur-[5px] select-none';
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <table className="w-full text-[13px]">
        <thead className="bg-[#F8FAFC] text-left text-[12px] text-slate-500">
          <tr>
            <th className="px-4 py-2 font-medium">Month</th>
            <th className="px-4 py-2 text-right font-medium">Gross</th>
            <th className="px-4 py-2 text-right font-medium">Deductions</th>
            <th className="px-4 py-2 text-right font-medium">Net pay</th>
          </tr>
        </thead>
        <tbody>
          {[...records].reverse().map((r) => (
            <tr
              key={r.month}
              onClick={() => onSelect(r.month)}
              className={cn('cursor-pointer border-t border-slate-100 hover:bg-slate-50', r.month === selected && 'bg-[#EBF3FE]/60')}
            >
              <td className="px-4 py-2 font-medium text-slate-800">{monthLabel(r.month)}</td>
              <td className={cn('px-4 py-2 text-right tabular-nums text-slate-600', blur)}>
                {r.summary.gross !== null ? formatINR(r.summary.gross) : '—'}
              </td>
              <td className={cn('px-4 py-2 text-right tabular-nums text-slate-600', blur)}>
                {r.summary.deductions !== null ? formatINR(r.summary.deductions) : '—'}
              </td>
              <td className={cn('px-4 py-2 text-right font-semibold tabular-nums text-slate-900', blur)}>
                {r.summary.net !== null ? formatINR(r.summary.net) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
