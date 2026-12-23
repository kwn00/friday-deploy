/**
 * 서비스 워커: 두 번째 방문부터는 잠든 서버가 깨는 동안(1분쯤)에도 첫 화면을 바로 띄운다.
 *
 * 하는 일은 저장해 둔 것을 읽어 주는 것뿐이다. 저장하고 지우는 것은 화면 쪽(src/saved-page.ts)이 한다.
 *   - 첫 화면(/): 서버를 먼저 WAIT_MS 까지 기다린다. 늦거나 우리 화면이 아니면(잠든 서버의 임시 화면, 429, 5xx) 저장본을 보여 준다
 *   - /assets/ (JS·CSS·글꼴): 이름에 내용의 해시가 있어 바뀌지 않는다. 저장본 먼저. 글꼴이 저장본에 없어도 첫 화면은 뜬다
 *   - 그 밖(/api, /ws, /healthz, 그림 등)은 건드리지 않는다. 저장하지도 않는다
 *
 * 옛 화면에 갇히지 않게: 서버가 제때 답하면 언제나 서버의 것을 쓰고, 통신 버전이 맞지 않으면 화면 쪽이 저장본을 지운다
 * (저장본이 없으면 끝까지 서버를 기다린다). 이 파일은 no-cache 로 나가서, 바뀌면 다음에 열 때 바로 새것이 된다.
 *
 * 끄려면 OFF 를 true 로 바꿔 배포한다 (README 의 "앱처럼 설치하기"). 파일을 지우면 안 된다: 이미 설치된 것이 그대로 남는다.
 */
const OFF = false;
/** 저장소 이름. 저장하는 형식을 바꾸면 번호를 올린다 (src/saved-page.ts 의 PAGE_CACHE 와 같아야 한다) */
const CACHE = 'page-v1';
const WAIT_MS = 2500;

/** 첫 화면이 쓰는 /assets/ 파일들 (src/saved-page.ts 의 assetsOf, isOurPage 와 같다. saved-page.test.ts 가 확인한다) */
const assetsOf = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map((m) => m[1]))];
const isOurPage = (html) => html.includes('id="screen-title"') && assetsOf(html).some((a) => a.endsWith('.js'));

// 읽기만 하므로 옛 워커가 물러나기를 기다릴 까닭이 없다 (끄는 버전도 바로 들어선다)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(OFF ? quit() : dropOldCaches()));

async function dropOldCaches() {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
}
async function quit() {
  for (const key of await caches.keys()) await caches.delete(key);
  await self.registration.unregister();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (OFF || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // 초대 링크(/?room=CODE)도 같은 화면이다. 주소는 그대로라 화면이 코드를 읽는다
    if (url.pathname === '/') event.respondWith(firstScreen(req));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(asset(req, url.pathname));
  }
});

async function firstScreen(req) {
  const network = fetch(req);
  network.catch(() => {}); // 저장본을 읽는 사이에 실패해도 처리되지 않은 오류로 남지 않게
  const kept = await saved();
  if (!kept) return network;
  const fresh = network.then(async (res) => ((await usable(res)) ? res : null)).catch(() => null);
  const late = new Promise((resolve) => setTimeout(resolve, WAIT_MS, null));
  return (await Promise.race([fresh, late])) ?? kept;
}

/** 서버가 준 것을 그대로 보여 줘도 되는지. 다른 곳으로 옮기라는 답(주소를 옮겼을 때)은 막지 않는다: 막으면 옛 주소의 저장본에 갇힌다 */
async function usable(res) {
  if (res.type === 'opaqueredirect') return true;
  return res.ok && (res.headers.get('content-type') ?? '').startsWith('text/html') && isOurPage(await res.clone().text());
}

/** 저장해 둔 첫 화면. 쓰는 파일이 하나라도 없으면 없는 것으로 본다 (첫 화면만 있고 JS 가 없으면 빈 화면이 된다) */
async function saved() {
  try {
    const cache = await caches.open(CACHE);
    const res = await cache.match('/', { ignoreVary: true });
    if (!res) return null;
    const html = await res.clone().text();
    if (!isOurPage(html)) return null;
    for (const a of assetsOf(html)) if (!(await cache.match(a, { ignoreVary: true }))) return null;
    return res;
  } catch {
    return null; // 저장소를 쓸 수 없는 브라우저
  }
}

async function asset(req, pathname) {
  try {
    const hit = await (await caches.open(CACHE)).match(pathname, { ignoreVary: true });
    if (hit) return hit;
  } catch {
    /* 저장소를 쓸 수 없는 브라우저: 서버에서 받는다 */
  }
  return fetch(req);
}
