/* Auth pages (login / access denied): apply the theme the user saved in the app before first paint.
   Mirrors frontend/src/lib/prefs.ts: key `cspm2_theme` (light | soft | dark | auto, legacy studio | calm | command),
   then the legacy `cspm_theme` (light | dark). Unknown or missing = light (the CSS default). Loaded as an external
   file because the CSP is `script-src 'self'`. */
(function () {
  var known = { light: 'light', soft: 'soft', dark: 'dark', studio: 'light', calm: 'soft', command: 'dark' };
  var pref = null;
  try {
    pref = window.localStorage.getItem('cspm2_theme') || window.localStorage.getItem('cspm_theme');
  } catch (e) {
    pref = null;
  }
  if (pref === 'auto') {
    pref = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  var theme = pref && Object.prototype.hasOwnProperty.call(known, pref) ? known[pref] : 'light';
  document.documentElement.setAttribute('data-theme', theme);
})();
