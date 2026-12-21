import 'server-only';
import { headers } from 'next/headers';
import { isMobileUserAgent } from './device';

/** Whether this request comes from a phone or tablet. */
export async function requestIsMobile(): Promise<boolean> {
  const h = await headers();
  return isMobileUserAgent(h.get('user-agent'), h.get('sec-ch-ua-mobile'));
}
