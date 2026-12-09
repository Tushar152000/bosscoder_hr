import { Plus_Jakarta_Sans } from 'next/font/google';

/**
 * Plus Jakarta Sans for big display headings (login headline). Next.js downloads
 * it at build time and serves it from our own domain — no request to Google at
 * runtime.
 */
export const displayFont = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  display: 'swap',
});
