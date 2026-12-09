'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Smartphone, Pencil, Check, Loader2 } from 'lucide-react';
import { PhoneField } from '@/components/forms/phone-field';
import { formatPhone, isValidMobile, toE164 } from '@/lib/phone';
import { updateMyPhoneAction } from '@/app/(app)/settings/account/actions';

/** Settings → Account: view / add / change your own mobile number. */
export function PhoneSection({ phone }: { phone: string | null }) {
  const router = useRouter();
  const hasValid = isValidMobile(phone);
  const [editing, setEditing] = useState(!hasValid); // open straight away if missing
  const [value, setValue] = useState(toE164(phone));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setError(null);
    if (!isValidMobile(value)) {
      setError('Enter a valid mobile number.');
      return;
    }
    startTransition(async () => {
      const res = await updateMyPhoneAction(value);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(true);
      setEditing(false);
      router.refresh();
      setTimeout(() => setSaved(false), 3000);
    });
  }

  return (
    <section id="phone" className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(15,35,104,0.05)] scroll-mt-20">
      <div className="px-4 md:px-5 py-4 border-b border-slate-100 flex items-center justify-between">
        <div>
          <p className="text-[13px] font-semibold text-slate-700">Mobile number</p>
          <p className="text-[12px] text-slate-400 mt-0.5">
            Used by HR to reach you and for payroll records.
          </p>
        </div>
        {hasValid && !editing && (
          <button
            type="button"
            onClick={() => { setEditing(true); setSaved(false); }}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-500 hover:text-slate-800 transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit
          </button>
        )}
      </div>

      <div className="px-4 md:px-5 py-4">
        {saved && (
          <div className="mb-4 flex items-center gap-2.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <p className="text-[12px] font-medium text-emerald-800">Mobile number saved. Thanks!</p>
          </div>
        )}

        {hasValid && !editing && (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4 text-sky-600" />
            </div>
            <div>
              <p className="text-[14px] font-semibold text-slate-900 tabular-nums">{formatPhone(phone)}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Changed your number? Edit it here.</p>
            </div>
          </div>
        )}

        {editing && (
          <div className="space-y-4">
            {!hasValid && (
              <div className="flex items-start gap-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-3">
                <Smartphone className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <p className="text-[12px] text-amber-800 leading-relaxed">
                  {phone
                    ? "The number we have for you doesn't look right. Please enter your current mobile number."
                    : "We don't have your mobile number yet. Please add it below."}
                </p>
              </div>
            )}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0">
                <PhoneField id="my-phone" value={value} onChange={setValue} required />
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isPending}
                  className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-medium bg-[#0C447C] text-white hover:bg-[#0a3a6b] disabled:opacity-50 transition-colors"
                >
                  {isPending ? (
                    <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…</>
                  ) : (
                    <><Check className="w-3.5 h-3.5" /> Save</>
                  )}
                </button>
                {hasValid && (
                  <button
                    type="button"
                    onClick={() => { setEditing(false); setError(null); setValue(toE164(phone)); }}
                    className="shrink-0 text-[12px] text-slate-400 hover:text-slate-700 transition-colors"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            {error && (
              <p className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
