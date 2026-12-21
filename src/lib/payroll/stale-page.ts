'use client';

import { toast } from 'sonner';

/**
 * True when this tab's code is older than the server's — after a deploy (or a
 * dev-server restart) the server no longer recognises the tab's server actions.
 */
export function isStalePageError(e: unknown): boolean {
  const err = e as { name?: string; message?: string } | null;
  return err?.name === 'UnrecognizedActionError' || /Server Action .* was not found on the server/i.test(err?.message ?? '');
}

/** Tells the user and reloads, so the next try runs the current code. Returns true if it handled `e`. */
export function reloadIfStale(e: unknown): boolean {
  if (!isStalePageError(e)) return false;
  toast.message('This page was out of date — reloading', { description: 'Nothing was saved. Try again once it reloads.' });
  setTimeout(() => location.reload(), 1200);
  return true;
}
