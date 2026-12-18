import 'server-only';
import { appBaseUrl } from '@/lib/app-url';

/**
 * Slack integration.
 *
 *   SLACK_FEEDBACK_CHANNEL_ID   Channel portal feedback is posted to (bot token). Unset ⇒ the
 *                               HR channel from SLACK_LEAVE_CHANNEL_ID.
 *   SLACK_FEEDBACK_WEBHOOK_URL  Legacy: Incoming Webhook for feedback, used only when no bot channel is set.
 *   SLACK_BOT_TOKEN             Bot token. Feedback uses it (optionally) to @-mention the sender;
 *                               celebration posts need it. Scopes: chat:write, files:write,
 *                               users:read, users:read.email (+ channels:read, groups:read to show channel names).
 *   SLACK_CELEBRATIONS_CHANNEL_ID       Channel ID for birthday / anniversary posts (e.g. #general).
 *   SLACK_CELEBRATIONS_TEST_CHANNEL_ID  Channel ID to try a post first (e.g. #hr-dashboard).
 *   SLACK_HR_QUERY_CHANNEL_ID   Channel new "Ask HR" queries are posted to. Unset ⇒ SLACK_LEAVE_CHANNEL_ID.
 *   SLACK_ONBOARDING_CHANNEL_ID Channel for "onboarding form submitted / verified". Unset ⇒ SLACK_LEAVE_CHANNEL_ID.
 *   SLACK_LEAVE_CHANNEL_ID      Channel ID that leave requests / approvals / rejections are posted to
 *                               (#hr-dashboard). Unset ⇒ leave updates are not posted.
 *
 * Both unset ⇒ every call is a silent no-op. Failures are logged, never thrown, so Slack
 * being down can't break the feature that triggered the notification.
 */

const TIMEOUT_MS = 5000;
const UPLOAD_TIMEOUT_MS = 20000;

/** Escape the three characters Slack mrkdwn treats as control characters. */
function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Slack user ID for a work email, or null (no token, not found, or Slack error). */
export async function slackUserIdForEmail(email: string): Promise<string | null> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token) return null;
  try {
    const res = await fetchWithTimeout(
      `https://slack.com/api/users.lookupByEmail?email=${encodeURIComponent(email)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const body = (await res.json()) as { ok: boolean; user?: { id: string } };
    return body.ok && body.user ? body.user.id : null;
  } catch {
    return null;
  }
}

const FEEDBACK_KINDS: { prefix: string; label: string }[] = [
  { prefix: 'Bug:', label: ':lady_beetle: Bug' },
  { prefix: 'Idea:', label: ':bulb: Idea' },
  { prefix: 'Confusing:', label: ':thinking_face: Something confusing' },
];

/**
 * Post portal feedback to the HR channel as a card, in the same style as the leave
 * updates: blue bar, sender in bold (not tagged — HR-only channel), the page it came
 * from, its type when the sender used a quick-start chip, and the message quoted.
 *
 * Channel: SLACK_FEEDBACK_CHANNEL_ID, else the HR channel used for leave updates
 * (SLACK_LEAVE_CHANNEL_ID). Falls back to the legacy SLACK_FEEDBACK_WEBHOOK_URL if no
 * bot channel is set. Never throws — the feedback is already saved.
 */
export async function postFeedbackToSlack(entry: {
  name: string;
  email: string;
  message: string;
  page: string;
}): Promise<void> {
  const channel = (process.env.SLACK_FEEDBACK_CHANNEL_ID || process.env.SLACK_LEAVE_CHANNEL_ID)?.trim();
  const webhook = process.env.SLACK_FEEDBACK_WEBHOOK_URL?.trim();
  if (!(channel && botToken()) && !webhook) return;

  try {
    const kind = FEEDBACK_KINDS.find((k) => entry.message.trimStart().startsWith(k.prefix));
    const body = kind ? entry.message.trimStart().slice(kind.prefix.length).trim() : entry.message.trim();
    const fields = [
      { type: 'mrkdwn', text: `*From*\n*${esc(entry.name)}*` },
      { type: 'mrkdwn', text: `*Email*\n${esc(entry.email)}` },
      { type: 'mrkdwn', text: `*Sent from*\n\`${esc(entry.page || '/')}\`` },
      ...(kind ? [{ type: 'mrkdwn', text: `*Type*\n${kind.label}` }] : []),
    ];
    const blocks = [
      { type: 'section', text: { type: 'mrkdwn', text: ':speech_balloon:  *New portal feedback*' } },
      { type: 'section', fields },
      // Quote the message; Slack caps a text block at 3000 chars.
      { type: 'section', text: { type: 'mrkdwn', text: `*Message*\n${(esc(body || entry.message) || '—').slice(0, 2800).replace(/^/gm, '>')}` } },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: `Bosscoder HR portal  ·  <${appBaseUrl()}/feedback|Open feedback inbox →>` }],
      },
    ];
    const fallback = `New HR portal feedback from ${entry.name}`;

    if (channel && botToken()) {
      const res = await slackApi('chat.postMessage', {
        channel,
        text: fallback,
        attachments: JSON.stringify([{ color: '#0C447C', blocks }]),
        unfurl_links: 'false',
      });
      if (!res.ok) console.error('[slack] feedback post failed:', explain(res.error));
      return;
    }

    const res = await fetchWithTimeout(webhook!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: fallback, attachments: [{ color: '#0C447C', blocks }] }),
    });
    if (!res.ok) console.error('[slack] feedback post failed', res.status, await res.text().catch(() => ''));
  } catch (err) {
    console.error('[slack] feedback post error', err);
  }
}

/**
 * Post a new "Ask HR" query to the HR channel, in the same card style. An
 * anonymous query never carries the sender's name or email. Channel:
 * SLACK_HR_QUERY_CHANNEL_ID, else the HR channel used for leave updates.
 * Never throws — the query is already saved.
 */
export async function postHrQueryToSlack(entry: {
  category: string;
  message: string;
  anonymous: boolean;
  name: string | null;
  email: string | null;
  department: string | null;
}): Promise<void> {
  const channel = (process.env.SLACK_HR_QUERY_CHANNEL_ID || process.env.SLACK_LEAVE_CHANNEL_ID)?.trim();
  if (!channel || !botToken()) return;

  try {
    const fields = [
      { type: 'mrkdwn', text: `*From*\n${entry.anonymous ? '_Anonymous_' : `*${esc(entry.name ?? 'Someone')}*`}` },
      { type: 'mrkdwn', text: `*Topic*\n${esc(entry.category)}` },
      ...(!entry.anonymous && entry.email ? [{ type: 'mrkdwn', text: `*Email*\n${esc(entry.email)}` }] : []),
      ...(!entry.anonymous && entry.department ? [{ type: 'mrkdwn', text: `*Department*\n${esc(entry.department)}` }] : []),
    ];
    const blocks = [
      { type: 'section', text: { type: 'mrkdwn', text: ':raising_hand:  *New query for HR*' } },
      { type: 'section', fields },
      // Quote the message; Slack caps a text block at 3000 chars.
      { type: 'section', text: { type: 'mrkdwn', text: `*Message*\n${(esc(entry.message.trim()) || '—').slice(0, 2800).replace(/^/gm, '>')}` } },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: `Bosscoder HR portal  ·  <${appBaseUrl()}/hr-feedback/inbox|Reply in the HR inbox →>` }],
      },
    ];
    const res = await slackApi('chat.postMessage', {
      channel,
      text: entry.anonymous ? `New anonymous query for HR · ${entry.category}` : `New query for HR from ${entry.name ?? 'someone'} · ${entry.category}`,
      attachments: JSON.stringify([{ color: '#7C3AED', blocks }]),
      unfurl_links: 'false',
    });
    if (!res.ok) console.error('[slack] HR query post failed:', explain(res.error));
  } catch (err) {
    console.error('[slack] HR query post error', err);
  }
}

/**
 * A new joiner's onboarding form moved on: they submitted it (HR should review), or HR
 * verified it (they can sign in now). Posted to SLACK_ONBOARDING_CHANNEL_ID, else the
 * HR channel used for leave updates. Never includes any of the joiner's personal details.
 */
export async function postOnboardingToSlack(entry: {
  event: 'submitted' | 'verified';
  employeeId: string;
  name: string;
  designation: string | null;
  department: string | null;
  joiningDate: Date | null;
  verifiedBy?: string | null;
}): Promise<void> {
  const channel = (process.env.SLACK_ONBOARDING_CHANNEL_ID || process.env.SLACK_LEAVE_CHANNEL_ID)?.trim();
  if (!channel || !botToken()) return;

  try {
    const submitted = entry.event === 'submitted';
    const role = [entry.designation, entry.department].filter(Boolean).join(' · ');
    const joining = entry.joiningDate && entry.joiningDate.getTime() > 0
      ? entry.joiningDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
      : null;
    const href = `${appBaseUrl()}/directory/${entry.employeeId}`;
    const headline = submitted
      ? `:clipboard:  *${esc(entry.name)}* submitted their onboarding form`
      : `:white_check_mark:  *${esc(entry.name)}* is verified — they can sign in to the HR portal now`;
    const fields = [
      ...(role ? [{ type: 'mrkdwn', text: `*Role*\n${esc(role)}` }] : []),
      ...(joining ? [{ type: 'mrkdwn', text: `*Joining*\n${joining}` }] : []),
      ...(!submitted && entry.verifiedBy ? [{ type: 'mrkdwn', text: `*Verified by*\n${esc(entry.verifiedBy)}` }] : []),
    ];
    const blocks = [
      { type: 'section', text: { type: 'mrkdwn', text: headline } },
      ...(fields.length ? [{ type: 'section', fields }] : []),
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: submitted
              ? `Bosscoder HR portal  ·  <${href}|Review their details and verify →>`
              : `Bosscoder HR portal  ·  <${href}|Open their profile →>`,
          },
        ],
      },
    ];
    const res = await slackApi('chat.postMessage', {
      channel,
      text: submitted ? `${entry.name} submitted their onboarding form` : `${entry.name} is verified and can sign in now`,
      attachments: JSON.stringify([{ color: submitted ? '#0C447C' : '#10B981', blocks }]),
      unfurl_links: 'false',
    });
    if (!res.ok) console.error('[slack] onboarding post failed:', explain(res.error));
  } catch (err) {
    console.error('[slack] onboarding post error', err);
  }
}

// ── Celebration posts (birthdays / work anniversaries) ─────────────────────────

export type CelebrationTarget = 'test' | 'live';

export interface CelebrationChannel {
  target: CelebrationTarget;
  id: string;
  /** "#general" when the token can read it, otherwise null. */
  name: string | null;
}

function botToken(): string | null {
  return process.env.SLACK_BOT_TOKEN?.trim() || null;
}

function channelIdFor(target: CelebrationTarget): string | null {
  const raw = target === 'live' ? process.env.SLACK_CELEBRATIONS_CHANNEL_ID : process.env.SLACK_CELEBRATIONS_TEST_CHANNEL_ID;
  return raw?.trim() || null;
}

/** Calls a Slack Web API method with form-encoded args; returns the parsed body. */
async function slackApi<T extends object>(
  method: string,
  args: Record<string, string>,
  ms = TIMEOUT_MS,
): Promise<{ ok: boolean; error?: string } & Partial<T>> {
  const token = botToken();
  if (!token) return { ok: false, error: 'not_configured' } as { ok: boolean; error?: string } & Partial<T>;
  const res = await fetchWithTimeout(
    `https://slack.com/api/${method}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(args).toString(),
    },
    ms,
  );
  return (await res.json()) as { ok: boolean; error?: string } & Partial<T>;
}

/** Channels configured for celebration posts, test first. Empty ⇒ not set up. */
export async function celebrationChannels(): Promise<CelebrationChannel[]> {
  if (!botToken()) return [];
  const targets: CelebrationTarget[] = ['test', 'live'];
  const found = targets.flatMap((target) => {
    const id = channelIdFor(target);
    return id ? [{ target, id }] : [];
  });
  return Promise.all(
    found.map(async (c) => {
      try {
        const info = await slackApi<{ channel: { name: string } }>('conversations.info', { channel: c.id }, 3000);
        return { ...c, name: info.ok && info.channel ? `#${info.channel.name}` : null };
      } catch {
        return { ...c, name: null };
      }
    }),
  );
}

const SLACK_ERRORS: Record<string, string> = {
  not_configured: 'Slack is not set up yet (SLACK_BOT_TOKEN is missing).',
  not_in_channel: 'The HR bot is not in that channel yet. In Slack, open the channel and run /invite @<bot name>.',
  channel_not_found: "Slack can't find that channel. Check the channel ID, and invite the bot if it's private.",
  missing_scope: 'The Slack bot is missing a permission (needs chat:write and files:write).',
  invalid_auth: 'The Slack bot token is invalid.',
  not_authed: 'The Slack bot token is invalid.',
  token_revoked: 'The Slack bot token was revoked.',
  ratelimited: 'Slack is rate-limiting us. Try again in a minute.',
};

function explain(error: string | undefined): string {
  return (error && SLACK_ERRORS[error]) || `Slack error: ${error ?? 'unknown'}`;
}

/**
 * Post one message (Slack mrkdwn, mentions already resolved) to a celebration channel,
 * with the images attached to that same message — like a post typed by hand.
 */
export async function postCelebrationToSlack(input: {
  target: CelebrationTarget;
  text: string;
  files: { filename: string; title: string; data: Buffer }[];
}): Promise<{ ok: true; channelId: string } | { ok: false; error: string }> {
  const channel = channelIdFor(input.target);
  if (!botToken()) return { ok: false, error: explain('not_configured') };
  if (!channel) {
    return {
      ok: false,
      error: `No ${input.target === 'live' ? 'company' : 'test'} channel is set (SLACK_CELEBRATIONS_${input.target === 'live' ? '' : 'TEST_'}CHANNEL_ID).`,
    };
  }

  try {
    if (input.files.length === 0) {
      const res = await slackApi('chat.postMessage', { channel, text: input.text, unfurl_links: 'false' });
      return res.ok ? { ok: true, channelId: channel } : { ok: false, error: explain(res.error) };
    }

    // 1) reserve an upload URL per file, 2) send the bytes, 3) share them all in one message.
    const uploaded: { id: string; title: string }[] = [];
    for (const f of input.files) {
      const slot = await slackApi<{ upload_url: string; file_id: string }>('files.getUploadURLExternal', {
        filename: f.filename,
        length: String(f.data.length),
      });
      if (!slot.ok || !slot.upload_url || !slot.file_id) return { ok: false, error: explain(slot.error) };
      const put = await fetchWithTimeout(
        slot.upload_url,
        { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(f.data) },
        UPLOAD_TIMEOUT_MS,
      );
      if (!put.ok) return { ok: false, error: `Slack upload failed (${put.status}).` };
      uploaded.push({ id: slot.file_id, title: f.title });
    }

    const done = await slackApi(
      'files.completeUploadExternal',
      { files: JSON.stringify(uploaded), channel_id: channel, initial_comment: input.text },
      UPLOAD_TIMEOUT_MS,
    );
    return done.ok ? { ok: true, channelId: channel } : { ok: false, error: explain(done.error) };
  } catch (err) {
    console.error('[slack] celebration post error', err);
    return { ok: false, error: "Couldn't reach Slack. Try again." };
  }
}

// ── Leave updates (#hr-dashboard) ──────────────────────────────────────────────

interface LeaveSlackBase {
  employeeName: string;
  employeeEmail: string | null;
  department?: string | null;
  leaveTypeLabel: string;
  /** e.g. "27 Nov – 28 Nov" */
  datesLabel: string;
  /** e.g. "2 days" / "Half day" */
  durationLabel: string;
}

export type LeaveSlackEvent =
  | (LeaveSlackBase & {
      kind: 'requested';
      reason: string;
      managerName: string | null;
      managerEmail: string | null;
    })
  | (LeaveSlackBase & {
      kind: 'approved' | 'rejected';
      decidedBy: string;
      /** e.g. "6 casual · 9 privilege" (approvals only). */
      balanceLabel?: string | null;
      rejectionReason?: string | null;
    });

/** Names are shown in bold, not @-tagged: this is an HR-only channel the employee and
 *  manager usually aren't in, so a tag would only add noise. */
const bold = (name: string) => `*${esc(name)}*`;

function quote(text: string): string {
  return esc(text).slice(0, 1500).replace(/^/gm, '>');
}

const LEAVE_STYLE = {
  requested: { color: '#E0982F', icon: ':spiral_calendar_pad:', title: 'New leave request' },
  approved: { color: '#1D9E75', icon: ':white_check_mark:', title: 'Leave approved' },
  rejected: { color: '#D64545', icon: ':x:', title: 'Leave rejected' },
} as const;

const field = (label: string, value: string) => ({ type: 'mrkdwn', text: `*${label}*\n${value}` });

/**
 * Post a leave request / approval / rejection to the HR channel as a card: a coloured
 * bar (amber / green / red), two-column details (names in bold, nobody tagged), the
 * reason quoted, and a link to the portal. Best-effort like the other Slack calls: never throws, so Slack can't break
 * applying or approving leave.
 */
export async function postLeaveUpdateToSlack(ev: LeaveSlackEvent): Promise<void> {
  const channel = process.env.SLACK_LEAVE_CHANNEL_ID?.trim();
  if (!channel || !botToken()) return;

  try {
    const style = LEAVE_STYLE[ev.kind];
    const who = bold(ev.employeeName);

    const fields = [
      field('Employee', who),
      field('Department', esc(ev.department?.trim() || '—')),
      field('Leave type', esc(ev.leaveTypeLabel)),
      field('Duration', esc(ev.durationLabel)),
      field('Dates', esc(ev.datesLabel)),
    ];
    let note: { label: string; text: string } | null = null;
    let fallback: string;

    if (ev.kind === 'requested') {
      fields.push(
        field(
          'Approver',
          ev.managerName ? bold(ev.managerName) : 'HR (no manager on record)',
        ),
      );
      if (ev.reason.trim()) note = { label: 'Reason', text: ev.reason.trim() };
      fallback = `New leave request: ${ev.employeeName} · ${ev.leaveTypeLabel} · ${ev.datesLabel}`;
    } else if (ev.kind === 'approved') {
      fields.push(field('Approved by', esc(ev.decidedBy)));
      if (ev.balanceLabel) fields.push(field('Balance left', esc(ev.balanceLabel)));
      fallback = `Leave approved: ${ev.employeeName} · ${ev.leaveTypeLabel} · ${ev.datesLabel}`;
    } else {
      fields.push(field('Rejected by', esc(ev.decidedBy)));
      if (ev.rejectionReason?.trim()) note = { label: 'Reason for rejection', text: ev.rejectionReason.trim() };
      fallback = `Leave rejected: ${ev.employeeName} · ${ev.leaveTypeLabel} · ${ev.datesLabel}`;
    }

    const blocks: object[] = [
      { type: 'section', text: { type: 'mrkdwn', text: `${style.icon}  *${style.title}*` } },
      { type: 'section', fields },
    ];
    if (note) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*${note.label}*\n${quote(note.text)}` } });
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `Bosscoder HR portal  ·  <${appBaseUrl()}/attendance|${ev.kind === 'requested' ? 'Review request' : 'Open leave'} →>`,
        },
      ],
    });

    const res = await slackApi('chat.postMessage', {
      channel,
      text: fallback,
      attachments: JSON.stringify([{ color: style.color, blocks }]),
      unfurl_links: 'false',
    });
    if (!res.ok) console.error('[slack] leave post failed:', explain(res.error));
  } catch (err) {
    console.error('[slack] leave post error', err);
  }
}

/** One person off on a day, for the morning "On leave today" cards (src/lib/leave-today.ts). */
export interface AwayTodayCard {
  dayLabel: string; // "Wednesday, 16 Dec"
  /** The card is for today (title "On leave today") rather than another day ("On leave"). */
  isToday: boolean;
  employeeName: string;
  department: string | null;
  leaveTypeLabel: string;
  datesLabel: string;
  durationLabel: string;
  wfh: boolean;
  status: 'approved' | 'pending';
  /** Approved: who approved it. Pending: who it's waiting on. */
  approverName: string | null;
}

/**
 * Morning card for one person off today, in the HR channel (SLACK_LEAVE_CHANNEL_ID),
 * laid out like the leave approval cards: green bar when the leave is approved, amber
 * while it's still awaiting approval. Names in bold, nobody tagged. Returns whether it
 * was posted; never throws.
 */
export async function postAwayTodayToSlack(card: AwayTodayCard): Promise<boolean> {
  const channel = process.env.SLACK_LEAVE_CHANNEL_ID?.trim();
  if (!channel || !botToken()) return false;
  try {
    const approved = card.status === 'approved';
    const title = (card.wfh ? 'Working from home' : 'On leave') + (card.isToday ? ' today' : '');
    const icon = card.wfh ? ':house_with_garden:' : ':palm_tree:';
    const fields = [
      field('Employee', bold(card.employeeName)),
      field('Department', esc(card.department?.trim() || '—')),
      field('Leave type', esc(card.leaveTypeLabel)),
      field('Duration', esc(card.durationLabel)),
      field('Dates', esc(card.datesLabel)),
      field(
        'Status',
        approved
          ? `:white_check_mark: Approved${card.approverName ? ` by ${esc(card.approverName)}` : ''}`
          : `:hourglass_flowing_sand: Not approved yet${card.approverName ? ` · waiting on ${bold(card.approverName)}` : ''}`,
      ),
    ];
    const blocks: object[] = [
      { type: 'section', text: { type: 'mrkdwn', text: `${icon}  *${title}*  ·  ${esc(card.dayLabel)}` } },
      { type: 'section', fields },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `Bosscoder HR portal  ·  <${appBaseUrl()}/attendance|${approved ? 'Open leave' : 'Review request'} →>`,
          },
        ],
      },
    ];
    const res = await slackApi('chat.postMessage', {
      channel,
      text: `${title}: ${card.employeeName} · ${card.leaveTypeLabel} · ${approved ? 'approved' : 'not approved yet'}`,
      attachments: JSON.stringify([{ color: approved ? LEAVE_STYLE.approved.color : LEAVE_STYLE.requested.color, blocks }]),
      unfurl_links: 'false',
    });
    if (!res.ok) console.error('[slack] away-today post failed:', explain(res.error));
    return !!res.ok;
  } catch (err) {
    console.error('[slack] away-today post error', err);
    return false;
  }
}
