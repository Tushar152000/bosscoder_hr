'use client';

import { useMemo, useState } from 'react';
import { Eye, EyeOff, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PayslipRecord } from '@/lib/payroll/types';
import { detectColumns, payslipRecord } from '@/lib/payroll/csv';
import { MyPay } from './my-pay';

const HEADERS = [
  'Employee ID', 'Employee Name', 'Email', 'Department', 'Designation', 'Pay Days', 'LOP Days', 'Annual CTC',
  'Basic', 'HRA', 'Special Allowance', 'Gross Pay', 'PF Employee', 'Professional Tax', 'TDS', 'Total Deductions', 'Net Pay',
];

const inr = (n: number) => Math.round(n).toLocaleString('en-IN');

/** Made-up payslips for a fictional employee — built in the browser, never stored anywhere. */
function demoRecords(): PayslipRecord[] {
  const months: { month: string; ctc: number; title: string; lop?: number }[] = [];
  for (let i = 0; i < 11; i++) {
    const month = `2026-${String(i + 1).padStart(2, '0')}`;
    const ctc = i < 3 ? 960_000 : i < 10 ? 1_092_000 : 1_332_000; // raise in Apr, promotion in Nov
    months.push({ month, ctc, title: i < 10 ? 'Software Engineer I' : 'Software Engineer II', lop: i === 6 ? 2 : 0 });
  }
  const ref = { employeeId: 'demo', employeeCode: 'DEMO-001', displayName: 'Demo Employee', email: 'demo@example.com', department: 'Technology' };

  return months.map(({ month, ctc, title, lop = 0 }) => {
    const payDays = 30 - lop;
    const gross = Math.round(((ctc / 12) * 0.95 * payDays) / 30);
    const basic = Math.round(gross * 0.4);
    const hra = Math.round(gross * 0.2);
    const special = gross - basic - hra;
    const pf = 1800;
    const pt = 200;
    const tds = Math.round(gross * (ctc > 1_200_000 ? 0.1 : 0.04));
    const ded = pf + pt + tds;
    const row = [
      'DEMO-001', 'Demo Employee', 'demo@example.com', 'Technology', title, String(payDays), String(lop), inr(ctc),
      inr(basic), inr(hra), inr(special), inr(gross), inr(pf), inr(pt), inr(tds), inr(ded), inr(gross - ded),
    ];
    return payslipRecord(month, HEADERS, row, detectColumns(HEADERS, [row]), ref);
  });
}

export function MyPayDemo() {
  const records = useMemo(demoRecords, []);
  const [reveal, setReveal] = useState(true);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3.5">
        <FlaskConical className="h-5 w-5 text-amber-700" />
        <div className="flex-1">
          <p className="text-[14px] font-semibold text-amber-900">Demo data — localhost only</p>
          <p className="text-[12.5px] text-amber-800/80">
            A fictional employee with made-up amounts, built in this browser tab. Nothing is read from or saved to the
            database, and this page doesn&apos;t exist in production.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setReveal((v) => !v)}>
          {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {reveal ? 'Hide amounts' : 'Show amounts'}
        </Button>
      </div>
      <MyPay records={records} reveal={reveal} />
    </div>
  );
}
