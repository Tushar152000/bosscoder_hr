'use client';

import { useEffect, useRef, useState } from 'react';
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

/** Common city names → state. Names shared by two states (Aurangabad, Bilaspur…) are left out. */
const CITY_STATE: Record<string, string> = Object.fromEntries(
  ([
  ['Uttar Pradesh', 'ghaziabad noida greaternoida lucknow kanpur agra varanasi banaras prayagraj allahabad meerut bareilly aligarh moradabad gorakhpur jhansi mathura vrindavan firozabad saharanpur muzaffarnagar ayodhya faizabad bulandshahr hapur rampur shahjahanpur etawah mainpuri sultanpur azamgarh jaunpur mirzapur ballia deoria basti gonda bahraich sitapur hardoi unnao raebareli barabanki lakhimpur pilibhit budaun etah kasganj hathras amroha bijnor shamli baghpat lalitpur banda mahoba fatehpur kaushambi amethi chandauli ghazipur mau kushinagar maharajganj siddharthnagar'],
  ['Delhi', 'delhi newdelhi'],
  ['Haryana', 'gurgaon gurugram faridabad panipat sonipat rohtak hisar karnal ambala panchkula yamunanagar kurukshetra bhiwani rewari palwal jhajjar sirsa jind kaithal fatehabad mahendragarh narnaul bahadurgarh manesar nuh'],
  ['Maharashtra', 'mumbai bombay navimumbai thane pune poona nagpur nashik chhatrapatisambhajinagar solapur kolhapur amravati sangli satara jalgaon akola latur dhule ahmednagar chandrapur parbhani nanded ichalkaranji jalna bhiwandi kalyan dombivli vasai virar panvel ulhasnagar mirabhayandar pimpri chinchwad pimprichinchwad ratnagiri wardha yavatmal beed osmanabad dharashiv gondia bhandara baramati lonavala'],
  ['Karnataka', 'bangalore bengaluru mysore mysuru mangalore mangaluru hubli dharwad hubballi belgaum belagavi gulbarga kalaburagi davanagere bellary ballari shimoga shivamogga tumkur tumakuru udupi manipal hassan bidar raichur vijayapura bijapur chitradurga mandya kolar'],
  ['Telangana', 'hyderabad secunderabad warangal karimnagar nizamabad khammam ramagundam mahbubnagar nalgonda adilabad siddipet suryapet'],
  ['Andhra Pradesh', 'visakhapatnam vizag vijayawada guntur nellore kurnool tirupati kakinada rajahmundry rajamahendravaram kadapa anantapur eluru ongole vizianagaram srikakulam chittoor machilipatnam amaravati'],
  ['Tamil Nadu', 'chennai madras coimbatore madurai tiruchirappalli trichy salem tirunelveli tiruppur tirupur vellore erode thoothukudi tuticorin dindigul thanjavur hosur nagercoil kanchipuram kanyakumari karur cuddalore kumbakonam ooty'],
  ['Kerala', 'kochi cochin ernakulam thiruvananthapuram trivandrum kozhikode calicut thrissur kollam kannur alappuzha alleppey palakkad malappuram kottayam pathanamthitta idukki kasaragod wayanad'],
  ['West Bengal', 'kolkata calcutta howrah durgapur asansol siliguri bardhaman burdwan kharagpur haldia malda baharampur krishnanagar darjeeling jalpaiguri'],
  ['Gujarat', 'ahmedabad surat vadodara baroda rajkot bhavnagar jamnagar gandhinagar junagadh anand nadiad morbi mehsana bharuch vapi navsari gandhidham bhuj porbandar valsad'],
  ['Rajasthan', 'jaipur jodhpur udaipur kota ajmer bikaner bhilwara alwar bharatpur sikar pali sriganganagar ganganagar tonk jhunjhunu churu barmer jaisalmer chittorgarh nagaur hanumangarh bhiwadi neemrana'],
  ['Madhya Pradesh', 'bhopal indore jabalpur gwalior ujjain sagar dewas satna ratlam rewa murwara katni singrauli burhanpur khandwa morena bhind chhindwara guna shivpuri vidisha damoh mandsaur neemuch hoshangabad narmadapuram itarsi sehore betul'],
  ['Bihar', 'patna gaya bhagalpur muzaffarpur darbhanga purnia arrah biharsharif begusarai katihar munger chapra saharsa sasaram hajipur dehri siwan motihari bettiah nalanda buxar kishanganj'],
  ['Jharkhand', 'ranchi jamshedpur dhanbad bokaro deoghar hazaribagh giridih ramgarh dumka phusro'],
  ['Odisha', 'bhubaneswar cuttack rourkela berhampur brahmapur sambalpur puri balasore baleshwar bhadrak baripada jharsuguda'],
  ['Punjab', 'ludhiana amritsar jalandhar patiala bathinda mohali hoshiarpur pathankot moga firozpur ferozepur kapurthala phagwara batala abohar rajpura'],
  ['Chandigarh', 'chandigarh'],
  ['Himachal Pradesh', 'shimla manali dharamshala kangra mandi solan kullu una chamba palampur baddi'],
  ['Uttarakhand', 'dehradun haridwar roorkee haldwani rudrapur kashipur rishikesh nainital almora mussoorie'],
  ['Jammu and Kashmir', 'jammu srinagar anantnag baramulla kathua udhampur sopore'],
  ['Ladakh', 'leh kargil'],
  ['Assam', 'guwahati silchar dibrugarh jorhat nagaon tinsukia tezpur bongaigaon'],
  ['Chhattisgarh', 'raipur bhilai durg korba rajnandgaon jagdalpur ambikapur'],
  ['Goa', 'panaji panjim margao madgaon vasco mapusa ponda'],
  ['Puducherry', 'puducherry pondicherry karaikal'],
  ['Sikkim', 'gangtok'],
  ['Meghalaya', 'shillong'],
  ['Manipur', 'imphal'],
  ['Mizoram', 'aizawl'],
  ['Nagaland', 'kohima dimapur'],
  ['Tripura', 'agartala'],
  ['Arunachal Pradesh', 'itanagar'],
  ] as const).flatMap(([state, names]) => names.split(' ').map((n) => [n, state])),
);

/** The state a typed city is in, or null if it isn't a city we know. */
export function stateFromCity(city: string | null | undefined): string | null {
  const c = squash(city ?? '').replace(/(city|district)$/, '');
  return c ? CITY_STATE[c] ?? null : null;
}

interface Props {
  value: string | null | undefined;
  onChange: (state: string) => void;
  /** When given and the person hasn't picked a state themselves, the state is filled in from it. */
  pincode?: string | null;
  /** Same, from the city name — used when the pincode doesn't settle it. */
  city?: string | null;
  id?: string;
}

/**
 * State picker for Indian addresses. Old free-text values are matched to the list
 * ("UP" → Uttar Pradesh); one that can't be matched stays selectable as typed.
 */
export function StateSelect({ value, onChange, pincode, city, id }: Props) {
  const current = value ?? '';
  const canonical = canonicalState(current);

  // Tidy a recognised spelling ("uttar pradesh", "UP") to the listed name.
  useEffect(() => {
    if (canonical && canonical !== current) onChange(canonical);
  }, [canonical, current, onChange]);

  // Fill the state in from the pincode (or else the city) — but only while it's empty or was
  // filled in by us. Once the person picks a state themselves, we never change it.
  const guess = stateFromPincode(pincode) ?? stateFromCity(city);
  const autoValue = useRef<string | null>(null);
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (picked || !guess || guess === current) return;
    if (!current.trim() || current === autoValue.current) {
      autoValue.current = guess;
      onChange(guess);
    }
  }, [picked, current, guess, onChange]);
  const autoFilled = !picked && !!current && current === autoValue.current;

  const unknown = current.trim() && !canonical ? current : null;
  return (
    <>
    <select
      id={id}
      className={INPUT_CLASS}
      value={canonical ?? current}
      onChange={(e) => {
        setPicked(true);
        onChange(e.target.value);
      }}
    >
      <option value="">Select state</option>
      {unknown && <option value={unknown}>{unknown}</option>}
      {INDIAN_STATES.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
    {autoFilled && (
      <span className="mt-1 text-[11px] text-slate-400">
        Filled in from your {stateFromPincode(pincode) ? 'pincode' : 'city'} — change it if it’s wrong
      </span>
    )}
    </>
  );
}
