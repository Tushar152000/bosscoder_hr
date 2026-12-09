import { BrandLoader } from '@/components/ui/brand-loader';

/** Default for pages without their own skeleton (Home, Communications, ESOPs…): the logo, centred. */
export default function AppLoading() {
  return (
    <div role="status" className="grid min-h-[calc(100vh-3.5rem)] place-items-center">
      <BrandLoader size="lg" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
