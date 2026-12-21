'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Trash2,
  UploadCloud,
  UserX,
  PencilLine,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDialog } from '@/components/ui/modal';
import { cn } from '@/lib/utils';
import { nextMonth } from '@/lib/payroll/prepare';
import type { PayrollEmployeeRef, PayrollRunMeta } from '@/lib/payroll/types';
import {
  buildMatcher,
  columnTotal,
  detectColumns,
  formatINR,
  monthLabel,
  parseAmount,
  previousMonth,
  primaryAmountColumn,
  toCsv,
  type PayrollPayload,
} from '@/lib/payroll/csv';
import { decryptRun } from '@/lib/payroll/vault-crypto';
import { deletePayrollRunAction, getPayrollRunAction } from '@/app/(app)/payroll/actions';
import { PersonSalaryPanel } from './person-salary';

type Loaded = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; payload: PayrollPayload };

export function RunViewer({
  vaultKey,
  vaultId,
  runs,
  directory,
  selected,
  onSelect,
  onUploadClick,
  onPrepare,
}: {
  vaultKey: CryptoKey;
  vaultId: string;
  runs: PayrollRunMeta[];
  directory: PayrollEmployeeRef[];
  selected: string | null;
  onSelect: (month: string) => void;
  onUploadClick: () => void;
  onPrepare: (month: string) => void;
}) {
  const router = useRouter();
  const { confirm, dialog } = useDialog();
  const [person, setPerson] = useState<PayrollEmployeeRef | null>(null);
  // Decrypted months live only in this component's memory and vanish on lock.
  const [cache, setCache] = useState<Record<string, Loaded>>({});
  const requested = useRef(new Set<string>());
  const month = selected && runs.some((r) => r.month === selected) ? selected : (runs[0]?.month ?? null);
  const meta = runs.find((r) => r.month === month);
  const prevMonth = month ? previousMonth(month) : null;
  const hasPrev = !!prevMonth && runs.some((r) => r.month === prevMonth);

  // Fetch and decrypt the selected month (and the one before, for the change column).
  useEffect(() => {
    const wanted = [month, hasPrev ? prevMonth : null].filter((m): m is string => !!m);
    for (const m of wanted) {
      const version = runs.find((r) => r.month === m)?.version;
      const key = `${m}@${version}`;
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      setCache((c) => ({ ...c, [key]: { status: 'loading' } }));
      (async () => {
        const res = await getPayrollRunAction({ month: m });
        if (!res.ok) throw new Error(res.error);
        if (!res.data) throw new Error('This month was deleted.');
        const payload = await decryptRun<PayrollPayload>(vaultKey, vaultId, m, res.data.box);
        setCache((c) => ({ ...c, [key]: { status: 'ready', payload } }));
      })().catch((e: Error) => setCache((c) => ({ ...c, [key]: { status: 'error', error: e.message } })));
    }
  }, [month, hasPrev, prevMonth, runs, vaultKey, vaultId]);

  if (runs.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <CalendarDays className="mx-auto h-10 w-10 text-slate-300" />
        <p className="mt-3 text-[16px] font-semibold text-slate-900">No payroll in the vault yet</p>
        <p className="mt-1 text-[13px] text-slate-500">Prepare a month in Prepare payroll, or upload a payroll CSV, to see it here.</p>
        <Button className="mt-5" onClick={onUploadClick}>
          <UploadCloud className="h-4 w-4" /> Upload CSV
        </Button>
      </div>
    );
  }

  const current = month && meta ? cache[`${month}@${meta.version}`] : undefined;
  const prevMeta = hasPrev ? runs.find((r) => r.month === prevMonth) : undefined;
  const prev = prevMeta ? cache[`${prevMeta.month}@${prevMeta.version}`] : undefined;

  const remove = async () => {
    if (!month) return;
    const ok = await confirm({
      title: `Delete ${monthLabel(month)}?`,
      body: 'The encrypted payroll for this month is removed from the vault. This cannot be undone.',
      confirmLabel: 'Delete month',
      intent: 'danger',
    });
    if (!ok) return;
    const res = await deletePayrollRunAction({ month });
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${monthLabel(month)} deleted`);
    router.refresh();
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[230px_1fr]">
      {dialog}
      <nav className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
        {runs.map((r) => (
          <button
            key={r.month}
            onClick={() => onSelect(r.month)}
            className={cn(
              'min-w-[170px] rounded-xl border px-3.5 py-2.5 text-left transition lg:min-w-0',
              r.month === month
                ? 'border-[#0C447C] bg-[#0C447C] text-white shadow-md'
                : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300',
            )}
          >
            <p className="text-[14px] font-semibold">{monthLabel(r.month)}</p>
            <p className={cn('mt-0.5 truncate text-[11px]', r.month === month ? 'text-sky-100' : 'text-slate-500')}>
              v{r.version} · {r.uploadedByEmail.split('@')[0]}
              {r.uploadedAt ? ` · ${new Date(r.uploadedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
            </p>
          </button>
        ))}
      </nav>

      <div className="min-w-0">
        {!current || current.status === 'loading' ? (
          <div className="flex h-64 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white text-[14px] text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Decrypting {month ? monthLabel(month) : ''}…
          </div>
        ) : current.status === 'error' ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-[14px] text-red-800">{current.error}</div>
        ) : (
          <RunTable
            month={month!}
            payload={current.payload}
            previous={prev?.status === 'ready' ? prev.payload : null}
            previousMonth={hasPrev ? prevMonth : null}
            directory={directory}
            onDelete={remove}
            onPerson={setPerson}
            onPrepare={onPrepare}
          />
        )}
        {person && (
          <PersonSalaryPanel person={person} vaultKey={vaultKey} vaultId={vaultId} onClose={() => setPerson(null)} />
        )}
      </div>
    </div>
  );
}

function RunTable({
  month,
  payload,
  previous,
  previousMonth: prevMonth,
  directory,
  onDelete,
  onPerson,
  onPrepare,
}: {
  month: string;
  payload: PayrollPayload;
  previous: PayrollPayload | null;
  previousMonth: string | null;
  directory: PayrollEmployeeRef[];
  onDelete: () => void;
  onPerson: (ref: PayrollEmployeeRef) => void;
  onPrepare: (month: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [reveal, setReveal] = useState(false);
  const [allColumns, setAllColumns] = useState(false);
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);

  const { headers, rows } = payload;
  const cols = useMemo(() => detectColumns(headers, rows), [headers, rows]);
  const match = useMemo(() => buildMatcher(directory), [directory]);
  const matches = useMemo(() => rows.map((r) => match(r, cols)), [rows, cols, match]);
  const primary = primaryAmountColumn(cols);

  // Previous month's headline amount per person, for the change column.
  const prevByKey = useMemo(() => {
    if (!previous) return null;
    const pc = detectColumns(previous.headers, previous.rows);
    const pp = previous.headers.indexOf(headers[primary]);
    if (pp < 0) return null;
    const m = new Map<string, number>();
    previous.rows.forEach((r) => {
      const ref = match(r, pc);
      const k = ref?.employeeId ?? (pc.id >= 0 ? r[pc.id] : pc.name >= 0 ? r[pc.name] : '');
      const v = parseAmount(r[pp]);
      if (k && v !== null) m.set(k, v);
    });
    return { map: m, total: columnTotal(previous.rows, pp) };
  }, [previous, headers, primary, match]);

  const keyOf = (r: string[], i: number) =>
    matches[i]?.employeeId ?? (cols.id >= 0 ? r[cols.id] : cols.name >= 0 ? r[cols.name] : '');

  const shownCols = useMemo(() => {
    if (allColumns) return headers.map((_, i) => i);
    const lead = [cols.id, cols.name, cols.department, cols.designation].filter((i) => i >= 0);
    const money = [cols.ctc, cols.gross, cols.deductions, cols.net].filter((i) => i >= 0);
    const extra = cols.money.filter((i) => !money.includes(i)).slice(0, Math.max(0, 5 - money.length));
    return [...new Set([...lead, ...money, ...extra])];
  }, [allColumns, headers, cols]);

  const view = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = rows.map((r, i) => ({ r, i }));
    if (q) {
      list = list.filter(({ r, i }) =>
        [r[cols.name], r[cols.id], r[cols.email], r[cols.department], matches[i]?.displayName]
          .filter(Boolean)
          .some((v) => v!.toLowerCase().includes(q)),
      );
    }
    if (sort) {
      const money = cols.money.includes(sort.col);
      list.sort((a, b) => {
        const x = a.r[sort.col] ?? '';
        const y = b.r[sort.col] ?? '';
        const d = money ? (parseAmount(x) ?? 0) - (parseAmount(y) ?? 0) : x.localeCompare(y, 'en', { numeric: true });
        return d * sort.dir;
      });
    }
    return list;
  }, [rows, query, sort, cols, matches]);

  const stats = [cols.ctc, cols.gross, cols.net].filter((i) => i >= 0);
  if (stats.length === 0 && primary >= 0) stats.push(primary);
  const matchedCount = matches.filter(Boolean).length;
  const primaryTotal = columnTotal(rows, primary);
  const delta = prevByKey ? primaryTotal - prevByKey.total : null;

  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(headers, rows)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `payroll-${month}.csv` });
    a.click();
    URL.revokeObjectURL(url);
    toast.message('Downloaded a plain CSV', { description: 'Delete it when you are done.' });
  };

  const blur = reveal ? '' : 'blur-[6px] select-none transition hover:blur-0';

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card label="People paid" value={String(rows.length)} sub={`${matchedCount} matched to directory`} />
        {stats.map((i) => (
          <Card
            key={i}
            label={`Total ${headers[i]}`}
            value={formatINR(columnTotal(rows, i))}
            sub={
              i === primary && delta !== null && prevMonth
                ? `${delta >= 0 ? '▲' : '▼'} ${formatINR(Math.abs(delta))} vs ${monthLabel(prevMonth).split(' ')[0]}`
                : 'this month'
            }
            subTone={i === primary && delta !== null ? (delta > 0 ? 'up' : delta < 0 ? 'down' : undefined) : undefined}
            blurClass={blur}
          />
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, ID, email, department"
              className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-[13px] focus:border-[#0C447C] focus:outline-none"
            />
          </div>
          <Button variant="secondary" size="sm" onClick={() => setReveal((v) => !v)}>
            {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {reveal ? 'Hide amounts' : 'Show amounts'}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAllColumns((v) => !v)}>
            {allColumns ? 'Key columns' : `All ${headers.length} columns`}
          </Button>
          <Button variant="secondary" size="sm" onClick={download} title="Download this month's sheet as a plain CSV">
            <Download className="h-3.5 w-3.5" /> Download sheet
          </Button>
          <Button size="sm" onClick={() => onPrepare(nextMonth(month))} title="LOP, incentive, referral, advance and more">
            <PencilLine className="h-3.5 w-3.5" /> Prepare {monthLabel(nextMonth(month))} payroll
          </Button>
          <Button variant="danger" size="sm" onClick={onDelete} title="Delete this month">
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="max-h-[65vh] overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-slate-50 text-left text-[12px] text-slate-500 shadow-[0_1px_0_#e2e8f0]">
              <tr>
                <th className="w-8 px-3 py-2.5" />
                {shownCols.map((i) => (
                  <th key={i} className={cn('whitespace-nowrap px-3 py-2.5 font-medium', cols.money.includes(i) && 'text-right')}>
                    <button
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                      onClick={() =>
                        setSort((s) => (s?.col === i ? (s.dir === -1 ? { col: i, dir: 1 } : null) : { col: i, dir: -1 }))
                      }
                    >
                      {headers[i]}
                      {sort?.col === i ? (
                        sort.dir === -1 ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-30" />
                      )}
                    </button>
                  </th>
                ))}
                {prevByKey && prevMonth && (
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">vs {monthLabel(prevMonth).split(' ')[0]}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {view.map(({ r, i }) => {
                const ref = matches[i];
                const before = prevByKey?.map.get(keyOf(r, i));
                const now = parseAmount(r[primary]);
                const change = before !== undefined && now !== null ? now - before : null;
                return (
                  <tr
                    key={i}
                    onClick={ref ? () => onPerson(ref) : undefined}
                    className={cn('border-t border-slate-100 hover:bg-slate-50/70', ref && 'cursor-pointer')}
                  >
                    <td
                      className="px-3 py-2"
                      title={ref ? `${ref.displayName} · ${ref.department} — click for salary history` : 'Not in the directory'}
                    >
                      {ref ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <UserX className="h-4 w-4 text-amber-500" />}
                    </td>
                    {shownCols.map((c) => (
                      <td
                        key={c}
                        className={cn(
                          'whitespace-nowrap px-3 py-2 text-slate-700',
                          c === cols.name && 'font-medium text-slate-900',
                          cols.money.includes(c) && cn('text-right tabular-nums', blur),
                        )}
                      >
                        {r[c]}
                      </td>
                    ))}
                    {prevByKey && (
                      <td className={cn('whitespace-nowrap px-3 py-2 text-right tabular-nums', blur)}>
                        {change === null ? (
                          <span className="text-[11px] text-sky-600">new</span>
                        ) : change === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span className={change > 0 ? 'text-emerald-700' : 'text-red-600'}>
                            {change > 0 ? '+' : '−'}
                            {formatINR(Math.abs(change))}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {view.length === 0 && (
                <tr>
                  <td colSpan={shownCols.length + 2} className="px-3 py-10 text-center text-slate-500">
                    Nobody matches &ldquo;{query}&rdquo;
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-400">
          {payload.fileName} · imported {new Date(payload.importedAt).toLocaleString('en-IN')} · SHA-256{' '}
          <span className="font-mono">{payload.fileSha256.slice(0, 12)}</span> · decrypted in this tab only
        </div>
      </div>
    </div>
  );
}

function Card({
  label,
  value,
  sub,
  subTone,
  blurClass = '',
}: {
  label: string;
  value: string;
  sub: string;
  subTone?: 'up' | 'down';
  blurClass?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      <p className={cn('mt-1.5 text-[22px] font-semibold tabular-nums text-slate-900', blurClass)}>{value}</p>
      <p
        className={cn(
          'mt-0.5 text-[12px]',
          subTone === 'up' ? 'text-emerald-700' : subTone === 'down' ? 'text-red-600' : 'text-slate-500',
          subTone && blurClass,
        )}
      >
        {sub}
      </p>
    </div>
  );
}
