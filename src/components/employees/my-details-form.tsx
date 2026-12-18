'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Camera, Check, FileImage, History, IdCard, Loader2, Lock, MapPin, PhoneCall, Smartphone, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isValidMobile } from '@/lib/phone';
import type { ProfileCompletion, ProfileItemKey } from '@/lib/profile-items';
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
  completion,
}: {
  employeeId: string;
  initial: MyDetails;
  idDocs: IdDocument[];
  /** Saved completion — photo and ID card photos come from here; the rest is live from the form. */
  completion: ProfileCompletion | null;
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

  // Live checklist: what's typed counts straight away; photo + ID card photos come from the server.
  const savedMissing = new Set<ProfileItemKey>(completion?.missing ?? []);
  const live: Record<ProfileItemKey, boolean> = {
    photo: !savedMissing.has('photo'),
    phone: isValidMobile(d.phone),
    personalEmail: !!d.personalEmail?.trim(),
    dob: !!d.dob,
    pan: !!d.identity.pan?.trim(),
    aadhaar: !!d.identity.aadhaar?.trim(),
    address: !!d.address.line1?.trim(),
    permanentAddress: d.permanentSame ? !!d.address.line1?.trim() : !!d.permanentAddress.line1?.trim(),
    family: !!(d.family.fatherName?.trim() || d.family.motherName?.trim()),
    emergency: !!(d.emergencyContact.name?.trim() && d.emergencyContact.phone),
    aadhaarFront: !savedMissing.has('aadhaarFront'),
    aadhaarBack: !savedMissing.has('aadhaarBack'),
    panCard: !savedMissing.has('panCard'),
  };
  const doneCount = Object.values(live).filter(Boolean).length;
  const total = Object.keys(live).length;
  const percent = Math.round((doneCount / total) * 100);

  const sections: { id: string; label: string; icon: typeof IdCard; done: boolean | null }[] = [
    { id: 'phone', label: 'Contact', icon: Smartphone, done: live.phone && live.personalEmail },
    { id: 'identity', label: 'Identity', icon: IdCard, done: live.pan && live.aadhaar && live.dob },
    { id: 'id-documents', label: 'ID card photos', icon: FileImage, done: live.aadhaarFront && live.aadhaarBack && live.panCard },
    { id: 'address', label: 'Address', icon: MapPin, done: live.address && live.permanentAddress },
    { id: 'family', label: 'Family', icon: Users, done: live.family },
    { id: 'emergency', label: 'Emergency contact', icon: PhoneCall, done: live.emergency },
    { id: 'previous', label: 'Previous employment', icon: History, done: null },
  ];
  const doneOf = (id: string) => sections.find((x) => x.id === id)?.done ?? null;

  // Highlight the section currently in view.
  const [active, setActive] = useState('phone');
  useEffect(() => {
    const els = ['phone', 'identity', 'id-documents', 'address', 'family', 'emergency', 'previous']
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-90px 0px -55% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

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
    <form onSubmit={save} className="grid items-start gap-6 lg:grid-cols-[264px_minmax(0,1fr)]">
      {/* Left rail: progress + sections */}
      <aside className="hidden space-y-4 lg:sticky lg:top-24 lg:block">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,35,104,0.05)]">
          <div className="flex items-center gap-3.5">
            <Ring percent={percent} />
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[#202658]">
                {percent === 100 ? 'Profile complete' : 'Profile progress'}
              </p>
              <p className="mt-0.5 text-[12px] text-slate-500">
                <span className="font-semibold tabular-nums text-slate-700">{doneCount}</span> of {total} done
              </p>
            </div>
          </div>
          {!live.photo && (
            <Link
              href={`/directory/${employeeId}`}
              className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-[12px] font-medium text-[#0C447C] hover:border-[#0C447C] hover:bg-[#F3F8FD]"
            >
              <Camera className="h-3.5 w-3.5" /> Add a profile photo
            </Link>
          )}
        </div>

        <nav aria-label="Sections" className="rounded-2xl border border-slate-200/80 bg-white p-2 shadow-[0_1px_3px_rgba(15,35,104,0.05)]">
          {sections.map(({ id, label, icon: Icon, done }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={active === id ? 'location' : undefined}
              className={cn(
                'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition',
                active === id ? 'bg-[#E6F1FB] font-semibold text-[#0C447C]' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )}
            >
              <Icon className={cn('h-4 w-4 shrink-0', active === id ? 'text-[#0C447C]' : 'text-slate-400')} />
              <span className="flex-1 truncate">{label}</span>
              <StatusDot done={done} />
            </a>
          ))}
        </nav>

        <p className="flex gap-2 px-1 text-[11.5px] leading-relaxed text-slate-400">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Only you, HR and the founders can see these details.
        </p>
      </aside>

      <div className="min-w-0 space-y-5">
      <div className="grid items-start gap-5 xl:grid-cols-2">
      <Card id="phone" icon={Smartphone} title="Contact" done={doneOf('phone')} className="xl:col-span-2">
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

      <Card id="identity" icon={IdCard} title="Identity" done={doneOf('identity')} className="xl:col-span-2">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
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

      <Card id="address" icon={MapPin} title="Address" done={doneOf('address')} className="xl:col-span-2">
        <div className={cn('grid gap-x-8 gap-y-5', !d.permanentSame && 'xl:grid-cols-2')}>
        <div>
        <p className="mb-2 text-[12px] font-medium text-slate-700">Current address</p>
        <AddressInputs
          prefix="address"
          value={d.address}
          err={err}
          wide={d.permanentSame}
          onChange={(k, v) => patch({ address: { ...d.address, [k]: v } })}
        />
        </div>
        {!d.permanentSame && (
          <div>
            <p className="mb-2 text-[12px] font-medium text-slate-700">Permanent address</p>
            <AddressInputs
              prefix="permanentAddress"
              value={d.permanentAddress}
              err={err}
              wide={false}
              onChange={(k, v) => patch({ permanentAddress: { ...d.permanentAddress, [k]: v } })}
            />
          </div>
        )}
        </div>
        <label className="mt-4 flex items-center gap-2 text-[13px] text-slate-800">
          <input
            type="checkbox"
            checked={d.permanentSame}
            onChange={(e) => patch({ permanentSame: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 accent-[#0C447C]"
          />
          Permanent address is the same
        </label>
      </Card>

      <Card id="family" icon={Users} title="Family" done={doneOf('family')} className="h-full">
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

      <Card id="emergency" icon={PhoneCall} title="Emergency contact" done={doneOf('emergency')} className="h-full">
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input className={INPUT_CLASS} value={d.emergencyContact.name ?? ''} onChange={(e) => patch({ emergencyContact: { ...d.emergencyContact, name: e.target.value } })} />
          </Field>
          <Field label="Mobile" error={err('emergencyContact.phone')} className="sm:col-span-2">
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

      <Card id="previous" icon={History} title="Previous employment" subtitle="Optional" className="xl:col-span-2">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
      </div>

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
      </div>
    </form>
  );
}

function Card({
  id,
  icon: Icon,
  title,
  subtitle,
  done = null,
  className,
  children,
}: {
  id?: string;
  icon: typeof IdCard;
  title: string;
  subtitle?: string;
  /** true = complete, false = something missing, null = no badge. */
  done?: boolean | null;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn('scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.05)]', className)}
    >
      <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3 md:px-5">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#E6F1FB]">
          <Icon className="h-3.5 w-3.5 text-[#0C447C]" />
        </span>
        <p className="text-[13.5px] font-semibold text-slate-800">{title}</p>
        {subtitle && <span className="text-[11.5px] text-slate-400">{subtitle}</span>}
        {done === true && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
            <Check className="h-3 w-3" strokeWidth={3} /> Complete
          </span>
        )}
        {done === false && (
          <span className="ml-auto rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Needs info</span>
        )}
      </div>
      <div className="px-4 py-4 md:px-5">{children}</div>
    </section>
  );
}

/** Progress ring for the left rail. */
function Ring({ percent }: { percent: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const tone = percent >= 75 ? '#10B981' : percent >= 40 ? '#F59E0B' : '#F43F5E';
  return (
    <div className="relative h-14 w-14 shrink-0" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completion">
      <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke="#EEF2F7" strokeWidth="5" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - percent / 100)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[13px] font-bold tabular-nums text-[#202658]">{percent}%</span>
    </div>
  );
}

function StatusDot({ done }: { done: boolean | null }) {
  if (done === null) return <span className="text-[10.5px] text-slate-400">Optional</span>;
  return done ? (
    <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-500 text-white" title="Complete">
      <Check className="h-2.5 w-2.5" strokeWidth={4} />
    </span>
  ) : (
    <span className="h-2 w-2 rounded-full bg-amber-400" title="Needs info" />
  );
}

function AddressInputs({
  prefix,
  value,
  onChange,
  err,
  wide = false,
}: {
  prefix: string;
  /** Full card width: street + area side by side, city/state/pincode in one row. */
  wide?: boolean;
  value: AddressFields;
  onChange: (k: keyof AddressFields, v: string) => void;
  err: (path: string) => string | null;
}) {
  return (
    <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2', wide && 'xl:grid-cols-6')}>
      <Field label="House / flat, street" className={cn('sm:col-span-2', wide && 'xl:col-span-3')}>
        <input className={INPUT_CLASS} value={value.line1 ?? ''} onChange={(e) => onChange('line1', e.target.value)} />
      </Field>
      <Field label="Area / landmark" optional className={cn('sm:col-span-2', wide && 'xl:col-span-3')}>
        <input className={INPUT_CLASS} value={value.line2 ?? ''} onChange={(e) => onChange('line2', e.target.value)} />
      </Field>
      <Field label="City" className={cn(wide && 'xl:col-span-2')}>
        <input className={INPUT_CLASS} value={value.city ?? ''} onChange={(e) => onChange('city', e.target.value)} />
      </Field>
      <Field label="State" className={cn(wide && 'xl:col-span-2')}>
        <StateSelect value={value.state} pincode={value.pincode} city={value.city} onChange={(v) => onChange('state', v)} />
      </Field>
      <Field label="Pincode" error={err(`${prefix}.pincode`)} className={cn(wide && 'xl:col-span-2')}>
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
