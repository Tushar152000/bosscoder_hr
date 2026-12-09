import { SocialLinks } from '@/components/layout/social-links';
import { BOSSCODER_SOCIALS, BST_SOCIALS } from '@/lib/social';

/** Slim footer on every dashboard page: follow links for Bosscoder and BST. */
export function AppFooter() {
  return (
    <footer className="border-t border-slate-200/80 bg-white/60">
      <div className="flex flex-col gap-4 px-6 py-5 md:flex-row md:items-center md:justify-between md:px-10">
        <p className="text-[12px] text-slate-500">
          © {new Date().getFullYear()} Bosscoder Workspace · for Bosscoder &amp; BST employees
        </p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[1px] text-slate-400">Bosscoder</span>
            <SocialLinks links={BOSSCODER_SOCIALS} brand="Bosscoder Academy" size="sm" />
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[1px] text-slate-400">BST</span>
            <SocialLinks links={BST_SOCIALS} brand="Bosscoder School of Technology" size="sm" />
          </div>
        </div>
      </div>
    </footer>
  );
}
