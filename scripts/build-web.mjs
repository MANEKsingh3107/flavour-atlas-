// Builds the public website in _site/ from src/: bundled fonts, home-screen install
// (web manifest + icons), offline support (service worker) and link-preview tags.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, '_site');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/?$/, '/');
const nm = p => path.join(root, 'node_modules', p);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });

// Fonts
const fonts = [
  ['Bricolage Grotesque', '@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-%W-normal.woff2', [500, 700, 800]],
  ['IBM Plex Sans', '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-%W-normal.woff2', [400, 500, 600]],
  ['IBM Plex Mono', '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-%W-normal.woff2', [400, 500]],
];
const fontFiles = [];
let css = '';
for (const [family, pattern, weights] of fonts) for (const w of weights) {
  const src = nm(pattern.replace('%W', w)); const file = path.basename(src);
  fs.copyFileSync(src, path.join(out, 'fonts', file)); fontFiles.push('fonts/' + file);
  css += `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:swap;src:url(${file}) format('woff2');}\n`;
}
fs.writeFileSync(path.join(out, 'fonts', 'fonts.css'), css);

// Static files: icons, preview image, privacy policy
for (const f of fs.readdirSync(path.join(root, 'web'))) fs.copyFileSync(path.join(root, 'web', f), path.join(out, f));
fs.copyFileSync(path.join(root, 'src', 'privacy.html'), path.join(out, 'privacy.html'));

// Manifest
const desc = 'Flavour pairings for chefs: 188 ingredients and 1,400+ pairings. Build combinations, check balance and get ideas for your next dish.';
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({
  name: 'Flavour Atlas', short_name: 'Flavour Atlas', description: desc,
  start_url: './', scope: './', display: 'standalone', orientation: 'portrait',
  background_color: '#EEEEE8', theme_color: '#EEEEE8',
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]
}, null, 2));

// Page
let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const a = html.indexOf('<!--FONTS-->'), b = html.indexOf('<!--/FONTS-->');
if (a < 0 || b < 0 || !html.includes('<!--WEBMETA-->')) throw new Error('Markers missing in src/index.html');
html = html.slice(0, a) + '<link rel="stylesheet" href="fonts/fonts.css">' + html.slice(b + '<!--/FONTS-->'.length);
const abs = f => SITE_URL !== '/' ? SITE_URL + f : f;
html = html.replace('<!--WEBMETA-->', [
  `<meta name="description" content="${desc}">`,
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="icon" type="image/png" href="favicon.png">',
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Flavour Atlas">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  '<meta property="og:type" content="website">',
  '<meta property="og:title" content="Flavour Atlas">',
  `<meta property="og:description" content="${desc}">`,
  `<meta property="og:image" content="${abs('og.png')}">`,
  SITE_URL !== '/' ? `<meta property="og:url" content="${SITE_URL}">` : '',
  '<meta name="twitter:card" content="summary_large_image">',
].filter(Boolean).join('\n'));
html = html.replace("const SUPPORT_EMAIL = '';", "const SUPPORT_EMAIL = '[YOUR SUPPORT EMAIL]';");
html = html.replace('</body>', `<script>
if('serviceWorker' in navigator && location.protocol === 'https:'){ window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(()=>{})); }
</script>
</body>`);
fs.writeFileSync(path.join(out, 'index.html'), html);

// Service worker: pages come from the network first (so updates show up), everything else from the cache; all of it works offline.
const core = ['./', 'index.html', 'privacy.html', 'manifest.webmanifest', 'fonts/fonts.css', ...fontFiles, 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'favicon.png'];
const hash = crypto.createHash('sha1').update(html + css).digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'sw.js'), `const CACHE = 'flavour-atlas-${hash}';
const CORE = ${JSON.stringify(core)};
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); return res; }).catch(() => caches.match(r).then(m => m || caches.match('index.html'))));
  } else {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); return res; })));
  }
});
`);
console.log('Built _site/ for ' + (SITE_URL !== '/' ? SITE_URL : 'local preview'));
