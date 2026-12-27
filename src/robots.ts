/** Minimal robots.txt parser (groups, Allow/Disallow with * and $, Sitemap). */
export interface RobotsGroup {
  agents: string[];
  rules: { allow: boolean; path: string }[];
}

export interface RobotsRules {
  groups: RobotsGroup[];
  sitemaps: string[];
}

export function parseRobots(text: string): RobotsRules {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | undefined;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if ((key === 'allow' || key === 'disallow') && current) {
      // An empty Disallow means "allow everything"; skip it.
      if (value) current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  return { groups, sitemaps };
}

function selectGroup(rules: RobotsRules, userAgent: string): RobotsGroup | undefined {
  const ua = userAgent.toLowerCase();
  let best: RobotsGroup | undefined;
  let bestLen = -1;
  for (const g of rules.groups) {
    for (const a of g.agents) {
      if (a !== '*' && ua.includes(a) && a.length > bestLen) {
        best = g;
        bestLen = a.length;
      }
    }
  }
  return best ?? rules.groups.find((g) => g.agents.includes('*'));
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp('^' + body + (anchored ? '$' : ''));
}

/** Longest matching rule wins; Allow wins ties. */
export function isAllowed(rules: RobotsRules, pathWithQuery: string, userAgent: string): boolean {
  const group = selectGroup(rules, userAgent);
  if (!group) return true;
  let verdict = true;
  let matchLen = -1;
  for (const r of group.rules) {
    if (patternToRegex(r.path).test(pathWithQuery)) {
      const len = r.path.length;
      if (len > matchLen || (len === matchLen && r.allow)) {
        verdict = r.allow;
        matchLen = len;
      }
    }
  }
  return verdict;
}
