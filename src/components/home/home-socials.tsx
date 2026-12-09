import { SocialLinks } from '@/components/layout/social-links';
import { BOSSCODER_SOCIALS, BST_SOCIALS } from '@/lib/social';

/** Bottom of Home: follow links for Bosscoder Academy and BST. */
export function HomeSocials() {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-[13px] font-semibold text-slate-800">Stay connected</p>
        <p className="mt-0.5 text-[12px] text-slate-500">Follow what Bosscoder Academy and BST are sharing.</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[1.2px] text-slate-400">Bosscoder</span>
          <SocialLinks links={BOSSCODER_SOCIALS} brand="Bosscoder Academy" size="sm" variant="brand" />
        </div>
        <span aria-hidden="true" className="hidden h-6 w-px bg-slate-200 sm:block" />
        <div className="flex items-center gap-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[1.2px] text-slate-400">BST</span>
          <SocialLinks links={BST_SOCIALS} brand="Bosscoder School of Technology" size="sm" variant="brand" />
        </div>
      </div>
    </section>
  );
}
