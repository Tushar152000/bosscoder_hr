import Image, { type StaticImageData } from 'next/image';
import { GraduationCap, Rocket } from 'lucide-react';
import bosscoder_logo from '@/assets/images/bosscoder_logo.svg';
import founders from '@/assets/images/teams/about_heroImg2.webp';
import bcaTeamNight from '@/assets/images/teams/bca-team-night.webp';
import bcaOutdoors from '@/assets/images/teams/bca-team-outdoors.webp';
import bstCohort from '@/assets/images/teams/bst-cohort.webp';
import bstCampus from '@/assets/images/teams/bst-campus.webp';
import bstProtothon from '@/assets/images/teams/bst-protothon.webp';
import { SantaHat } from '@/components/festive/santa-hat';
import { TypingHeadline } from '@/components/auth/typing-headline';
import { isChristmasSeason } from '@/lib/festive';
import { displayFont } from '@/lib/fonts';

const PHRASES = ['from first year to dream job.', 'upskilling working engineers.', 'educating future engineers.'] as const;

const BRANDS = [
  {
    name: 'Bosscoder Academy',
    tagline: 'Upskilling working engineers',
    icon: Rocket,
    accent: '#7DB4FF',
    photos: [
      { src: founders, alt: 'Bosscoder founders', position: 'object-top' },
      { src: bcaTeamNight, alt: 'The Bosscoder team at an evening get-together', position: 'object-center' },
      { src: bcaOutdoors, alt: 'The Bosscoder team outdoors', position: 'object-center' },
    ],
  },
  {
    name: 'Bosscoder School of Technology',
    tagline: 'Educating future engineers',
    icon: GraduationCap,
    accent: '#B4C3FF',
    photos: [
      { src: bstCohort, alt: 'A BST cohort cheering in front of the campus banners', position: 'object-center' },
      { src: bstCampus, alt: 'The Bosscoder School of Technology campus', position: 'object-center' },
      { src: bstProtothon, alt: 'BST students coding together at the Protothon hackathon', position: 'object-center' },
    ],
  },
] as const;

export function LoginLeftPanel() {
  return (
    <div className="relative flex w-full min-h-[220px] flex-col overflow-hidden bg-gradient-to-br from-[#171C49] via-[#1B2458] to-[#1A3274] p-8 text-white md:min-h-0 md:p-10">
      {/* soft backdrop glows over the gradient */}
      <div className="pointer-events-none absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-[#1371FF]/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 -left-32 h-[26rem] w-[26rem] rounded-full bg-[#5B7CFF]/15 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 right-1/4 h-64 w-64 rounded-full bg-[#2AA6FF]/10 blur-3xl" />

      <div className="relative z-10">
        <span className="relative inline-block">
          <Image src={bosscoder_logo} alt="Bosscoder" width={150} height={72} />
          {isChristmasSeason() && (
            <SantaHat style={{ left: '4%', width: '17%', top: 0, transform: 'translateY(-60%) rotate(-14deg)' }} />
          )}
        </span>
      </div>

      {/* Headline and photos sit together, centred in the space below the logo. */}
      <div className="relative z-10 flex flex-1 flex-col justify-center py-6 md:py-8">
        <p className="text-[11px] font-semibold uppercase tracking-[2.5px] text-[#9DB8FF]">One team · two missions</p>
        <h2
          className={`${displayFont.className} mt-3 text-[26px] font-semibold leading-[1.18] tracking-[-0.02em] text-white md:text-[40px]`}
        >
          Building India&apos;s engineers —
          {/* Its own line, so the typing never reflows the heading. */}
          <span className="block min-h-[1.18em]">
            <TypingHeadline phrases={PHRASES} />
          </span>
        </h2>

        <div className="mt-7 hidden grid-cols-2 gap-5 md:grid">
          {BRANDS.map((b) => (
            <PhotoCard key={b.name} {...b} />
          ))}
        </div>
      </div>
    </div>
  );
}

function PhotoCard({
  name,
  tagline,
  icon: Icon,
  accent,
  photos,
}: {
  name: string;
  tagline: string;
  icon: typeof Rocket;
  accent: string;
  photos: readonly { src: StaticImageData; alt: string; position: string }[];
}) {
  const [main, ...thumbs] = photos;
  return (
    <figure className="group flex flex-col gap-3">
      <div className="relative h-[clamp(14rem,36vh,24rem)] overflow-hidden rounded-2xl shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)] ring-1 ring-white/10">
        <Image
          src={main.src}
          alt={main.alt}
          fill
          sizes="(min-width: 768px) 30vw, 100vw"
          className={`object-cover ${main.position} transition-transform duration-700 ease-out group-hover:scale-105`}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#1B2050]/85 via-transparent to-transparent" />
        <span
          className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-[#1B2050]/70 px-2.5 py-1 text-[11px] font-semibold backdrop-blur"
          style={{ color: accent }}
        >
          <Icon className="h-3.5 w-3.5" />
          {tagline}
        </span>
        <figcaption className="absolute inset-x-4 bottom-3 text-[15px] font-semibold">{name}</figcaption>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {thumbs.map((t) => (
          <div key={t.alt} className="relative h-[clamp(6rem,17vh,11rem)] overflow-hidden rounded-xl shadow-[0_8px_20px_-10px_rgba(0,0,0,0.5)] ring-1 ring-white/10">
            <Image src={t.src} alt={t.alt} fill sizes="15vw" className={`object-cover ${t.position}`} />
          </div>
        ))}
      </div>
    </figure>
  );
}
