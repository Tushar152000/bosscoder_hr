import { Share2 } from 'lucide-react';
import { SocialLinks } from '@/components/layout/social-links';
import { BOSSCODER_SOCIALS, BST_SOCIALS } from '@/lib/social';

/** Bottom of Home: follow links for Bosscoder Academy and BST. */
export function HomeSocials() {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-white/70 bg-gradient-to-r from-[#EEF5FF]/75 via-white/55 to-white/45 px-5 py-4 shadow-[0_10px_30px_-14px_rgba(15,35,104,0.3)] ring-1 ring-[#DCE7F7]/70 backdrop-blur-md">
      <div className="pointer-events-none absolute -left-10 -top-16 h-40 w-40 rounded-full bg-[#1371FF]/10 blur-2xl" />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#0C447C] shadow-sm ring-1 ring-[#DCE7F7]">
            <Share2 className="h-[18px] w-[18px]" />
          </span>
          <div>
            <p className="text-[14px] font-semibold text-[#202658]">Stay connected</p>
            <p className="mt-0.5 text-[12.5px] text-slate-500">Follow what Bosscoder Academy and BST are sharing.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-[1.2px] text-slate-500">Bosscoder</span>
            <SocialLinks links={BOSSCODER_SOCIALS} brand="Bosscoder Academy" size="sm" />
          </div>
          <span aria-hidden="true" className="hidden h-7 w-px bg-[#DCE7F7] sm:block" />
          <div className="flex items-center gap-2.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-[1.2px] text-slate-500">BST</span>
            <SocialLinks links={BST_SOCIALS} brand="Bosscoder School of Technology" size="sm" />
          </div>
        </div>
      </div>
    </section>
  );
}
