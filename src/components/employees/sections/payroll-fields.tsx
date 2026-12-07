import { Field, INPUT_CLASS } from '@/components/forms/field';
import { COMPANIES, PAYROLL_COMPANIES } from '@/lib/constants/departments';
import type { EmployeeInput } from '@/types/employee';
import type { SetTopField } from './types';

/** Employee ID (Razorpay payroll), company, charter and payroll run company.
 *  Rendered inside a two-column form grid. */
export function PayrollFields({ form, set }: { form: EmployeeInput; set: SetTopField }) {
  const text = (v: string) => (v.trim() ? v : null);
  return (
    <>
      <Field label="Employee ID" optional helpText="Their Razorpay Payroll ID, e.g. E1122. Leave blank on a new hire to get the next HR ID (HR015…)">
        <input
          type="text"
          className={INPUT_CLASS}
          value={form.employeeCode ?? ''}
          onChange={(e) => set('employeeCode', text(e.target.value.toUpperCase()))}
          placeholder="E1122"
        />
      </Field>
      <Field label="Company" optional>
        <select
          className={INPUT_CLASS}
          value={form.company ?? ''}
          onChange={(e) => set('company', e.target.value || null)}
        >
          <option value="">—</option>
          {withCurrent(COMPANIES, form.company).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </Field>
      <Field label="Charter" optional helpText="e.g. Overall, Evolve, Transformer">
        <input
          type="text"
          className={INPUT_CLASS}
          value={form.charter ?? ''}
          onChange={(e) => set('charter', text(e.target.value))}
          placeholder="Overall"
        />
      </Field>
      <Field label="Payroll run company" optional>
        <select
          className={INPUT_CLASS}
          value={form.payrollCompany ?? ''}
          onChange={(e) => set('payrollCompany', e.target.value || null)}
        >
          <option value="">—</option>
          {withCurrent(PAYROLL_COMPANIES, form.payrollCompany).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </Field>
    </>
  );
}

/** The options, plus the stored value if it isn't one of them (so it still shows). */
function withCurrent(options: readonly string[], current: string | null): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options];
}
