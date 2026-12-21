'use client';

import { reloadIfStale } from '@/lib/payroll/stale-page';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { Check, CheckCircle2, CloudUpload, FileSpreadsheet, Lock, ShieldCheck, Trash2, UserX, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDialog } from '@/components/ui/modal';
import { cn } from '@/lib/utils';
import type { PayrollEmployeeRef, PayrollRunMeta } from '@/lib/payroll/types';
import {
  buildMatcher,
  columnTotal,
  defaultPayMonth,
  detectColumns,
  formatINR,
  monthFromFileName,
  monthLabel,
  parseCsv,
  primaryAmountColumn,
  toTable,
  type PayrollPayload,
} from '@/lib/payroll/csv';
import { sha256Hex, VaultError } from '@/lib/payroll/vault-crypto';
import { saveMonth } from '@/lib/payroll/save-month';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

interface Parsed {
  fileName: string;
  fileSha256: string;
  headers: string[];
  rows: string[][];
}

interface Saved {
  month: string;
  version: number;
  fileName: string;
  sizeBytes: number;
  rows: number;
  people: number;
  shared: number;
}

type Stage = 'idle' | 'encrypting' | 'sealing' | 'saving';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function UploadPanel({
  vaultKey,
  vaultId,
  runs,
  directory,
  onSaved,
  onView,
}: {
  vaultKey: CryptoKey;
  vaultId: string;
  runs: PayrollRunMeta[];
  directory: PayrollEmployeeRef[];
  onSaved: (month: string) => void;
  onView: (month: string) => void;
}) {
  const { confirm, dialog } = useDialog();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [month, setMonth] = useState(defaultPayMonth());
  const [stage, setStage] = useState<Stage>('idle');
  const [sealed, setSealed] = useState({ done: 0, total: 0 });
  const [reading, setReading] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);

  const readFile = useCallback(async (file: File) => {
    setSaved(null);
    if (/\.(xlsx?|numbers)$/i.test(file.name)) {
      toast.error('Please export a CSV', {
        description: 'In Razorpay choose CSV, or open the file in Sheets/Excel and download it as .csv.',
      });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error('That file is larger than 5 MB — is it the right export?');
      return;
    }
    setReading(file.name);
    const [bytes] = await Promise.all([file.arrayBuffer().then((b) => new Uint8Array(b)), pause(750)]);
    setReading(null);
    const { headers, rows } = toTable(parseCsv(new TextDecoder().decode(bytes)));
    if (headers.length < 2 || rows.length === 0) {
      toast.error("Couldn't find a table in that file", { description: 'Expected a header row and one row per employee.' });
      return;
    }
    setParsed({ fileName: file.name, fileSha256: await sha256Hex(bytes), headers, rows });
    bytes.fill(0);
    setMonth(monthFromFileName(file.name) ?? defaultPayMonth());
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const analysis = useMemo(() => {
    if (!parsed) return null;
    const cols = detectColumns(parsed.headers, parsed.rows);
    const match = buildMatcher(directory);
    const matches = parsed.rows.map((r) => match(r, cols));
    const primary = primaryAmountColumn(cols);
    return {
      cols,
      matches,
      matched: matches.filter(Boolean).length,
      primary,
      total: columnTotal(parsed.rows, primary),
      unmatched: parsed.rows
        .map((r, i) => (matches[i] ? null : r[cols.name] || r[cols.id] || `Row ${i + 1}`))
        .filter((x): x is string => !!x),
    };
  }, [parsed, directory]);

  const existing = runs.find((r) => r.month === month);

  const save = async () => {
    if (!parsed) return;
    if (existing) {
      const ok = await confirm({
        title: `Replace ${monthLabel(month)}?`,
        body: `This month already has payroll (version ${existing.version}, by ${existing.uploadedByEmail}). The new file replaces it.`,
        confirmLabel: 'Replace',
        intent: 'danger',
      });
      if (!ok) return;
    }
    try {
      const payload: PayrollPayload = {
        v: 1,
        fileName: parsed.fileName,
        fileSha256: parsed.fileSha256,
        importedAt: new Date().toISOString(),
        headers: parsed.headers,
        rows: parsed.rows,
      };
      const res = await saveMonth({
        vaultKey,
        vaultId,
        month,
        payload,
        cols: analysis!.cols,
        people: analysis!.matches
          .map((ref, i) => (ref ? { ref, row: parsed.rows[i] } : null))
          .filter((x): x is NonNullable<typeof x> => !!x),
        onStage: setStage,
        onSealed: (done, total) => setSealed({ done, total }),
      });
      setSaved({
        month,
        version: res.version,
        fileName: parsed.fileName,
        sizeBytes: res.sizeBytes,
        rows: parsed.rows.length,
        people: res.people,
        shared: res.shared,
      });
      setParsed(null);
      onSaved(month);
      toast.success(`${monthLabel(month)} encrypted and saved`);
    } catch (e) {
      if (!reloadIfStale(e)) toast.error(e instanceof VaultError || e instanceof Error ? e.message : 'Saving failed.');
    } finally {
      setStage('idle');
    }
  };

  // ── After saving ──
  if (saved && !parsed) {
    return (
      <div className="rounded-3xl border border-emerald-200 bg-white p-8 text-center">
        <span className="vault-pop relative mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg shadow-emerald-500/30">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-emerald-500/30 [animation-iteration-count:2]" />
          <ShieldCheck className="relative h-8 w-8" />
        </span>
        <h3 className="mt-4 text-[20px] font-semibold text-slate-900">{monthLabel(saved.month)} is in the vault</h3>
        <p className="mt-1 text-[14px] text-slate-500">
          {saved.rows} rows · encrypted to {(saved.sizeBytes / 1024).toFixed(0)} KB of ciphertext · version {saved.version}
        </p>
        <p className="vault-rise mx-auto mt-3 inline-flex items-center gap-2 rounded-full bg-[#EBF3FE] px-3.5 py-1.5 text-[13px] text-[#0C447C] [animation-delay:200ms]">
          <Users className="h-4 w-4" />
          {saved.people} personal payslips created
          {saved.shared > 0 ? ` · ${saved.shared} shared with employees` : ''}
        </p>
        <div className="mx-auto mt-5 flex max-w-[520px] items-start gap-3 rounded-xl bg-amber-50 p-4 text-left ring-1 ring-amber-200">
          <Trash2 className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <p className="text-[13px] text-amber-900">
            Now delete <b className="break-all">{saved.fileName}</b> from your Downloads folder (and empty the Trash). The
            plain CSV on your laptop is now the weakest copy.
          </p>
        </div>
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="secondary" onClick={() => setSaved(null)}>
            Upload another month
          </Button>
          <Button onClick={() => onView(saved.month)}>View {monthLabel(saved.month)}</Button>
        </div>
      </div>
    );
  }

  // ── Reading the file ──
  if (reading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border-2 border-sky-300 bg-sky-50/60 px-6 py-16 text-center">
        <span className="vault-pop relative flex h-20 w-16 items-center justify-center overflow-hidden rounded-xl bg-white text-[#0C447C] shadow-md ring-1 ring-sky-200">
          <FileSpreadsheet className="h-8 w-8" />
          <span className="vault-scan absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-transparent via-sky-400/50 to-transparent" />
        </span>
        <p className="mt-4 text-[16px] font-semibold text-slate-900">Reading the file on this computer…</p>
        <p className="mt-1 max-w-[420px] truncate text-[13px] text-slate-500">{reading}</p>
      </div>
    );
  }

  // ── Drop zone ──
  if (!parsed || !analysis) {
    return (
      <>
        {dialog}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            // Only when the pointer leaves the zone itself, not one of its children.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          className={cn(
            'group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed px-6 py-16 text-center transition',
            dragging
              ? 'vault-glow scale-[1.01] border-sky-500 bg-sky-50'
              : 'border-slate-300 bg-white hover:border-[#0C447C]/50 hover:bg-[#F8FAFC]',
          )}
        >
          <span className="relative flex h-16 w-16 items-center justify-center">
            {dragging && (
              <>
                <span className="absolute -inset-3 animate-ping rounded-3xl bg-sky-400/20" />
                <span className="absolute -inset-1.5 animate-ping rounded-2xl bg-sky-400/25 [animation-delay:300ms]" />
              </>
            )}
            <span
              className={cn(
                'relative flex h-16 w-16 items-center justify-center rounded-2xl transition duration-300',
                dragging
                  ? 'animate-bounce bg-sky-500 text-white shadow-lg shadow-sky-500/40'
                  : 'bg-[#EBF3FE] text-[#0C447C] group-hover:-translate-y-1',
              )}
            >
              <CloudUpload className="h-8 w-8" />
            </span>
          </span>
          <p className="mt-4 text-[17px] font-semibold text-slate-900">
            {dragging ? 'Drop to read it here, on this computer' : 'Drag the Razorpay payroll CSV here'}
          </p>
          <p className="mt-1 text-[13px] text-slate-500">or click to choose a file · .csv up to 5 MB</p>
          <p className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[12px] text-slate-600">
            <Lock className="h-3 w-3" /> The file is read in this tab and never uploaded — only the encrypted result is saved
          </p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void readFile(f);
            }}
          />
        </div>
      </>
    );
  }

  // ── Preview ──
  const { cols, matches, matched, primary, total, unmatched } = analysis;
  const detected = (
    [
      ['Employee ID', cols.id],
      ['Name', cols.name],
      ['Email', cols.email],
      ['CTC', cols.ctc],
      ['Gross', cols.gross],
      ['Net pay', cols.net],
    ] as const
  ).filter(([, i]) => i >= 0);
  const previewCols = [cols.id, cols.name, cols.department, ...cols.money.slice(0, 4)].filter(
    (i, k, a) => i >= 0 && a.indexOf(i) === k,
  );

  return (
    <div className="space-y-4">
      {dialog}
      <SealingOverlay stage={stage} sealed={sealed} month={month} />
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start gap-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <FileSpreadsheet className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-slate-900">{parsed.fileName}</p>
            <p className="text-[12px] text-slate-500">
              {parsed.rows.length} rows · {parsed.headers.length} columns · read locally, not uploaded
            </p>
          </div>
          <button
            onClick={() => setParsed(null)}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Choose another file"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <Stat label="People in file" value={String(parsed.rows.length)} />
          <Stat
            label="Matched to directory"
            value={`${matched} / ${parsed.rows.length}`}
            tone={matched === parsed.rows.length ? 'green' : 'amber'}
          />
          <Stat
            label={primary >= 0 ? `Total ${parsed.headers[primary]}` : 'Total'}
            value={primary >= 0 ? formatINR(total) : '—'}
            blur
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-slate-500">Recognised:</span>
          {detected.map(([label, i]) => (
            <span key={label} className="rounded-full bg-[#EBF3FE] px-2.5 py-0.5 text-[12px] text-[#0C447C]">
              {label} → <span className="font-medium">{parsed.headers[i]}</span>
            </span>
          ))}
          {detected.length === 0 && <span className="text-[12px] text-amber-700">no standard columns — the table is kept as-is</span>}
        </div>

        {unmatched.length > 0 && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900 ring-1 ring-amber-200">
            <UserX className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Not found in the directory by Employee ID, email or name: {unmatched.slice(0, 6).join(', ')}
              {unmatched.length > 6 ? ` and ${unmatched.length - 6} more` : ''}. They&apos;ll still be saved.
            </p>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Preview · first {Math.min(8, parsed.rows.length)} rows
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-slate-50 text-left text-[12px] text-slate-500">
              <tr>
                <th className="w-8 px-4 py-2" />
                {previewCols.map((i) => (
                  <th key={i} className={cn('whitespace-nowrap px-4 py-2 font-medium', cols.money.includes(i) && 'text-right')}>
                    {parsed.headers[i]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {parsed.rows.slice(0, 8).map((r, k) => (
                <tr key={k} className="border-t border-slate-100">
                  <td className="px-4 py-2">
                    {matches[k] ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <UserX className="h-4 w-4 text-amber-500" />
                    )}
                  </td>
                  {previewCols.map((i) => (
                    <td
                      key={i}
                      className={cn(
                        'whitespace-nowrap px-4 py-2 text-slate-700',
                        cols.money.includes(i) && 'text-right tabular-nums blur-[5px] transition hover:blur-0',
                      )}
                    >
                      {r[i]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="sticky bottom-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
        <label className="flex items-center gap-2 text-[13px] text-slate-600">
          Pay month
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 px-2.5 text-[14px] text-slate-900 focus:border-[#0C447C] focus:outline-none"
          />
        </label>
        {existing && (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[12px] text-amber-800 ring-1 ring-amber-200">
            Replaces version {existing.version}
          </span>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={() => setParsed(null)} disabled={stage !== 'idle'}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={stage !== 'idle'} className="min-w-[210px]">
            {stage !== 'idle' ? (
              'Locking…'
            ) : (
              <>
                <Lock className="h-4 w-4" /> Encrypt &amp; save {monthLabel(month)}
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Full-screen progress while a month is encrypted, split into payslips and saved. */
export function SealingOverlay({ stage, sealed, month }: { stage: Stage; sealed: { done: number; total: number }; month: string }) {
  const [noise, setNoise] = useState('');
  useEffect(() => {
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const t = setInterval(
      () => setNoise(Array.from({ length: 44 }, () => abc[Math.floor(Math.random() * abc.length)]).join('')),
      70,
    );
    return () => clearInterval(t);
  }, []);
  if (stage === 'idle') return null;
  const order: Stage[] = ['encrypting', 'sealing', 'saving'];
  const at = order.indexOf(stage);
  const steps = [
    { label: `Encrypting ${monthLabel(month)}`, sub: 'AES-256 in this browser tab' },
    {
      label: 'Creating personal payslips',
      sub: sealed.total ? `${sealed.done} of ${sealed.total} people` : 'One locked record per person',
    },
    { label: 'Saving locked data', sub: 'Only ciphertext leaves this computer' },
  ];
  const pct = Math.round(((at + (stage === 'sealing' && sealed.total ? sealed.done / sealed.total : 0.5)) / order.length) * 100);
  return createPortal(
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm">
      <div className="vault-pop w-full max-w-[440px] rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
        <div className="flex items-center gap-3">
          <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0C447C] text-white">
            <span className="absolute inset-0 animate-ping rounded-2xl bg-[#0C447C]/25" />
            <Lock className="relative h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-slate-900">Locking payroll</p>
            <p className="truncate font-mono text-[11.5px] text-slate-400">{noise}</p>
          </div>
        </div>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="vault-stripes h-full rounded-full bg-[#0C447C] transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
        <ol className="mt-5 space-y-3">
          {steps.map((s, i) => (
            <li key={s.label} className="flex items-center gap-3">
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition',
                  i < at ? 'bg-emerald-500 text-white' : i === at ? 'bg-[#EBF3FE] text-[#0C447C] ring-2 ring-[#0C447C]/30' : 'bg-slate-100 text-slate-400',
                )}
              >
                {i < at ? <Check className="vault-pop h-4 w-4" strokeWidth={3} /> : i + 1}
              </span>
              <div>
                <p className={cn('text-[13.5px] font-medium', i > at ? 'text-slate-400' : 'text-slate-900')}>{s.label}</p>
                <p className="text-[12px] text-slate-500">{s.sub}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>,
    document.body,
  );
}

function Stat({ label, value, tone, blur }: { label: string; value: string; tone?: 'green' | 'amber'; blur?: boolean }) {
  return (
    <div className="rounded-xl bg-[#F8FAFC] p-3.5 ring-1 ring-slate-200/70">
      <p className="truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1 text-[20px] font-semibold tabular-nums',
          tone === 'green' ? 'text-emerald-700' : tone === 'amber' ? 'text-amber-700' : 'text-slate-900',
          blur && 'blur-[6px] transition hover:blur-0',
        )}
      >
        {value}
      </p>
    </div>
  );
}
