/*
 * Where the WebDoctor server (the audit runner) lives.
 *
 *   apiBase: ''  -> same origin. Right when the server itself serves this page
 *                   (http://localhost:7860/app/ or your Render service at /app/).
 *                   On GitHub Pages there is no server, so the page runs in demo
 *                   mode: the sample report and the fix plan still work.
 *   apiBase: 'https://webdoctor-ai.onrender.com'  -> a Render web service
 *                   running this repo's Docker image (see render.yaml). Live
 *                   checks then work from Pages.
 *
 * No secrets belong in this file: it is public. Visitors add their own Claude
 * key in the page, and it stays in their browser.
 */
window.WEBDOCTOR_CONFIG = {
  apiBase: '',
};
