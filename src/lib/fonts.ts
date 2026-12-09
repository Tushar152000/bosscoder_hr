import localFont from 'next/font/local';

/** Montserrat (bold/extra-bold) for big display headings. Files ship in public/fonts. */
export const displayFont = localFont({
  src: [
    { path: '../../public/fonts/montserrat-latin-700-normal.ttf', weight: '700', style: 'normal' },
    { path: '../../public/fonts/montserrat-latin-800-normal.ttf', weight: '800', style: 'normal' },
  ],
  display: 'swap',
});
