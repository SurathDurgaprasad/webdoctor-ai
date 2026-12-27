// Manual check: screenshots of the demo HTML reports (run `npm run demo` first).
const { chromium } = require('playwright');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    const { findCachedChromium } = { findCachedChromium: () => process.env.WEBDOCTOR_CHROMIUM_PATH };
    const exe =
      findCachedChromium() ||
      path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium_headless_shell-1234', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
    browser = await chromium.launch({ executablePath: exe });
  }
  for (const [site, w, full] of [['broken-site', 1280, true], ['broken-site', 390, false], ['clean-site', 1280, false]]) {
    const p = await browser.newPage({ viewport: { width: w, height: 900 } });
    await p.goto(pathToFileURL(path.resolve('output', site, 'report.html')).href);
    await p.waitForTimeout(2600);
    await p.screenshot({ path: path.resolve('output', `${site}-${w}.png`), fullPage: full });
    await p.close();
  }
  await browser.close();
})();
