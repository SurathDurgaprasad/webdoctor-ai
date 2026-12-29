import { describe, it, expect } from 'vitest';
import { parseRobots, isAllowed } from '../src/robots.js';

describe('robots.txt', () => {
  const rules = parseRobots(`
User-agent: googlebot
Disallow: /

User-agent: *
Disallow: /private/
Allow: /private/open.html
Sitemap: https://example.com/sitemap.xml
`);

  it('blocks paths disallowed for all agents', () => {
    expect(isAllowed(rules, '/private/secret.html', 'webdoctor')).toBe(false);
  });

  it('allows paths not mentioned', () => {
    expect(isAllowed(rules, '/about.html', 'webdoctor')).toBe(true);
  });

  it('lets a longer Allow rule win over a shorter Disallow', () => {
    expect(isAllowed(rules, '/private/open.html', 'webdoctor')).toBe(true);
  });

  it('uses the group matching the user agent', () => {
    expect(isAllowed(rules, '/about.html', 'Googlebot/2.1')).toBe(false);
  });

  it('collects sitemap URLs', () => {
    expect(rules.sitemaps).toEqual(['https://example.com/sitemap.xml']);
  });

  it('treats an empty robots.txt as allow-all', () => {
    expect(isAllowed(parseRobots(''), '/anything', 'webdoctor')).toBe(true);
  });
});
