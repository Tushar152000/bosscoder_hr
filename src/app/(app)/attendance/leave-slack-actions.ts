'use server';

import { requireUser } from '@/lib/auth/guard';
import { hasAnyRole } from '@/lib/auth/roles';
import { isValidISODate } from '@/lib/leave-days';
import { awayCards, isDayOff, postAwayCards } from '@/lib/leave-today';
import type { AwayTodayCard } from '@/lib/slack';

/**
 * Founders / HR: preview and post the "On leave" Slack cards for a day — the same cards
 * the 9:30 AM job posts for today. Posting today's also counts as the morning post.
 */
type Result =
  | { ok: true; cards: AwayTodayCard[]; dayOff: boolean; posted?: number }
  | { ok: false; error: string };

async function guard(day: string): Promise<string | null> {
  const user = await requireUser();
  if (!hasAnyRole(user.roles, 'hr', 'founder')) return 'Only founders and HR can do this.';
  if (!isValidISODate(day)) return 'Pick a valid date.';
  return null;
}

export async function previewLeaveSlackCards(day: string): Promise<Result> {
  const err = await guard(day);
  if (err) return { ok: false, error: err };
  return { ok: true, cards: await awayCards(day), dayOff: isDayOff(day) };
}

export async function postLeaveSlackCards(day: string): Promise<Result> {
  const err = await guard(day);
  if (err) return { ok: false, error: err };
  const cards = await awayCards(day);
  if (!cards.length) return { ok: true, cards, dayOff: isDayOff(day), posted: 0 };
  const posted = await postAwayCards(cards);
  if (posted === 0) return { ok: false, error: 'Slack didn’t accept the post. Check the Slack settings on this server.' };
  return { ok: true, cards, dayOff: isDayOff(day), posted };
}
