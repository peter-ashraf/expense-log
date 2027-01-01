// app v3.31.3
const CACHE = 'expense-log-v104';
const ICONS = 'expense-log-favicons';   // website icons the person chose for a subscription (kept across updates)
const SHELL = [
  './', 'classic.html', 'manifest.webmanifest',
  'assets/app.js', 'assets/app.css',
  'css/app.css',
  'js/app.js', 'js/store.js', 'js/api.js', 'js/db.js', 'js/util.js', 'js/icons.js', 'js/xlsx.js', 'js/csv.js', 'js/lock.js', 'js/lockui.js',
  'js/insights.js', 'js/quick.js', 'js/vault.js', 'js/vaultui.js', 'js/refresh.js', 'js/slide.js', 'js/subs.js', 'js/installments.js', 'js/billing.js',
  'icons/brands/1password.svg', 'icons/brands/adobe.svg', 'icons/brands/apple.svg', 'icons/brands/applearcade.svg', 'icons/brands/applemusic.svg', 'icons/brands/appletv.svg', 'icons/brands/audible.svg', 'icons/brands/canva.svg', 'icons/brands/chessdotcom.svg', 'icons/brands/claude.svg', 'icons/brands/crunchyroll.svg', 'icons/brands/cursor.svg', 'icons/brands/deezer.svg', 'icons/brands/discord.svg', 'icons/brands/dropbox.svg', 'icons/brands/duolingo.svg', 'icons/brands/epicgames.svg', 'icons/brands/expressvpn.svg', 'icons/brands/figma.svg', 'icons/brands/github.svg', 'icons/brands/googledrive.svg', 'icons/brands/googlegemini.svg', 'icons/brands/grammarly.svg', 'icons/brands/hbomax.svg', 'icons/brands/icloud.svg', 'icons/brands/linkedin.svg', 'icons/brands/medium.svg', 'icons/brands/microsoft.svg', 'icons/brands/netflix.svg', 'icons/brands/nordvpn.svg', 'icons/brands/notion.svg', 'icons/brands/openai.svg', 'icons/brands/orange.svg', 'icons/brands/patreon.svg', 'icons/brands/perplexity.svg', 'icons/brands/playstation.svg', 'icons/brands/primevideo.svg', 'icons/brands/protonvpn.svg', 'icons/brands/soundcloud.svg', 'icons/brands/spotify.svg', 'icons/brands/steam.svg', 'icons/brands/telegram.svg', 'icons/brands/tidal.svg', 'icons/brands/twitch.svg', 'icons/brands/uber.svg', 'icons/brands/vodafone.svg', 'icons/brands/x.svg', 'icons/brands/xbox.svg', 'icons/brands/youtube.svg', 'icons/brands/youtubemusic.svg',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/apple-touch-icon-dark.png',
  'icons/icon-maskable-512.png', 'icons/icon-mono-512.png',
];

// Some hosts (Cloudflare Pages) redirect "x.html" to "x". Safari refuses a page that a service worker hands back
// as a redirect, so every response is stored and served as a plain copy of the final page.
async function plain(res) {
  if (!res || !res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map(async (u) => {
    const res = await plain(await fetch(new Request(u, { cache: 'reload' })));
    if (!res.ok) throw new Error('Could not cache ' + u);
    await c.put(u, res);
  }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== ICONS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// App shell: serve from cache instantly, refresh in the background (stale-while-revalidate).
// Other cross-origin requests (the Apps Script API) are never touched.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // a website icon (only requested for a subscription where the person saved a website): cache first, so it shows offline
  if (url.hostname === 'www.google.com' && url.pathname === '/s2/favicons') {
    e.respondWith(caches.open(ICONS).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      // 'no-cache' = ask the server whether the file changed every time (the host's 10-minute cache would otherwise
      // let this "background refresh" read the same old copy again)
      const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(plain).then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit || caches.match('./'));
      return hit || net;
    })
  );
});
