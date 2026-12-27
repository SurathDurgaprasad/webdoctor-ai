export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type Category =
  | 'links'
  | 'images'
  | 'mobile'
  | 'performance'
  | 'accessibility'
  | 'content'
  | 'seo'
  | 'stability'
  | 'layout';

/** One defect found on one page. `rule` keys into the impact catalogue. */
export interface Finding {
  rule: string;
  category: Category;
  severity: Severity;
  pageUrl: string;
  /** Short technical statement of what is wrong. */
  detail: string;
  /** CSS selector, URL or text that pinpoints the defect. */
  target?: string;
  /** HTML or text excerpt shown as evidence in the report. */
  evidence?: string;
  /** Path (relative to the report) of a screenshot showing the defect. */
  screenshot?: string;
  /** Steps a developer can follow to see the defect. */
  reproduce?: string[];
}

export interface PageResult {
  url: string;
  status: number;
  title: string;
  bytes: number;
  loadMs: number;
  screenshots: { label: string; path: string }[];
}

export interface AuditOptions {
  url: string;
  maxPages: number;
  engine: 'static' | 'browser';
  outDir: string;
  /** Allow localhost / private addresses (only for your own fixture sites). */
  allowPrivate: boolean;
  /** If set, only these hostnames may be audited. */
  allowedHosts?: string[];
  userAgent: string;
  timeoutMs: number;
}

export interface AuditResult {
  target: string;
  startedAt: string;
  finishedAt: string;
  engine: AuditOptions['engine'];
  pages: PageResult[];
  findings: Finding[];
  score: number;
  /** Notes about checks that could not run (e.g. browser-only checks in static mode). */
  notes: string[];
  /** Optional LLM-written diagnosis (see report/aiSummary.ts). */
  aiSummary?: string;
}

/** Parsed page handed to every static check. */
export interface FetchedPage {
  url: string;
  status: number;
  html: string;
  bytes: number;
  loadMs: number;
  headers: Record<string, string>;
}
