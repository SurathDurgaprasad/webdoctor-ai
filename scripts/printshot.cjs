// Manual check: how the report looks in print media (what the PDF uses).
const { chromium } = require('playwright');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const exe = process.env.WEBDOCTOR_CHROMIUM_PATH || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium_headless_shell-1234', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
  const b = await chromium.launch({ executablePath: exe });
  const p = await b.newPage({ viewport: { width: 794, height: 1123 } });
  await p.goto(pathToFileURL(path.resolve('output', 'broken-site', 'report.html')).href);
  await p.evaluate(() => document.querySelectorAll('details').forEach((d) => d.setAttribute('open', '')));
  await p.emulateMedia({ media: 'print' });
  await p.screenshot({ path: path.resolve('output', 'print-preview.png') });
  await b.close();
})();
