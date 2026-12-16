import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth/cookie';

// /join and /api/join are a new joiner's onboarding link — no login; the token
// in the URL is checked by every page, action and route under them.
// /lottie: public animation files (JSON + images) for seasonal decorations.
// /api/cron: scheduled jobs; each route checks its own caller (Google-signed service-account token).
const PUBLIC_PATHS = ['/login', '/api/auth/session', '/api/auth/logout', '/join', '/api/join', '/_next', '/favicon.ico', '/lottie', '/api/cron'];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
    return NextResponse.next();
  }
  if (pathname.startsWith('/_next') || pathname.startsWith('/static')) {
    return NextResponse.next();
  }

  const session = req.cookies.get(SESSION_COOKIE)?.value;
  if (!session) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  // Cookie validity is checked deeper (verifySessionCookie) inside Node-runtime
  // routes via getCurrentUser(). Middleware only ensures a cookie is present —
  // it cannot run firebase-admin (Edge runtime) reliably.
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)).*)'],
};
