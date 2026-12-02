// Text of the shared pages. Each key holds one plain text. A variant replaces keys in its own copy.ts
// (src/<app>/variants/<id>/copy.ts). Keys start with the page name. Text built from data stays in the page.
// The review board's Save text edits these values (src/workspace/review/queue/text-source.ts).
import { Schema } from 'effect';

export const defaultCopy = {
  liveEyebrow: 'Big Tech Club Live',
  liveTitle: 'Bring a question. See the work.',
  liveIntro: 'Demos, practical interviews, and considered conversations about AI engineering. All sessions in this prototype are simulated.',
  liveTabsLabel: 'Program states',
  liveTabLive: 'Live',
  liveTabUpcoming: 'Upcoming',
  liveTabArchive: 'Archive',
  liveChatEyebrow: 'Local demo',
  liveChatTitle: 'Chat',
  liveChatYou: 'You (demo):',
  liveChatLabel: 'Your demo message',
  liveChatPlaceholder: 'Add a question or observation',
  liveChatPost: 'Post locally',
  liveScheduleTitle: 'Program',
  liveRunOfShow: 'Run of show',
  liveUpcomingBadge: 'Upcoming',
  livePitchSegment: 'Pitch a segment',
  liveApplyShort: 'Apply for a short contribution',
  livePlannedRunOfShow: 'Planned run of show',
  liveArchiveEyebrow: 'Past field notes',
  liveArchiveTitle: 'Session archive',
  livePlayRecording: 'Play recording',
};

export type CopyKey = keyof typeof defaultCopy;
export type Copy = { readonly [K in CopyKey]: string };
/** A variant's replacements for some keys. */
export type CopyOverrides = Partial<Copy>;

export const CopySchema = Schema.Struct(
  Object.fromEntries(Object.keys(defaultCopy).map(key => [key, Schema.String])) as { [K in CopyKey]: typeof Schema.String },
);

export const resolveCopy = (overrides: CopyOverrides = {}): Copy => ({ ...defaultCopy, ...overrides });

/** The program tabs. Labels come from the copy, so a variant can rename a tab and keep its declared state. */
export const programTabs = [
  { value: 'live', label: 'liveTabLive' },
  { value: 'upcoming', label: 'liveTabUpcoming' },
  { value: 'archive', label: 'liveTabArchive' },
] as const satisfies readonly { value: string; label: CopyKey }[];
