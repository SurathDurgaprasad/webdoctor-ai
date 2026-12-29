export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type Category = 'links' | 'images' | 'speed' | 'seo' | 'security' | 'accessibility';

export const CATEGORIES: Category[] = ['links', 'images', 'speed', 'seo', 'security', 'accessibility'];
export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export interface Affected {
  /** The URL that has the problem (a page, image, link target, ...). */
  url: string;
  /** Short technical detail, e.g. "HTTP 404" or the offending HTML. */
  detail?: string;
  /** Pages on which the URL was referenced (for links and resources). */
  foundOn?: string[];
}

export interface Finding {
  /** Unique id within the report. */
  id: string;
  /** Stable rule identifier, e.g. "seo-title-missing". */
  ruleId: string;
  category: Category;
  severity: Severity;
  title: string;
  /** Plain-English: why this matters to a small-business owner. */
  why: string;
  /** Plain-English: how to fix it. */
  fix: string;
  affected: Affected[];
  /** Optional link to more reading. */
  learnMore?: string;
}

export interface Scores {
  overall: number;
  links: number;
  images: number;
  speed: number;
  seo: number;
  security: number;
  accessibility: number;
}

export interface PageSummary {
  url: string;
  status: number;
  timeMs: number;
  /** Bytes of the HTML document as transferred. */
  htmlBytes: number;
  /** HTML + all sub-resources (images, scripts, styles) as transferred. */
  totalBytes: number;
  /** 1 (the document) + number of unique sub-resources. */
  requests: number;
  title?: string;
}

export interface AuditOptions {
  maxPages?: number;
  timeoutMs?: number;
  concurrency?: number;
  /** Accept self-signed TLS certificates (useful for local test servers). */
  insecureTls?: boolean;
  /** Check every <a href> target. Default true. */
  checkLinks?: boolean;
  /** Also check links/resources on other origins. Default true. */
  checkExternal?: boolean;
  userAgent?: string;
  /** Refuse private/loopback hosts on every request (SSRF guard; the web server turns this on). */
  blockPrivate?: boolean;
  /** Called with progress messages. */
  onProgress?: (msg: string) => void;
}

export interface Report {
  schemaVersion: '1.0';
  tool: { name: 'webdoctor'; version: string };
  target: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  options: {
    maxPages: number;
    timeoutMs: number;
    checkLinks: boolean;
    checkExternal: boolean;
    userAgent: string;
  };
  pages: PageSummary[];
  skippedByRobots: string[];
  scores: Scores;
  summary: Record<Severity, number> & { total: number };
  findings: Finding[];
  accessibilityEngine: 'axe-core+jsdom' | 'builtin';
}
