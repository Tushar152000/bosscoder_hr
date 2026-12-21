const isDev = process.env.NODE_ENV !== 'production';

/**
 * The payroll vault page decrypts salaries in the browser, so it gets a tight
 * Content-Security-Policy: no third-party scripts, and the page may only talk
 * to this app (plus Firebase Auth for sign-out). A stray analytics tag or an
 * injected script can't ship decrypted data elsewhere. `unsafe-inline` is
 * still needed for Next.js's inline bootstrap scripts.
 */
const PAYROLL_CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://firebasestorage.googleapis.com https://storage.googleapis.com",
  "font-src 'self' data:",
  `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com${isDev ? ' ws: wss:' : ''}`,
  "frame-src 'self' https://*.firebaseapp.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Ship a self-contained server bundle for Docker / Cloud Run.
  output: 'standalone',
  experimental: {
    serverActions: {
      bodySizeLimit: '6mb',
    },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
      // Pages that decrypt salaries in the browser: payroll (HR) and payslips (each employee).
      ...['/payroll', '/payslips'].map((source) => ({
        source,
        headers: [
          { key: 'Content-Security-Policy', value: PAYROLL_CSP },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      })),
    ];
  },
};

module.exports = nextConfig;
