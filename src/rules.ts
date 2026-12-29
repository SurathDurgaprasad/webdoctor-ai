/**
 * Rule catalogue: every check webdoctor can report, with a severity and a
 * plain-English explanation written for a non-technical small-business owner.
 */
import type { Category, Severity } from './types.js';

export interface Rule {
  id: string;
  category: Category;
  severity: Severity;
  title: string;
  why: string;
  fix: string;
  learnMore?: string;
}

const r = (rule: Rule): [string, Rule] => [rule.id, rule];

export const RULES: Record<string, Rule> = Object.fromEntries([
  // ---------------------------------------------------------------- links
  r({
    id: 'site-start-page-failed',
    category: 'links',
    severity: 'critical',
    title: 'The starting page could not be loaded',
    why: 'The address you asked us to audit did not return a working web page, so visitors going there see an error (and nothing else on the site could be checked).',
    fix: 'Check the address is typed correctly and that your site is online. If it is, ask your host or developer why this page returns an error.',
  }),
  r({
    id: 'link-broken',
    category: 'links',
    severity: 'high',
    title: 'Broken links (page not found or server error)',
    why: 'Visitors who click these links land on an error page instead of the information they wanted. It looks neglected, makes people leave, and search engines treat lots of dead links as a sign of a poorly maintained site.',
    fix: 'Open each listed link. If the page moved, point the link at its new address (or set up a redirect from the old address). If the page is gone for good, remove or replace the link. Server errors (5xx) usually need your web developer or hosting company.',
  }),
  r({
    id: 'link-timeout',
    category: 'links',
    severity: 'high',
    title: 'Links that never finish loading',
    why: 'These links did not answer in time. To a visitor this looks exactly like a broken page: they wait, give up, and often leave your site altogether.',
    fix: 'Check whether the linked page is very slow or the server behind it is overloaded. Ask your host or developer to look at it, or link to a faster alternative.',
  }),
  r({
    id: 'link-unreachable',
    category: 'links',
    severity: 'medium',
    title: 'Links to servers that cannot be reached',
    why: 'The address in these links could not be contacted at all (the website may be closed, the address misspelled, or the domain expired). Visitors get a browser error.',
    fix: 'Double-check the spelling of each address. If the other website no longer exists, remove the link or replace it with a working one.',
  }),

  // ---------------------------------------------------------------- images
  r({
    id: 'image-missing-alt',
    category: 'images',
    severity: 'medium',
    title: 'Images without a text description (alt text)',
    why: 'Blind visitors using screen readers hear nothing useful for these images, and Google cannot tell what they show, so they will not appear in image search.',
    fix: 'In your website editor, open each image and fill in the "alt text" or "description" field with a short sentence of what the picture shows, e.g. "Our blue delivery van outside the shop". Purely decorative images can have an empty description.',
  }),
  r({
    id: 'image-oversized',
    category: 'images',
    severity: 'medium',
    title: 'Very large image files',
    why: 'Big image files make your pages slow, especially on mobile data. Slow pages lose visitors and rank lower in Google.',
    fix: 'Resize photos to the size they are actually shown on screen (rarely wider than 1600 pixels) and save them as compressed JPEG or WebP. Free tools such as Squoosh can shrink most photos by 70-90% with no visible difference.',
  }),
  r({
    id: 'image-missing-dimensions',
    category: 'images',
    severity: 'low',
    title: 'Images without width and height',
    why: 'When the browser does not know an image\'s size in advance, the page jumps around while it loads. Visitors may tap the wrong button, and Google counts this "layout shift" against you.',
    fix: 'Ask your developer to add width and height attributes to these images (most website builders do this automatically when you re-insert the image).',
  }),
  r({
    id: 'image-broken',
    category: 'images',
    severity: 'high',
    title: 'Broken images',
    why: 'These images fail to load, so visitors see an empty box or a broken-image icon. It makes the business look careless.',
    fix: 'Re-upload the missing image or correct its address. If the image is no longer needed, remove it from the page.',
  }),

  // ---------------------------------------------------------------- speed
  r({
    id: 'speed-slow-response',
    category: 'speed',
    severity: 'medium',
    title: 'Slow server response',
    why: 'Your server took a long time to start sending these pages. Every second of waiting costs visitors; about half of mobile users leave if a page takes more than three seconds.',
    fix: 'Ask your hosting company about faster hosting or turning on page caching. On WordPress-style sites a caching plugin often fixes this.',
  }),
  r({
    id: 'speed-heavy-page',
    category: 'speed',
    severity: 'medium',
    title: 'Pages that are too heavy',
    why: 'These pages download a lot of data (over 1 MB). That is slow on phones and expensive for visitors with limited data plans.',
    fix: 'Compress images, remove videos or sliders that autoplay, and drop scripts you no longer use.',
  }),
  r({
    id: 'speed-many-requests',
    category: 'speed',
    severity: 'low',
    title: 'Pages that load too many files',
    why: 'Each image, script and stylesheet is a separate download. Dozens of them add up and slow the page down, especially on mobile networks.',
    fix: 'Combine small images into fewer ones, lazy-load galleries so pictures load only when scrolled to, and remove unused plugins or widgets.',
  }),
  r({
    id: 'speed-render-blocking-script',
    category: 'speed',
    severity: 'low',
    title: 'Scripts that block the page from appearing',
    why: 'These scripts are loaded at the top of the page in a way that makes the browser stop and wait before showing anything. Visitors stare at a blank screen for longer.',
    fix: 'Ask your developer to add "defer" or "async" to these script tags, or move them to the bottom of the page.',
  }),
  r({
    id: 'speed-no-compression',
    category: 'speed',
    severity: 'medium',
    title: 'Text files sent without compression',
    why: 'Your server sends pages, scripts and styles uncompressed. Turning on compression typically makes them 60-80% smaller and noticeably faster, for free.',
    fix: 'Ask your hosting company to enable gzip or Brotli compression. On most hosts it is a single setting or a one-line configuration change.',
  }),
  r({
    id: 'speed-no-caching',
    category: 'speed',
    severity: 'low',
    title: 'Files the browser is not told to remember',
    why: 'Without caching instructions, returning visitors download the same logo, styles and scripts again on every page. Pages feel slower than they need to.',
    fix: 'Ask your host or developer to add "Cache-Control" headers (for example, cache images, CSS and JavaScript for 30 days or more).',
  }),

  // ---------------------------------------------------------------- seo
  r({
    id: 'seo-title-missing',
    category: 'seo',
    severity: 'high',
    title: 'Pages without a title',
    why: 'The page title is the blue headline people click in Google results and the text on the browser tab. Without it, Google guesses, and your page is far less likely to be clicked.',
    fix: 'Give every page a unique title that says what it is and who you are, e.g. "Emergency Plumber in Springfield - Sunny Side Plumbing".',
  }),
  r({
    id: 'seo-title-length',
    category: 'seo',
    severity: 'low',
    title: 'Page titles that are too long or too short',
    why: 'Google cuts titles off after roughly 60 characters, so the important words may be hidden. Very short titles waste the chance to tell searchers what you offer.',
    fix: 'Aim for 10-60 characters: the main topic first, then your business name.',
  }),
  r({
    id: 'seo-meta-description-missing',
    category: 'seo',
    severity: 'medium',
    title: 'Pages without a meta description',
    why: 'The meta description is the short summary shown under your title in search results. Without one, Google picks random text from the page, which is often unconvincing.',
    fix: 'Write a one- or two-sentence summary (about 70-160 characters) for each page in your site editor\'s "SEO" or "description" field.',
  }),
  r({
    id: 'seo-h1-missing',
    category: 'seo',
    severity: 'medium',
    title: 'Pages without a main heading (h1)',
    why: 'The main heading tells both visitors and search engines what the page is about. Pages without one are harder to understand and rank.',
    fix: 'Add one clear main heading at the top of each page, formatted as "Heading 1" in your editor.',
  }),
  r({
    id: 'seo-h1-multiple',
    category: 'seo',
    severity: 'low',
    title: 'Pages with more than one main heading (h1)',
    why: 'Several "Heading 1" titles on one page blur what the page is mainly about, for search engines and for screen-reader users.',
    fix: 'Keep a single Heading 1 per page and change the others to Heading 2 or Heading 3.',
  }),
  r({
    id: 'seo-canonical-missing',
    category: 'seo',
    severity: 'low',
    title: 'Pages without a canonical address',
    why: 'The same page can often be reached by several addresses (with or without "www", with tracking codes, ...). A canonical tag tells Google which one is the real one, so your ranking is not split between copies.',
    fix: 'Ask your developer to add a <link rel="canonical"> tag to each page, or switch on the canonical option in your SEO plugin.',
  }),
  r({
    id: 'seo-lang-missing',
    category: 'seo',
    severity: 'low',
    title: 'Pages that do not declare their language',
    why: 'Without a language setting, search engines may show the page to the wrong audience and translation tools and screen readers can mispronounce it.',
    fix: 'Ask your developer to add the language to the page, e.g. <html lang="en">. Many site builders have a "site language" setting.',
  }),
  r({
    id: 'seo-noindex',
    category: 'seo',
    severity: 'high',
    title: 'Pages hidden from search engines (noindex)',
    why: 'These pages tell Google not to list them. If that is not deliberate, customers can never find them through search.',
    fix: 'If these pages should be found, remove the "noindex" setting (often a "hide from search engines" checkbox in your editor or SEO plugin). If hiding them is deliberate, you can ignore this.',
  }),
  r({
    id: 'seo-sitemap-missing',
    category: 'seo',
    severity: 'low',
    title: 'No sitemap.xml',
    why: 'A sitemap is a list of all your pages that helps Google discover and refresh them quickly, especially new pages.',
    fix: 'Most website builders and SEO plugins can generate a sitemap automatically. Switch it on and submit it in Google Search Console.',
  }),
  r({
    id: 'seo-viewport-missing',
    category: 'seo',
    severity: 'high',
    title: 'Pages not set up for phones (no viewport tag)',
    why: 'Most visitors arrive on a phone. Without a viewport tag, phones show the desktop layout shrunk to fit, so text is tiny and buttons are hard to tap. Google ranks pages that work badly on phones lower.',
    fix: 'Ask your developer to add <meta name="viewport" content="width=device-width, initial-scale=1"> to the <head> of every page, and check the layout on a phone afterwards. Most modern themes include it already.',
  }),
  r({
    id: 'seo-og-missing',
    category: 'seo',
    severity: 'low',
    title: 'Missing social sharing (Open Graph) tags',
    why: 'When someone shares your page on WhatsApp, Facebook or LinkedIn, these tags control the title, text and picture of the preview. Without them, the preview may be blank or unappealing.',
    fix: 'Fill in the "social sharing" title, description and image fields in your editor or SEO plugin (og:title, og:description, og:image).',
  }),

  // ---------------------------------------------------------------- security
  r({
    id: 'security-no-https',
    category: 'security',
    severity: 'critical',
    title: 'Site is not served over HTTPS',
    why: 'Without HTTPS, browsers label your site "Not secure", anything visitors type (including contact forms) can be read by others on the network, and Google ranks you lower.',
    fix: 'Ask your hosting company to enable a free SSL/TLS certificate (for example Let\'s Encrypt) and to redirect all http:// addresses to https://.',
  }),
  r({
    id: 'security-hsts-missing',
    category: 'security',
    severity: 'medium',
    title: 'HTTPS is not enforced (no HSTS)',
    why: 'HSTS tells browsers to always use the secure version of your site. Without it, a visitor on public Wi-Fi can be silently downgraded to an insecure connection.',
    fix: 'Ask your host or developer to add the header "Strict-Transport-Security: max-age=31536000" once HTTPS works on every page.',
  }),
  r({
    id: 'security-csp-missing',
    category: 'security',
    severity: 'medium',
    title: 'No Content-Security-Policy',
    why: 'A Content-Security-Policy limits which scripts may run on your pages. It is a strong safety net if an attacker manages to inject malicious code, for example through a vulnerable plugin.',
    fix: 'Ask your developer to add a Content-Security-Policy header. Start in "report-only" mode so nothing breaks, then tighten it.',
  }),
  r({
    id: 'security-xcto-missing',
    category: 'security',
    severity: 'low',
    title: 'Missing X-Content-Type-Options header',
    why: 'This header stops browsers from guessing file types, which closes a class of attacks where an uploaded file is treated as a script.',
    fix: 'Ask your host or developer to add the header "X-Content-Type-Options: nosniff". It is a one-line change and has no visible effect.',
  }),
  r({
    id: 'security-frame-protection-missing',
    category: 'security',
    severity: 'medium',
    title: 'Pages can be embedded by other websites (clickjacking)',
    why: 'Another website could show your pages inside an invisible frame and trick visitors into clicking buttons on your site, such as "buy" or "delete".',
    fix: 'Ask your developer to add "X-Frame-Options: SAMEORIGIN" or a Content-Security-Policy with "frame-ancestors \'self\'".',
  }),
  r({
    id: 'security-referrer-policy-missing',
    category: 'security',
    severity: 'low',
    title: 'Missing Referrer-Policy header',
    why: 'Without a referrer policy, the full address of the page a visitor was on (which can include private details such as order numbers) may be sent to other websites they click through to.',
    fix: 'Ask your host or developer to add "Referrer-Policy: strict-origin-when-cross-origin".',
  }),
  r({
    id: 'security-mixed-content',
    category: 'security',
    severity: 'high',
    title: 'Secure pages loading insecure files (mixed content)',
    why: 'These HTTPS pages load images or scripts over plain http://. Browsers block or warn about this, so parts of the page may break and the padlock icon disappears.',
    fix: 'Change each listed address from http:// to https:// (or upload the file to your own site). If the other site does not support HTTPS, find another source.',
  }),
  r({
    id: 'security-cookie-flags',
    category: 'security',
    severity: 'medium',
    title: 'Cookies without security flags',
    why: 'Cookies often hold login sessions. Without the Secure, HttpOnly and SameSite flags they can leak over insecure connections, be stolen by malicious scripts, or be abused by other websites.',
    fix: 'Ask your developer to set cookies with "Secure; HttpOnly; SameSite=Lax" (or Strict) unless there is a specific reason not to.',
  }),

  // ---------------------------------------------------------------- accessibility
  r({
    id: 'a11y-image-alt',
    category: 'accessibility',
    severity: 'high',
    title: 'Images that screen readers cannot describe',
    why: 'People who are blind or have low vision use screen readers that read images\' text descriptions aloud. Without a description they miss the content, and in many countries this can be an accessibility-law risk.',
    fix: 'Add a short, meaningful alt text to each image. Use an empty alt (alt="") only for purely decorative images.',
  }),
  r({
    id: 'a11y-form-label',
    category: 'accessibility',
    severity: 'high',
    title: 'Form fields without labels',
    why: 'Screen-reader users hear "edit text, blank" with no idea what to type. Labels also make fields easier to tap on phones. Unlabelled forms lose enquiries.',
    fix: 'Give every form field a visible label (e.g. "Your name") connected to the field. Placeholder text alone is not enough.',
  }),
  r({
    id: 'a11y-html-lang',
    category: 'accessibility',
    severity: 'medium',
    title: 'Page language not set',
    why: 'Screen readers use the page language to choose the right pronunciation. Without it, the page may be read out in the wrong accent or language and be hard to understand.',
    fix: 'Set the page language, e.g. <html lang="en"> (or "hi", "te", "ta" for Hindi, Telugu, Tamil pages).',
  }),
  r({
    id: 'a11y-link-name',
    category: 'accessibility',
    severity: 'high',
    title: 'Links with no readable text',
    why: 'Some links (often image links or icons) have no text at all, so screen readers announce just "link" and visitors cannot tell where it goes.',
    fix: 'Add text to the link, or give the image inside it a descriptive alt text such as "Open the photo gallery".',
  }),
  r({
    id: 'a11y-document-title',
    category: 'accessibility',
    severity: 'medium',
    title: 'Pages without a title for assistive technology',
    why: 'The page title is the first thing a screen reader announces. Without it, users cannot tell which page or tab they are on.',
    fix: 'Give every page a short, unique title.',
  }),
  r({
    id: 'a11y-heading-order',
    category: 'accessibility',
    severity: 'low',
    title: 'Headings skip levels',
    why: 'Screen-reader users jump through a page by its headings, like a table of contents. Skipping from a Heading 1 straight to a Heading 4 makes the structure confusing.',
    fix: 'Use headings in order: Heading 1 for the page title, Heading 2 for sections, Heading 3 inside those. Pick heading levels by structure, not by how big the text looks.',
  }),
  r({
    id: 'a11y-contrast',
    category: 'accessibility',
    severity: 'medium',
    title: 'Text with low colour contrast',
    why: 'Light grey text on a white background is hard to read for many people, especially older visitors and anyone on a phone in sunlight.',
    fix: 'Darken the text or the background until the contrast ratio is at least 4.5:1. Free online "contrast checker" tools tell you instantly.',
  }),
  r({
    id: 'a11y-link-text',
    category: 'accessibility',
    severity: 'low',
    title: 'Vague link text such as "click here"',
    why: 'Screen-reader users often list all links on a page. A list full of "click here" and "read more" tells them nothing. Descriptive links also help Google.',
    fix: 'Rewrite the link so the words describe where it goes, e.g. "See our price list" instead of "click here".',
  }),
]);

/** Map axe-core rule ids to our own rule ids (others become a11y-axe-<id>). */
export const AXE_RULE_MAP: Record<string, string> = {
  'image-alt': 'a11y-image-alt',
  label: 'a11y-form-label',
  'html-has-lang': 'a11y-html-lang',
  'link-name': 'a11y-link-name',
  'document-title': 'a11y-document-title',
};

export const AXE_IMPACT_SEVERITY: Record<string, Severity> = {
  critical: 'high',
  serious: 'high',
  moderate: 'medium',
  minor: 'low',
};

export const THRESHOLDS = {
  titleMax: 60,
  titleMin: 10,
  imageMaxBytes: 300 * 1024,
  pageMaxBytes: 1024 * 1024,
  maxRequests: 30,
  slowResponseMs: 800,
  compressMinBytes: 1024,
  contrastMin: 4.5,
};
