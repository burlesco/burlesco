// Evidence is what a visit recorded. Findings are what the analysis concludes
// from it. The two are kept apart so saved evidence can be analysed again
// without visiting the Publication.

export const GENRES = ['news', 'opinion'] as const;
export type Genre = typeof GENRES[number];

/** How a visit was made. `fresh` and `sequence` are how a reader arrives; the rest are Releases. */
export type Condition =
  | 'fresh' // empty browser context, first page opened in it
  | 'sequence' // the k-th article opened in one shared context
  | 'referer-google'
  | 'ua-googlebot'
  | 'block-vendor' // known Paywall scripts blocked
  | 'block-third-party'; // every third-party script blocked

export const RELEASES = ['referer-google', 'block-vendor', 'ua-googlebot', 'block-third-party'] as const;
/** A Release is tried in a visit of its own, or shown to work by the visits already made. */
export type ReleaseName = typeof RELEASES[number] | 'read-html' | 'clear-storage';

/** Whether a reader can see a block of text, and if not, what stops them. */
export type BlockState = 'visible' | HiddenState;
/** What keeps text on the page from the reader, the most telling first. */
export const HIDDEN_STATES = ['covered', 'locked', 'clipped', 'blurred', 'faded', 'hidden'] as const;
export type HiddenState = typeof HIDDEN_STATES[number];

export type Block = { text: string; state: BlockState; y: number };

/** Visible text asking the reader to pay, subscribe, register or log in. */
export type Prompt = { text: string; selector: string; y: number; overlay: boolean; area: number };

export type Overlay = { text: string; selector: string; share: number };

export type Capture = {
  url: string; title: string; links: number; bodyChars: number; viewport: number;
  blocks: Block[]; prompts: Prompt[]; overlays: Overlay[];
};

export type Sample = { t: number; phase: 'load' | 'scroll'; words: number; overlay: boolean; lock: boolean };

export type Visit = {
  id: string; url: string; genre: Genre; condition: Condition;
  /** 1-based place in the shared context; 1 for a fresh visit. */
  position: number;
  /** Order of this visit among all those to its Publication, to spot an Allowance counted per IP. */
  order: number;
  at: string; ms: number;
  error: string | null; status: number | null; finalUrl: string;
  capture: Capture | null;
  /** Did a real wheel event fail to scroll a page taller than the window? */
  scrollLocked: boolean;
  samples: Sample[];
  /** Buttons pressed: consent accepted, dialogs closed, "read more" expanded. */
  actions: string[];
  /** Third-party hosts, plus the URLs of requests that look Paywall-related. */
  hosts: string[]; paywallRequests: string[]; blocked: string[];
  storageKeys: string[];
  documentHtml: string; renderedHtml: string;
  data: { url: string; text: string }[];
  screenshot: string | null;
};

export type Verdict = 'open' | 'soft' | 'hard' | 'inconclusive';
export type Concealment = 'overlay' | 'removal' | 'unrendered';
export type Moment = 'server' | 'load' | 'delay' | 'scroll';
export type Asks = 'subscription' | 'registration' | 'either';
