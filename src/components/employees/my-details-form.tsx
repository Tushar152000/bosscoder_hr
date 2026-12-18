'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, History, IdCard, Loader2, MapPin, PhoneCall, Smartphone, Users } from 'lucide-react';
import { Field, INPUT_CLASS } from '@/components/forms/field';
import { PhoneField } from '@/components/forms/phone-field';
import { StateSelect } from '@/components/forms/state-select';
import { IdentityDocuments, type IdDocument } from '@/components/employees/identity-documents';
import { updateMyDetailsAction } from '@/app/(app)/profile/actions';
import type { AddressFields, FamilyFields, PreviousEmploymentFields } from '@/types/employee';

export interface MyDetails {
  /** E.164, or null when not on record. */
  phone: string | null;
  personalEmail: string | null;
  identity: { pan: string | null; aadhaar: string | null };
  uan: string | null;
  address: AddressFields;
  permanentAddress: AddressFields;
  permanentSame: boolean;
  family: FamilyFields;
  emergencyContact: { name: string | null; phone: string | null; relation: string | null };
  /** YYYY-MM-DD */
  dob: string | null;
  previousEmployment: PreviousEmploymentFields;
}

/** The employee's own ID numbers, address, family and emergency contact. */
/** "1234 5678 9012" while typing; spaces are stripped when saving. */
const groupDigits = (v: string) => v.replace(/\D/g, '').slice(0, 12).replace(/(\d{4})(?=\d)/g, '$1 ');

export function MyDetailsForm({
  employeeId,
  initial,
  idDocs,
}: {
  employeeId: string;
  initial: MyDetails;
  idDocs: IdDocument[];
}) {
  const router = useRouter();
  const [d, setD] = useState<MyDetails>({
    ...initial,
    identity: { ...initial.identity, aadhaar: initial.identity.aadhaar ? groupDigits(initial.identity.aadhaar) : null },
    uan: initial.uan ? groupDigits(initial.uan) : null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const err = (k: string) => errors[k] ?? null;

  function patch(next: Partial<MyDetails>) {
    setD((prev) => ({ ...prev, ...next }));
    setSaved(false);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    start(async () => {
      const res = await updateMyDetailsAction(d).catch(() => ({ ok: false as const, errors: { form: 'Could not save — try again.' } }));
      if (!res.ok) { setErrors(res.errors); return; }
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <Card id="phone" icon={Smartphone} title="Contact">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Mobile number" error={err('phone')} helpText="HR uses it to reach you and for payroll">
            <PhoneField value={d.phone ?? ''} onChange={(v) => patch({ phone: v || null })} />
          </Field>
          <Field label="Personal email" optional error={err('personalEmail')}>
            <input
              type="email"
              className={INPUT_CLASS}
              placeholder="you@gmail.com"
              value={d.personalEmail ?? ''}
              onChange={(e) => patch({ personalEmail: e.target.value })}
            />
          </Field>
        </div>
      </Card>

      <Card id="identity" icon={IdCard} title="Identity">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="PAN" error={err('pan')}>
            <input
              className={`${INPUT_CLASS} uppercase`}
              maxLength={10}
              placeholder="ABCDE1234F"
              value={d.identity.pan ?? ''}
              onChange={(e) => patch({ identity: { ...d.identity, pan: e.target.value.toUpperCase() } })}
            />
          </Field>
          <Field label="Aadhaar" error={err('aadhaar')}>
            <input
              className={INPUT_CLASS}
              inputMode="numeric"
              maxLength={14}
              placeholder="1234 5678 9012"
              value={d.identity.aadhaar ?? ''}
              onChange={(e) => patch({ identity: { ...d.identity, aadhaar: groupDigits(e.target.value) } })}
            />
          </Field>
          <Field label="UAN" optional error={err('uan')}>
            <input
              className={INPUT_CLASS}
              inputMode="numeric"
              maxLength={14}
              placeholder="1234 5678 9012"
              value={d.uan ?? ''}
              onChange={(e) => patch({ uan: groupDigits(e.target.value) })}
            />
          </Field>
          <Field label="Date of birth" error={err('dob')} helpText="Used for your birthday wishes">
            <input
              type="date"
              className={INPUT_CLASS}
              max={new Date().toISOString().slice(0, 10)}
              value={d.dob ?? ''}
              onChange={(e) => patch({ dob: e.target.value || null })}
            />
          </Field>
        </div>
        <div id="id-documents" className="mt-5 scroll-mt-20 border-t border-slate-100 pt-4">
          <p className="mb-1 text-[12px] font-medium text-slate-700">ID card photos</p>
          <p className="mb-3 text-[11.5px] text-slate-500">
            Clear photos or scans of your Aadhaar (both sides) and PAN card. They upload straight away — no need to press Save.
          </p>
          <IdentityDocuments employeeId={employeeId} docs={idDocs} canUpload />
        </div>
      </Card>

      <Card id="address" icon={MapPin} title="Address">
        <p className="mb-2 text-[12px] font-medium text-slate-700">Current address</p>
        <AddressInputs
          prefix="address"
          value={d.address}
          err={err}
          onChange={(k, v) => patch({ address: { ...d.address, [k]: v } })}
        />
        <label className="mt-4 flex items-center gap-2 text-[13px] text-slate-800">
          <input
            type="checkbox"
            checked={d.permanentSame}
            onChange={(e) => patch({ permanentSame: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 accent-[#0C447C]"
          />
          Permanent address is the same
        </label>
        {!d.permanentSame && (
          <div className="mt-4">
            <p className="mb-2 text-[12px] font-medium text-slate-700">Permanent address</p>
            <AddressInputs
              prefix="permanentAddress"
              value={d.permanentAddress}
              err={err}
              onChange={(k, v) => patch({ permanentAddress: { ...d.permanentAddress, [k]: v } })}
            />
          </div>
        )}
      </Card>

      <Card id="family" icon={Users} title="Family">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Father's name">
            <input className={INPUT_CLASS} value={d.family.fatherName ?? ''} onChange={(e) => patch({ family: { ...d.family, fatherName: e.target.value } })} />
          </Field>
          <Field label="Father's mobile" error={err('family.fatherPhone')}>
            <PhoneField value={d.family.fatherPhone ?? ''} onChange={(v) => patch({ family: { ...d.family, fatherPhone: v } })} />
          </Field>
          <Field label="Mother's name">
            <input className={INPUT_CLASS} value={d.family.motherName ?? ''} onChange={(e) => patch({ family: { ...d.family, motherName: e.target.value } })} />
          </Field>
          <Field label="Mother's mobile" error={err('family.motherPhone')}>
            <PhoneField value={d.family.motherPhone ?? ''} onChange={(v) => patch({ family: { ...d.family, motherPhone: v } })} />
          </Field>
        </div>
      </Card>

      <Card id="emergency" icon={PhoneCall} title="Emergency contact">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-slate-600">Same as above?</span>
          {([
            ['Father', d.family.fatherName, d.family.fatherPhone],
            ['Mother', d.family.motherName, d.family.motherPhone],
          ] as const).map(([relation, name, mobile]) => {
            const active =
              !!name &&
              d.emergencyContact.name === name &&
              d.emergencyContact.phone === mobile &&
              d.emergencyContact.relation === relation;
            return (
              <button
                key={relation}
                type="button"
                disabled={!name && !mobile}
                title={!name && !mobile ? `Fill in your ${relation.toLowerCase()}'s details above first` : undefined}
                onClick={() => patch({ emergencyContact: { name: name ?? null, phone: mobile ?? null, relation } })}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'border-[#0C447C] bg-[#E6F1FB] text-[#0C447C]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {active && <Check className="h-3 w-3" />}
                Use {relation.toLowerCase()}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Name">
            <input className={INPUT_CLASS} value={d.emergencyContact.name ?? ''} onChange={(e) => patch({ emergencyContact: { ...d.emergencyContact, name: e.target.value } })} />
          </Field>
          <Field label="Mobile" error={err('emergencyContact.phone')}>
            <PhoneField value={d.emergencyContact.phone ?? ''} onChange={(v) => patch({ emergencyContact: { ...d.emergencyContact, phone: v } })} />
          </Field>
          <Field label="Relation">
            <input
              className={INPUT_CLASS}
              placeholder="e.g. Brother"
              value={d.emergencyContact.relation ?? ''}
              onChange={(e) => patch({ emergencyContact: { ...d.emergencyContact, relation: e.target.value } })}
            />
          </Field>
        </div>
      </Card>

      <Card icon={History} title="Previous employment">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Company" helpText="Leave blank if this is your first job">
            <input className={INPUT_CLASS} value={d.previousEmployment.company ?? ''} onChange={(e) => patch({ previousEmployment: { ...d.previousEmployment, company: e.target.value } })} />
          </Field>
          <Field label="Reporting manager">
            <input className={INPUT_CLASS} value={d.previousEmployment.managerName ?? ''} onChange={(e) => patch({ previousEmployment: { ...d.previousEmployment, managerName: e.target.value } })} />
          </Field>
          <Field label="Manager's mobile" error={err('previousEmployment.managerPhone')}>
            <PhoneField value={d.previousEmployment.managerPhone ?? ''} onChange={(v) => patch({ previousEmployment: { ...d.previousEmployment, managerPhone: v } })} />
          </Field>
          <Field label="Manager's email" error={err('previousEmployment.managerEmail')}>
            <input type="email" className={INPUT_CLASS} value={d.previousEmployment.managerEmail ?? ''} onChange={(e) => patch({ previousEmployment: { ...d.previousEmployment, managerEmail: e.target.value } })} />
          </Field>
        </div>
      </Card>

      <div className="sticky bottom-0 -mx-4 flex items-center justify-end gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-xl md:border">
        {errors.form && <p className="mr-auto text-[12px] text-red-600">{errors.form}</p>}
        {!errors.form && Object.keys(errors).length > 0 && (
          <p className="mr-auto text-[12px] text-red-600">Fix the highlighted fields.</p>
        )}
        {saved && (
          <p className="mr-auto flex items-center gap-1 text-[12px] font-medium text-[#0F6E56]">
            <Check className="h-3.5 w-3.5" /> Saved
          </p>
        )}
        <Link
          href={`/directory/${employeeId}`}
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
        >
          Back to profile
        </Link>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0C447C] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0a3a6b] disabled:opacity-60"
        >
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {pending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

function Card({ id, icon: Icon, title, children }: { id?: string; icon: typeof IdCard; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.05)]">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 md:px-5">
        <Icon className="h-4 w-4 text-[#0C447C]" />
        <p className="text-[13px] font-semibold text-slate-700">{title}</p>
      </div>
      <div className="px-4 py-4 md:px-5">{children}</div>
    </section>
  );
}

function AddressInputs({
  prefix,
  value,
  onChange,
  err,
}: {
  prefix: string;
  value: AddressFields;
  onChange: (k: keyof AddressFields, v: string) => void;
  err: (path: string) => string | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label="House / flat, street" className="sm:col-span-2">
        <input className={INPUT_CLASS} value={value.line1 ?? ''} onChange={(e) => onChange('line1', e.target.value)} />
      </Field>
      <Field label="Area / landmark" optional className="sm:col-span-2">
        <input className={INPUT_CLASS} value={value.line2 ?? ''} onChange={(e) => onChange('line2', e.target.value)} />
      </Field>
      <Field label="City">
        <input className={INPUT_CLASS} value={value.city ?? ''} onChange={(e) => onChange('city', e.target.value)} />
      </Field>
      <Field label="State">
        <StateSelect value={value.state} pincode={value.pincode} onChange={(v) => onChange('state', v)} />
      </Field>
      <Field label="Pincode" error={err(`${prefix}.pincode`)}>
        <input
          className={INPUT_CLASS}
          inputMode="numeric"
          maxLength={6}
          value={value.pincode ?? ''}
          onChange={(e) => onChange('pincode', e.target.value.replace(/\D/g, ''))}
        />
      </Field>
    </div>
  );
}
