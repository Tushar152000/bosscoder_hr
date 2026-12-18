'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Search, X } from 'lucide-react';
import { PROFILE_ITEMS, type ProfileCompletionRow } from '@/lib/profile-items';

const LABEL = new Map(PROFILE_ITEMS.map((i) => [i.key, i.label]));

function barTone(p: number) {
  return p === 100 ? 'bg-emerald-500' : p >= 75 ? 'bg-emerald-400' : p >= 40 ? 'bg-amber-500' : 'bg-rose-500';
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ProfileCompletionTable({ rows }: { rows: ProfileCompletionRow[] }) {
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [incompleteOnly, setIncompleteOnly] = useState(false);

  const departments = useMemo(() => [...new Set(rows.map((r) => r.department).filter(Boolean))].sort(), [rows]);

  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!ql || r.name.toLowerCase().includes(ql) || r.email.toLowerCase().includes(ql) || r.employeeCode.toLowerCase().includes(ql)) &&
        (!dept || r.department === dept) &&
        (!incompleteOnly || r.percent < 100),
    );
  }, [rows, q, dept, incompleteOnly]);

  function downloadCsv() {
    const header = [
      'Employee ID', 'Name', 'Email', 'Department', 'Manager', 'Signed in', 'Completion %', 'Missing',
      ...PROFILE_ITEMS.map((i) => i.label),
    ];
    const lines = shown.map((r) => [
      r.employeeCode, r.name, r.email, r.department, r.manager, r.signedIn ? 'Yes' : 'No', r.percent,
      r.missing.map((k) => LABEL.get(k)).join('; '),
      ...PROFILE_ITEMS.map((i) => (r.missing.includes(i.key) ? 'No' : 'Yes')),
    ]);
    const csv = [header, ...lines].map((l) => l.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `profile-completion-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name, email or employee ID…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-8 text-[13px] placeholder:text-slate-400 focus:border-[#0C447C] focus:outline-none focus:ring-2 focus:ring-[#0C447C]/20"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <select
          value={dept}
          onChange={(e) => setDept(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700 focus:border-[#0C447C] focus:outline-none focus:ring-2 focus:ring-[#0C447C]/20"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700">
          <input type="checkbox" checked={incompleteOnly} onChange={(e) => setIncompleteOnly(e.target.checked)} className="accent-[#0C447C]" />
          Incomplete only
        </label>
        <button
          type="button"
          onClick={downloadCsv}
          disabled={!shown.length}
          className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0C447C] px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0a3a6b] disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          Download CSV ({shown.length})
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Department</th>
                <th className="w-44 px-4 py-2.5">Completion</th>
                <th className="px-4 py-2.5">Missing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => (
                <tr key={r.employeeId} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/directory/${r.employeeId}`} className="font-medium text-[#202658] hover:text-[#0C447C] hover:underline">
                      {r.name}
                    </Link>
                    <p className="text-[11px] text-slate-400">
                      {r.employeeCode}
                      {!r.signedIn && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">Not signed in yet</span>}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{r.department || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${barTone(r.percent)}`} style={{ width: `${r.percent}%` }} />
                      </div>
                      <span className="w-10 text-right text-[12px] font-semibold tabular-nums text-slate-700">{r.percent}%</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">{r.done} of {r.total}</p>
                  </td>
                  <td className="px-4 py-3">
                    {r.missing.length ? (
                      <div className="flex flex-wrap gap-1">
                        {r.missing.map((k) => (
                          <span key={k} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600">
                            {LABEL.get(k)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[12px] font-medium text-emerald-600">All done ✓</span>
                    )}
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-[13px] text-slate-400">No employees match these filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
