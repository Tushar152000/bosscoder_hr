'use client';

import { useEffect } from 'react';
import { INPUT_CLASS } from '@/components/forms/field';

/** Indian states and union territories, for address forms. */
export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  // Union territories
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
] as const;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** Short forms and old names people type, mapped to the list above. */
const ALIASES: Record<string, string> = {
  up: 'Uttar Pradesh', mp: 'Madhya Pradesh', hp: 'Himachal Pradesh', ap: 'Andhra Pradesh', tn: 'Tamil Nadu',
  wb: 'West Bengal', jk: 'Jammu and Kashmir', uk: 'Uttarakhand', cg: 'Chhattisgarh', mh: 'Maharashtra',
  rj: 'Rajasthan', hr: 'Haryana', pb: 'Punjab', gj: 'Gujarat', ka: 'Karnataka', kl: 'Kerala', br: 'Bihar',
  jh: 'Jharkhand', od: 'Odisha', ts: 'Telangana', tg: 'Telangana', dl: 'Delhi',
  orissa: 'Odisha', uttaranchal: 'Uttarakhand', pondicherry: 'Puducherry', newdelhi: 'Delhi',
  delhincr: 'Delhi', ncr: 'Delhi', nctofdelhi: 'Delhi', jammukashmir: 'Jammu and Kashmir',
  andaman: 'Andaman and Nicobar Islands', andamannicobar: 'Andaman and Nicobar Islands',
};

/** The listed state a typed value means, or null if it isn't recognised. */
export function canonicalState(value: string | null | undefined): string | null {
  const v = squash(value ?? '');
  if (!v) return null;
  return INDIAN_STATES.find((s) => squash(s) === v) ?? ALIASES[v] ?? null;
}

/** Best guess of the state from a 6-digit Indian pincode (postal circle), or null. */
export function stateFromPincode(pincode: string | null | undefined): string | null {
  const pin = (pincode ?? '').trim();
  if (!/^[1-9]\d{5}$/.test(pin)) return null;
  const p2 = Number(pin.slice(0, 2));
  const p3 = Number(pin.slice(0, 3));
  if (p3 === 160) return 'Chandigarh';
  if (p3 === 194) return 'Ladakh';
  if (p3 === 403) return 'Goa';
  if (p3 === 605 || p3 === 609) return 'Puducherry';
  if (p3 === 737) return 'Sikkim';
  if (p3 === 744) return 'Andaman and Nicobar Islands';
  if (p3 === 396 && /^3962[01]/.test(pin)) return 'Dadra and Nagar Haveli and Daman and Diu';
  if ([246, 248, 249, 262, 263].includes(p3)) return 'Uttarakhand';
  if (p3 >= 790 && p3 <= 792) return 'Arunachal Pradesh';
  if (p3 === 793 || p3 === 794) return 'Meghalaya';
  if (p3 === 795) return 'Manipur';
  if (p3 === 796) return 'Mizoram';
  if (p3 === 797 || p3 === 798) return 'Nagaland';
  if (p3 === 799) return 'Tripura';
  if ([813, 814, 815, 816, 822, 825, 826, 827, 828, 829, 831, 832, 833, 834, 835].includes(p3)) return 'Jharkhand';
  if (p2 === 11) return 'Delhi';
  if (p2 === 12 || p2 === 13) return 'Haryana';
  if (p2 >= 14 && p2 <= 16) return 'Punjab';
  if (p2 === 17) return 'Himachal Pradesh';
  if (p2 === 18 || p2 === 19) return 'Jammu and Kashmir';
  if (p2 >= 20 && p2 <= 28) return 'Uttar Pradesh';
  if (p2 >= 30 && p2 <= 34) return 'Rajasthan';
  if (p2 >= 36 && p2 <= 39) return 'Gujarat';
  if (p2 >= 40 && p2 <= 44) return 'Maharashtra';
  if (p2 >= 45 && p2 <= 48) return 'Madhya Pradesh';
  if (p2 === 49) return 'Chhattisgarh';
  if (p2 === 50) return 'Telangana';
  if (p2 >= 51 && p2 <= 53) return 'Andhra Pradesh';
  if (p2 >= 56 && p2 <= 59) return 'Karnataka';
  if (p2 >= 60 && p2 <= 64) return 'Tamil Nadu';
  if (p2 >= 67 && p2 <= 69) return 'Kerala';
  if (p2 >= 70 && p2 <= 74) return 'West Bengal';
  if (p2 >= 75 && p2 <= 77) return 'Odisha';
  if (p2 === 78) return 'Assam';
  if (p2 >= 80 && p2 <= 85) return 'Bihar';
  return null;
}

interface Props {
  value: string | null | undefined;
  onChange: (state: string) => void;
  /** When given and no state is picked yet, the state is filled in from it. */
  pincode?: string | null;
  id?: string;
}

/**
 * State picker for Indian addresses. Old free-text values are matched to the list
 * ("UP" → Uttar Pradesh); one that can't be matched stays selectable as typed.
 */
export function StateSelect({ value, onChange, pincode, id }: Props) {
  const current = value ?? '';
  const canonical = canonicalState(current);

  // Tidy a recognised spelling ("uttar pradesh", "UP") to the listed name.
  useEffect(() => {
    if (canonical && canonical !== current) onChange(canonical);
  }, [canonical, current, onChange]);

  // Nothing picked yet: fill it in from the pincode.
  const guess = stateFromPincode(pincode);
  useEffect(() => {
    if (!current.trim() && guess) onChange(guess);
  }, [current, guess, onChange]);

  const unknown = current.trim() && !canonical ? current : null;
  return (
    <select
      id={id}
      className={INPUT_CLASS}
      value={canonical ?? current}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Select state</option>
      {unknown && <option value={unknown}>{unknown}</option>}
      {INDIAN_STATES.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}
