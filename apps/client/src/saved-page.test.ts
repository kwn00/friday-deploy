import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { PAGE_CACHE, assetsOf, canKeep, dropStale, fontsOf, isOurPage, syncPage, type PageIO } from './saved-page';

const ORIGIN = 'https://game.example';
const MANIFEST = '<link rel="manifest" href="/manifest.webmanifest">';
const pageOf = (v: string): string =>
  `<!doctype html><html><head>${MANIFEST}<script type="module" crossorigin src="/assets/index-${v}.js"></script><link rel="stylesheet" href="/assets/index-${v}.css"></head><body><section id="screen-title"></section></body></html>`;
const SLEEPING = '<!doctype html><title>friday-deploy</title><body>SERVICE WAKING UP</body>';
const html = (body: string, init: ResponseInit = {}): Response => new Response(body, { ...init, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

/** 흉내 낸 저장소 (경로 → 응답). 실제 Cache 처럼 넣은 응답을 여러 번 꺼내 쓸 수 있다 */
class FakeCache {
  readonly kept = new Map<string, Response>();
  /** 넣은 순서 */
  readonly puts: string[] = [];
  async match(path: string): Promise<Response | undefined> {
    return this.kept.get(path)?.clone();
  }
  async put(path: string, res: Response): Promise<void> {
    this.puts.push(path);
    this.kept.set(path, res);
  }
  async delete(path: string): Promise<boolean> {
    return this.kept.delete(path);
  }
  async keys(): Promise<{ url: string }[]> {
    return [...this.kept.keys()].map((p) => ({ url: ORIGIN + p }));
  }
}

/** 배포된 서버. version 을 바꾸면 새로 배포한 것이다. 옛 JS·CSS 는 404 (서버와 같다) */
function server(version: string) {
  const s = {
    version,
    /** 첫 화면 대신 줄 것 (잠든 서버의 임시 화면, 429 등) */
    instead: null as (() => Response) | null,
    /** 받다가 끊기는 파일 */
    broken: '',
    /** CSS 가 쓰는 글꼴 */
    fonts: [] as string[],
    asked: [] as string[],
    async fetch(path: string): Promise<Response> {
      s.asked.push(path);
      if (path === '/') return s.instead ? s.instead() : html(pageOf(s.version));
      if (path === s.broken) throw new TypeError('network');
      if (s.fonts.includes(path)) return new Response(`font ${path}`, { headers: { 'Content-Type': 'font/woff2' } });
      const m = /^\/assets\/index-(\w+)\.(js|css)$/.exec(path);
      if (m?.[1] !== s.version) return new Response('{"error":"not_found"}', { status: 404, headers: { 'Content-Type': 'application/json' } });
      const css = m[2] === 'css' ? s.fonts.map((f) => `@font-face{src:url(${f}) format("woff2")}`).join('') : '';
      return new Response(`${m[2]} ${m[1]}${css}`, { headers: { 'Content-Type': m[2] === 'js' ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' } });
    },
  };
  return s;
}
const ioOf = (s: ReturnType<typeof server>, cache: FakeCache): PageIO => ({ fetch: (p) => s.fetch(p), open: async () => cache });
const files = (v: string): string[] => [`/assets/index-${v}.js`, `/assets/index-${v}.css`];
const paths = (c: FakeCache): string[] => [...c.kept.keys()].sort();

test('첫 화면 저장: 첫 화면과 그것이 쓰는 JS·CSS 만 한 벌 저장하고, JS·CSS 를 다 넣은 뒤에 첫 화면을 넣는다', async () => {
  const s = server('a');
  const cache = new FakeCache();
  assert.equal(await syncPage(ioOf(s, cache), files('a')), 'same');
  assert.deepEqual(paths(cache), ['/', ...files('a')].sort());
  assert.equal(cache.puts.at(-1), '/');
  // 바뀌지 않았으면 첫 화면만 다시 물어본다 (JS·CSS 를 또 받지 않는다)
  s.asked.length = 0;
  assert.equal(await syncPage(ioOf(s, cache), files('a')), 'same');
  assert.deepEqual(s.asked, ['/']);
});

test('첫 화면 저장: 새 버전이 나오면 알리고 바꿔 담는다. 바로 앞 버전은 한 번 더 두었다가 다음에 지운다', async () => {
  const s = server('a');
  const cache = new FakeCache();
  await syncPage(ioOf(s, cache), files('a'));
  s.version = 'b';
  assert.equal(await syncPage(ioOf(s, cache), files('a')), 'new');
  assert.equal(await cache.kept.get('/')!.clone().text(), pageOf('b'));
  assert.deepEqual(paths(cache), ['/', ...files('a'), ...files('b')].sort());
  assert.equal(await syncPage(ioOf(s, cache), files('b')), 'same');
  assert.deepEqual(paths(cache), ['/', ...files('b')].sort(), '늘 한 벌만 남는다');
  // 여러 번 배포해도 쌓이지 않는다
  for (const v of ['c', 'd', 'e']) {
    s.version = v;
    await syncPage(ioOf(s, cache), files('b'));
  }
  assert.ok(cache.kept.size <= 5, `두 벌을 넘지 않는다 (${cache.kept.size})`);
});

test('첫 화면 저장: 잠든 서버의 임시 화면·429·5xx·끊김은 저장하지 않고, 지금 저장본을 건드리지 않는다', async () => {
  const s = server('a');
  const cache = new FakeCache();
  await syncPage(ioOf(s, cache), files('a'));
  const before = paths(cache);
  const wrong: [string, () => Response][] = [
    ['잠든 서버의 임시 화면 (200)', () => html(SLEEPING)],
    ['429', () => new Response('{"error":"rate_limited"}', { status: 429, headers: { 'Content-Type': 'application/json' } })],
    ['502', () => html('<h1>Bad Gateway</h1>', { status: 502 })],
    ['우리 화면이지만 오류 상태', () => html(pageOf('z'), { status: 503 })],
    ['HTML 이 아니다', () => new Response(pageOf('z'), { headers: { 'Content-Type': 'text/plain' } })],
    ['끊김', () => { throw new TypeError('network'); }],
  ];
  for (const [what, instead] of wrong) {
    s.instead = instead;
    assert.equal(await syncPage(ioOf(s, cache), files('a')), 'away', what);
    assert.deepEqual(paths(cache), before, what);
    assert.equal(await cache.kept.get('/')!.clone().text(), pageOf('a'), what);
  }
});

test('첫 화면 저장: 새 JS 를 받다가 끊기거나 없는 파일이면 옛 한 벌이 그대로 남는다 (첫 화면만 새것이 되지 않는다)', async () => {
  const s = server('a');
  const cache = new FakeCache();
  await syncPage(ioOf(s, cache), files('a'));
  s.version = 'b';
  s.broken = '/assets/index-b.css';
  assert.equal(await syncPage(ioOf(s, cache), files('a')), 'new', '새 버전이 있다는 것은 안다');
  assert.equal(await cache.kept.get('/')!.clone().text(), pageOf('a'));
  for (const f of files('a')) assert.ok(cache.kept.has(f), f);
  // 배포가 바뀌는 사이: 첫 화면은 c 인데 JS 는 아직(또는 이미) 없다
  s.broken = '';
  s.instead = () => html(pageOf('c'));
  await syncPage(ioOf(s, cache), files('a'));
  assert.equal(await cache.kept.get('/')!.clone().text(), pageOf('a'));
  assert.ok(!cache.kept.has('/assets/index-c.js'), '404 를 JS 자리에 넣지 않는다');
});

test('첫 화면 저장: 글꼴은 맨 나중에 담고, 받지 못해도 첫 화면은 저장된다. 새 버전이 같은 글꼴을 쓰면 다시 받지 않는다', async () => {
  const [one, two] = ['/assets/friday-pixel-x1.woff2', '/assets/friday-pixel-bold-y1.woff2'];
  const s = server('a');
  s.fonts = [one, two];
  s.broken = two;
  const cache = new FakeCache();
  assert.equal(await syncPage(ioOf(s, cache), files('a')), 'same');
  assert.deepEqual(paths(cache), ['/', ...files('a'), one].sort(), '글꼴 하나가 끊겨도 나머지는 그대로');
  assert.ok(cache.puts.indexOf('/') < cache.puts.indexOf(one));
  // 글꼴이 저장본에 없어도 서비스 워커는 저장본을 쓴다 (글꼴은 서버에 물어본다)
  assert.match(await (await worker(cache, never).ask('/'))!.text(), /screen-title/);
  s.broken = '';
  await syncPage(ioOf(s, cache), files('a'));
  assert.deepEqual(paths(cache), ['/', ...files('a'), one, two].sort());
  assert.equal(await (await worker(cache, never).ask(two, { mode: 'cors' }))!.text(), `font ${two}`);
  // 새 버전: 보통체는 그대로, 굵은체만 바뀌었다
  s.version = 'b';
  s.fonts = [one, '/assets/friday-pixel-bold-y2.woff2'];
  s.asked.length = 0;
  await syncPage(ioOf(s, cache), files('a'));
  assert.ok(!s.asked.includes(one) && cache.kept.has(two), '옛 화면을 쓰는 탭이 있을 수 있어 옛 글꼴도 한 번 더 둔다');
  await syncPage(ioOf(s, cache), files('b'));
  assert.deepEqual(paths(cache), ['/', ...files('b'), ...s.fonts].sort());
  assert.deepEqual(fontsOf(`a{src:url("${one}")}b{src:url('${two}')}c{background:url(/assets/x.png)}`), [one, two]);
});

test('첫 화면 저장: 저장소를 쓸 수 없어도 새 버전이 있는지는 안다', async () => {
  const s = server('b');
  const io: PageIO = { fetch: (p) => s.fetch(p), open: () => Promise.reject(new DOMException('denied', 'SecurityError')) };
  assert.equal(await syncPage(io, files('a')), 'new');
  assert.equal(await syncPage(io, files('b')), 'same');
});

test('첫 화면 저장: 통신 버전이 맞지 않으면 저장본을 지우고 새로고침 버튼을 보여 준다 (main.ts 에 이어 붙인 자리)', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  // 지우지 않으면 서버가 느린 날 새로고침해도 옛 저장본이 다시 떠서 같은 안내를 되풀이할 수 있다
  assert.match(main, /if \(msg\.code === 'version_mismatch'\) void savedPage\.forget\(\);/);
  assert.match(main, /if \(text === ERRORS\.version_mismatch\) \{[^}]*savedPage\.reload\(\)/);
});

test('첫 화면 저장: 저장할 줄 모르는 버전(1.0.1)으로 되돌리면 그 화면은 저장하지 않고, 있던 저장본의 첫 화면을 지운다', async () => {
  // 1.0.1 화면을 저장해 두면 다음 배포 뒤에 빠져나올 길이 없다: 그 화면에는 저장본을 지우는 코드가 없다
  const s = server('b');
  const cache = new FakeCache();
  await syncPage(ioOf(s, cache), files('b'));
  s.instead = () => html(pageOf('a').replace(MANIFEST, ''));
  assert.equal(await syncPage(ioOf(s, cache), files('b')), 'new', '되돌린 화면이 있다는 것은 알린다');
  assert.ok(!cache.kept.has('/') && !cache.kept.has('/assets/index-a.js'));
  // 다시 올리면 다시 저장한다
  s.instead = null;
  s.version = 'c';
  assert.equal(await syncPage(ioOf(s, cache), files('b')), 'new');
  assert.deepEqual(paths(cache), ['/', ...files('c')].sort());
  assert.ok(canKeep(readFileSync(new URL('../index.html', import.meta.url), 'utf8')), '지금 화면에는 표시가 있다');
});

test('첫 화면 저장: 새로고침 버튼은 저장본이 지금 화면 그대로일 때만 지운다 (이미 새것이면 두어, 서버가 다시 잠들었어도 바로 뜬다)', async () => {
  const cache = await filled('a');
  await dropStale(cache, files('a'));
  assert.ok(!cache.kept.has('/'), '새 화면을 저장하지 못했다: 지우고 서버를 기다린다');
  await dropStale(cache, files('a')); // 저장본이 없어도 괜찮다
  const fresh = await filled('b');
  await dropStale(fresh, files('a'));
  assert.deepEqual(paths(fresh), ['/', ...files('b')].sort());
});

/* ───────────── 서비스 워커 (public/sw.js) ───────────── */

const SW = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

interface Hit {
  mode?: string;
  method?: string;
}
/** sw.js 를 흉내 낸 서비스 워커 환경에서 돌린다. net: 서버의 답, wait: 첫 화면을 기다리는 시간 (시험에서는 짧게) */
function worker(cache: FakeCache, net: (path: string) => Promise<Response>, src = SW) {
  const on: Record<string, (e: unknown) => void> = {};
  const deleted: string[] = [];
  let unregistered = 0;
  const names = new Set([PAGE_CACHE, 'page-old']);
  const sandbox = {
    self: {
      location: new URL(`${ORIGIN}/sw.js`),
      addEventListener: (type: string, fn: (e: unknown) => void) => (on[type] = fn),
      skipWaiting: () => Promise.resolve(),
      registration: { unregister: async () => void unregistered++ },
    },
    caches: { open: async () => cache, keys: async () => [...names], delete: async (k: string) => (deleted.push(k), names.delete(k)) },
    fetch: (req: { url: string }) => net(new URL(req.url).pathname),
    URL,
    setTimeout,
    out: {} as { assetsOf: typeof assetsOf; isOurPage: typeof isOurPage; CACHE: string },
  };
  const quick = src.replace('const WAIT_MS = 2500;', 'const WAIT_MS = 40;');
  assert.notEqual(quick, src, 'WAIT_MS 를 찾지 못했다');
  vm.runInNewContext(`${quick}\nObject.assign(out, { assetsOf, isOurPage, CACHE });`, sandbox);
  return {
    out: sandbox.out,
    deleted,
    unregistered: () => unregistered,
    async activate(): Promise<void> {
      let work: Promise<unknown> = Promise.resolve();
      on.activate!({ waitUntil: (p: Promise<unknown>) => (work = p) });
      await work;
    },
    /** 요청 하나. 서비스 워커가 나서지 않으면(브라우저가 알아서 받는다) null */
    async ask(path: string, { mode = 'navigate', method = 'GET' }: Hit = {}): Promise<Response | null> {
      let answer: Promise<Response> | null = null;
      on.fetch!({ request: { url: path.startsWith('http') ? path : ORIGIN + path, mode, method }, respondWith: (p: Promise<Response>) => (answer = p) });
      return answer;
    },
  };
}
const filled = async (v: string): Promise<FakeCache> => {
  const cache = new FakeCache();
  await syncPage(ioOf(server(v), cache), files(v));
  return cache;
};
const never = (): Promise<Response> => new Promise(() => {});

test('서비스 워커: 화면 쪽(saved-page.ts)과 저장소 이름, 우리 화면을 가리는 법이 같다', () => {
  const { out } = worker(new FakeCache(), never);
  assert.equal(out.CACHE, PAGE_CACHE);
  for (const s of [pageOf('a'), SLEEPING, '', `${pageOf('a')}<img src="/assets/x.png?1">`, readFileSync(new URL('../index.html', import.meta.url), 'utf8')]) {
    assert.deepEqual([...out.assetsOf(s)], assetsOf(s));
    assert.equal(out.isOurPage(s), isOurPage(s));
  }
  assert.ok(isOurPage(pageOf('a')) && !isOurPage(SLEEPING));
});

test('서비스 워커: 서버가 제때 답하면 언제나 서버의 화면, 늦거나 잘못된 답이면 저장본', async () => {
  const cache = await filled('a');
  const text = async (net: () => Promise<Response>, path = '/'): Promise<string> => (await (await worker(cache, net).ask(path))!.text());
  assert.equal(await text(async () => html(pageOf('b'))), pageOf('b'), '새 배포는 바로 보인다');
  for (const [what, net] of [
    ['답이 없다 (잠든 서버)', never],
    ['끊김', () => Promise.reject(new TypeError('network'))],
    ['임시 화면', async () => html(SLEEPING)],
    ['429', async () => new Response('{}', { status: 429 })],
    ['502', async () => html('<h1>Bad Gateway</h1>', { status: 502 })],
  ] as [string, () => Promise<Response>][]) {
    assert.equal(await text(net), pageOf('a'), what);
    assert.equal(await text(net, '/?room=ABCDEF'), pageOf('a'), `${what} (초대 링크)`);
  }
});

test('서비스 워커: 저장본이 없거나 짝이 맞지 않으면 끝까지 서버를 기다린다 (지운 뒤에는 반드시 새 화면)', async () => {
  const slow = (): Promise<Response> => new Promise((r) => setTimeout(r, 120, html(pageOf('b'))));
  assert.equal(await (await worker(new FakeCache(), slow).ask('/'))!.text(), pageOf('b'), '저장본 없음');
  const torn = await filled('a');
  torn.kept.delete('/assets/index-a.js');
  assert.equal(await (await worker(torn, slow).ask('/'))!.text(), pageOf('b'), 'JS 가 없는 저장본은 쓰지 않는다');
  // 저장본이 없을 때는 잘못된 답도 그대로 보여 준다 (예전과 같다)
  assert.equal((await worker(new FakeCache(), async () => html('x', { status: 502 })).ask('/'))!.status, 502);
});

test('서비스 워커: 다른 주소로 옮기라는 답은 막지 않는다 (옛 주소의 저장본에 갇히지 않게)', async () => {
  const moved = Object.defineProperties(new Response(null), { type: { value: 'opaqueredirect' }, status: { value: 0 }, ok: { value: false } });
  const got = await worker(await filled('a'), async () => moved).ask('/');
  assert.equal(got, moved);
});

test('서비스 워커: /assets/ 는 저장본 먼저, /api·/healthz·/ws·그림·다른 사이트·POST 는 건드리지 않는다', async () => {
  const w = worker(await filled('a'), async (p) => new Response(`서버 ${p}`));
  assert.equal(await (await w.ask('/assets/index-a.js', { mode: 'cors' }))!.text(), 'js a');
  assert.equal(await (await w.ask('/assets/index-b.js', { mode: 'cors' }))!.text(), '서버 /assets/index-b.js');
  for (const [path, hit] of [
    ['/api/session', { mode: 'cors', method: 'POST' }],
    ['/api/leaderboard', { mode: 'cors' }],
    ['/api/leaderboard', { mode: 'navigate' }],
    ['/healthz', { mode: 'navigate' }],
    ['/ws', { mode: 'websocket' }],
    ['/', { mode: 'cors' }],
    ['/share.png', { mode: 'no-cors' }],
    ['/sw.js', { mode: 'same-origin' }],
    ['https://other.example/assets/index-a.js', { mode: 'cors' }],
    ['/', { mode: 'navigate', method: 'POST' }],
  ] as [string, Hit][]) assert.equal(await w.ask(path, hit), null, `${hit.method ?? 'GET'} ${path} (${hit.mode})`);
});

test('서비스 워커: 들어서면 옛 형식의 저장소만 지우고, 꺼 둔 배포(OFF)는 모두 지우고 물러난다', async () => {
  const w = worker(await filled('a'), never);
  await w.activate();
  assert.deepEqual([w.deleted, w.unregistered()], [['page-old'], 0]);

  assert.match(SW, /^const OFF = false;/m, '평소에는 켜 둔다');
  const off = worker(await filled('a'), never, SW.replace(/^const OFF = false;/m, 'const OFF = true;'));
  await off.activate();
  assert.deepEqual([off.deleted.sort(), off.unregistered()], [[PAGE_CACHE, 'page-old'].sort(), 1]);
  assert.equal(await off.ask('/'), null, '아무것도 가로채지 않는다');
  assert.equal(await off.ask('/assets/index-a.js', { mode: 'cors' }), null);
});
