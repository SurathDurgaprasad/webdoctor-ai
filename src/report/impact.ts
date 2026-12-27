import type { Finding, Severity } from '../types.ts';

export interface Impact {
  title: string;
  /** Plain-English business impact, written for a shop owner, not a developer. */
  impact: string;
  fix: string;
}

const C: Record<string, Impact> = {
  'broken-internal-link': { title: 'Broken link on your own site', impact: 'Visitors who click it land on an error page. Many leave instead of looking for another way to the page, so you lose the enquiry or sale that link was meant to lead to.', fix: 'Point the link at the correct page, or add a redirect from the old address to the new one.' },
  'broken-external-link': { title: 'Link to another website is dead', impact: 'Customers who follow it hit an error, which makes your site look neglected and out of date.', fix: 'Update the link to the page\'s current address or remove it.' },
  'broken-script': { title: 'A script your page needs fails to load', impact: 'Features that depend on it, such as menus, sliders, chat or checkout buttons, may silently stop working for every visitor.', fix: 'Restore the file at that address, or update the page to load it from its new location.' },
  'broken-stylesheet': { title: 'Page styling file is missing', impact: 'Parts of the page can show unstyled, with broken layout, which looks unprofessional and lowers trust.', fix: 'Restore the CSS file or correct its path in the page head.' },
  'missing-image': { title: 'Image fails to load', impact: 'Customers see an empty box or broken-image icon where a product or photo should be. Missing product images directly reduce purchases.', fix: 'Upload the image again or fix the path in the page.' },
  'heavy-image': { title: 'Very large image slows the page', impact: 'On mobile data this image alone can add several seconds to loading. Slow pages lose visitors before they see your offer.', fix: 'Resize it to the size it is shown at and save it as WebP or a compressed JPEG (usually under 200 KB).' },
  'image-no-dimensions': { title: 'Images make the page jump while loading', impact: 'Text and buttons shift as images arrive, so customers tap the wrong thing. Google also counts this against you (layout shift).', fix: 'Add width and height attributes to each <img>.' },
  'no-viewport': { title: 'Page is not set up for phones', impact: 'Phones show a tiny, zoomed-out desktop page that customers have to pinch to read. Most local-business traffic is mobile, so this affects the majority of visitors.', fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head.' },
  'fixed-width-layout': { title: 'Content is wider than a phone screen', impact: 'On phones, part of the page is cut off or the visitor must scroll sideways, and buttons can end up off-screen.', fix: 'Replace the fixed pixel width with max-width: 100% or a responsive layout.' },
  'horizontal-overflow': { title: 'Page scrolls sideways on phones', impact: 'The page wobbles side to side on mobile and some content is hidden off the edge, which feels broken.', fix: 'Find the element wider than the screen (shown in the screenshot) and give it max-width: 100%.' },
  'overlapping-elements': { title: 'Buttons or links overlap other content', impact: 'Customers may not be able to tap the button, or tap the wrong thing. If it is an enquiry or buy button, you lose that conversion.', fix: 'Adjust the positioning or spacing so the element no longer sits on top of its neighbour at this screen size.' },
  'small-tap-target': { title: 'Buttons are too small to tap', impact: 'Visitors on phones mis-tap and get frustrated.', fix: 'Make tap targets at least 44×44 px with space between them.' },
  'console-error': { title: 'JavaScript error on the page', impact: 'Errors often mean a feature is broken for visitors: a form that does not submit, a menu that does not open, or tracking that does not record sales.', fix: 'Have your developer fix the error shown in the evidence; it names the file and line.' },
  'failed-request': { title: 'Page requests a file that fails', impact: 'Something the page expects to load is missing, so part of the page may be blank or broken.', fix: 'Restore the file or remove the reference.' },
  'slow-server': { title: 'Server responds slowly', impact: 'Visitors wait before anything appears. Each extra second of loading measurably increases the number who give up.', fix: 'Enable caching, upgrade hosting, or use a CDN.' },
  'no-compression': { title: 'Pages are sent uncompressed', impact: 'Pages take longer to download, especially on mobile data.', fix: 'Turn on gzip or Brotli compression on the web server (usually a single setting).' },
  'render-blocking-scripts': { title: 'Scripts delay the page from appearing', impact: 'Visitors stare at a blank screen until these scripts download.', fix: 'Add defer to the script tags or move them to the end of the page.' },
  'lighthouse-performance': { title: 'Low performance score', impact: 'The page loads slowly on a typical phone. Google uses speed as a ranking factor, and slow pages lose visitors.', fix: 'Start with the largest items in the evidence: image sizes, unused JavaScript and server response time.' },
  'no-https': { title: 'Site is not secure (no HTTPS)', impact: 'Browsers label the site "Not secure", which scares customers away from enquiry and payment forms, and Google ranks it lower.', fix: 'Install a free TLS certificate (most hosts offer Let\'s Encrypt) and redirect HTTP to HTTPS.' },
  'insecure-form': { title: 'Form sends data without encryption', impact: 'Customer details typed into this form can be read in transit, and browsers warn visitors before they submit.', fix: 'Make the form post to an https:// address.' },
  'mixed-content': { title: 'Secure page loads insecure files', impact: 'Browsers may block these files or remove the padlock, which reduces trust.', fix: 'Change the file addresses to https://.' },
  'missing-title': { title: 'Page has no title', impact: 'Search results and browser tabs show a blank or the web address, so fewer people click through from Google.', fix: 'Add a <title> that names the page and your business.' },
  'long-title': { title: 'Page title is too long', impact: 'Google cuts it off, so the key words may not show in search results.', fix: 'Keep titles under about 60 characters, most important words first.' },
  'missing-meta-description': { title: 'No search-result description', impact: 'Google shows a random snippet of the page instead of a sales message, so fewer searchers click.', fix: 'Add a meta description of about 150 characters that says what you offer and why to choose you.' },
  'missing-h1': { title: 'No main heading', impact: 'Visitors and search engines cannot tell at a glance what the page is about.', fix: 'Add one <h1> that states the page\'s purpose.' },
  'multiple-h1': { title: 'Several main headings', impact: 'Search engines get a muddled signal about what the page is about.', fix: 'Keep one <h1> and turn the others into <h2>.' },
  spelling: { title: 'Spelling mistakes', impact: 'Typos make a business look careless and reduce trust, especially on pages about prices, services or contact details.', fix: 'Correct the words listed (suggestions shown). Check brand names before changing them.' },
  'placeholder-text': { title: 'Placeholder text is live', impact: 'Template text such as "lorem ipsum" tells customers the site is unfinished.', fix: 'Replace it with real content or remove the section.' },
};

const AXE: Record<string, Impact> = {
  'image-alt': { title: 'Images have no description', impact: 'Blind visitors using screen readers hear nothing useful, and Google cannot understand your images. This is also a common basis for accessibility complaints.', fix: 'Add alt text describing each meaningful image (alt="" for decorative ones).' },
  label: { title: 'Form fields have no labels', impact: 'Screen-reader users cannot tell what to type, and everyone loses the label when they start typing into a placeholder. Fewer completed enquiries.', fix: 'Give every input a visible <label for="…">.' },
  'button-name': { title: 'Buttons with no name', impact: 'Screen readers announce just "button", so some visitors cannot use it at all.', fix: 'Add text inside the button or an aria-label.' },
  'link-name': { title: 'Links with no text', impact: 'Screen-reader users hear "link" with no destination and cannot navigate.', fix: 'Add link text or an aria-label (for icon links).' },
  'html-has-lang': { title: 'Page language not declared', impact: 'Screen readers may read the page in the wrong accent or language, and translation tools mis-detect it.', fix: 'Add lang="en" (or the correct language) to the <html> tag.' },
  'color-contrast': { title: 'Text is hard to read', impact: 'Low-contrast text is hard to read outdoors on a phone and for older visitors, so key information is missed.', fix: 'Darken the text or lighten the background to reach a contrast ratio of at least 4.5:1.' },
  'document-title': { title: 'Page has no title', impact: 'Screen-reader users and search engines cannot identify the page.', fix: 'Add a descriptive <title>.' },
  'heading-order': { title: 'Headings skip levels', impact: 'People who navigate by headings get lost in the page structure.', fix: 'Use headings in order (h1, then h2, then h3).' },
  'landmark-one-main': { title: 'No main content area marked', impact: 'Keyboard and screen-reader users cannot jump straight to the content.', fix: 'Wrap the main content in a <main> element.' },
  'meta-viewport': { title: 'Customers cannot zoom in', impact: 'People with poor eyesight cannot enlarge text on their phone to read prices or details.', fix: 'Remove user-scalable=no and maximum-scale=1 from the viewport tag.' },
  region: { title: 'Content outside page regions', impact: 'Assistive technology users can miss content that sits outside header, main and footer regions.', fix: 'Place all content inside landmark elements (<header>, <main>, <footer>, <nav>).' },
};

export function impactFor(f: Finding): Impact {
  if (C[f.rule]) return C[f.rule];
  if (f.rule.startsWith('axe:')) {
    const id = f.rule.slice(4);
    return AXE[id] ?? { title: `Accessibility: ${f.detail.replace(/ \(\d+ elements?\)$/, '')}`, impact: 'Some visitors using assistive technology may be unable to use this part of the page, and it can expose the business to accessibility complaints.', fix: 'See the evidence for the affected elements and the axe-core rule guidance.' };
  }
  return { title: f.rule, impact: f.detail, fix: 'See evidence.' };
}

export const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 15, high: 8, medium: 3, low: 1 };
export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low'];

/**
 * 0–100 health score. Each rule's penalty grows with occurrences but is
 * capped at 3× its weight, so one repeated issue cannot dominate the score.
 */
export function scoreFindings(findings: Finding[]): number {
  const byRule = new Map<string, Finding[]>();
  for (const f of findings) byRule.set(f.rule, [...(byRule.get(f.rule) ?? []), f]);
  let penalty = 0;
  for (const list of byRule.values()) {
    const w = Math.max(...list.map((f) => SEVERITY_WEIGHT[f.severity]));
    penalty += Math.min(w * 3, w * (1 + Math.log2(list.length)));
  }
  // Exponential decay: one high issue costs ~6 points, a badly broken site lands in the 20s-40s instead of 0.
  return Math.round(100 * Math.exp(-penalty / 120));
}
