/**
 * 첫 화면 저장해 두기: 잠든 서버가 깨는 동안(1분쯤)에도 두 번째 방문부터 화면이 바로 뜨게, 첫 화면(index.html)과 그것이 쓰는
 * JS·CSS 를 브라우저의 Cache Storage 에 한 벌 둔다. 꺼내 보여 주는 것은 서비스 워커(public/sw.js)다.
 *
 * 저장하는 쪽을 서비스 워커가 아니라 화면에 둔 까닭: 서버가 깨기를 1분 넘게 기다려야 할 때가 있는데 서비스 워커는 그 사이에
 * 브라우저가 멈출 수 있다. 화면은 보고 있는 동안 살아 있고, 지금 떠 있는 것이 어느 버전인지도 안다.
 *
 * 지키는 것:
 * - 저장본의 첫 화면과 JS·CSS 는 언제나 짝이 맞는다: 새 JS·CSS 를 다 넣은 뒤에 첫 화면을 바꾼다 (중간에 끊겨도 옛 한 벌이 남는다)
 * - 우리 화면이 아닌 것(잠든 서버의 임시 화면, 429, 5xx)은 저장하지 않는다
 * - 저장할 줄 모르던 버전(1.0.1)으로 되돌린 화면도 저장하지 않는다 (canKeep)
 * - 옛 버전의 파일은 지운다: 늘 한 벌, 막 바뀐 직후에만 두 벌
 * - 글꼴은 있으면 좋은 것일 뿐이다: 맨 나중에 담고, 받지 못해도 첫 화면은 저장된다. 첫 화면(html)은 글꼴을 가리키지 않으므로
 *   assetsOf 에도 들어가지 않는다 (들어가면 글꼴 하나가 없다고 서비스 워커가 저장본 전체를 쓰지 않는다)
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 언제 부를지는 app.ts 가 정한다.
 */

/** 저장소 이름 (public/sw.js 의 CACHE 와 같아야 한다) */
export const PAGE_CACHE = 'page-v1';

/** Cache 에서 쓰는 것만 */
export interface PageStore {
  match(path: string, opts?: { ignoreVary?: boolean }): Promise<Response | undefined>;
  put(path: string, res: Response): Promise<void>;
  delete(path: string): Promise<boolean>;
  keys(): Promise<readonly { url: string }[]>;
}

export interface PageIO {
  fetch(path: string, init?: { cache?: 'no-cache' }): Promise<Response>;
  open(): Promise<PageStore>;
}

/** 첫 화면이 쓰는 /assets/ 파일들 */
export function assetsOf(html: string): string[] {
  return [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map((m) => m[1]!))];
}

/** CSS 가 쓰는 글꼴들. 빌드하면 이름에 해시가 붙는다 */
export function fontsOf(css: string): string[] {
  return [...new Set([...css.matchAll(/url\(["']?(\/assets\/[^)"'?#]+\.woff2)["']?\)/g)].map((m) => m[1]!))];
}

/** 빌드한 우리 첫 화면인지. 게임 이름처럼 바뀔 수 있는 글자로 가리지 않는다 (바꾼 날 새 화면을 남의 것으로 볼 수 있다) */
export function isOurPage(html: string): boolean {
  return html.includes('id="screen-title"') && assetsOf(html).some((a) => a.endsWith('.js'));
}

/**
 * 첫 화면을 저장해 두는 버전의 화면인지. 1.0.1 로 되돌리면 서버의 화면은 저장본을 지울 줄 모르는 옛 화면이다: 그것을 저장해 두면
 * 다음 배포 뒤에 서버가 느린 동안 그 저장본에서 빠져나오지 못한다. 앱 설치 정보(manifest)와 저장 기능은 같은 버전에 들어갔다
 */
export const canKeep = (html: string): boolean => html.includes('rel="manifest"');

/** same: 서버의 화면이 지금 떠 있는 것과 같다, new: 새 버전이 있다, away: 서버가 아직 답하지 못한다 (잠듦, 끊김, 요청이 많음) */
export type Freshness = 'same' | 'new' | 'away';

/**
 * 서버의 첫 화면을 받아 저장본을 맞추고, 지금 떠 있는 화면(running: 그것이 쓰는 /assets/ 파일들)과 견준다.
 * 바뀌지 않았으면 서버는 304 로 짧게 답하고, JS·CSS 는 브라우저가 이미 받아 둔 것을 쓴다 (다시 내려받지 않는다).
 */
export async function syncPage(io: PageIO, running: readonly string[]): Promise<Freshness> {
  let res: Response;
  let html: string;
  try {
    res = await io.fetch('/', { cache: 'no-cache' });
    // 다른 주소로 옮겨 온 답은 저장해도 첫 화면으로 쓸 수 없다 (브라우저가 막는다)
    if (!res.ok || res.redirected || !isType(res, 'text/html')) return 'away';
    html = await res.clone().text();
  } catch {
    return 'away';
  }
  if (!isOurPage(html)) return 'away';
  const list = assetsOf(html);
  try {
    if (canKeep(html)) await keep(io, res, html, list);
    else await (await io.open()).delete('/');
  } catch {
    /* 저장 공간이 없거나, 막혀 있거나, 받다가 끊겼다: 전에 저장한 한 벌이 그대로 남아 있다 */
  }
  return running.every((a) => list.includes(a)) ? 'same' : 'new';
}

/**
 * 새로고침하기 전에: 저장본의 첫 화면이 지금 떠 있는 것(running)과 같은 버전이면 지운다. 새 화면을 저장하지 못했을 때(저장 공간이 없거나
 * 받다가 끊겼다) 서버가 느리면 새로고침해도 같은 옛 화면이 다시 뜨기 때문이다. 이미 새것이면 둔다: 서버가 다시 잠들었어도 바로 뜬다
 */
export async function dropStale(store: PageStore, running: readonly string[]): Promise<void> {
  const html = await (await store.match('/', { ignoreVary: true }))?.text();
  if (html !== undefined && assetsOf(html).some((a) => a.endsWith('.js') && running.includes(a))) await store.delete('/');
}

async function keep(io: PageIO, res: Response, html: string, list: readonly string[]): Promise<void> {
  const store = await io.open();
  const before = (await (await store.match('/', { ignoreVary: true }))?.text()) ?? '';
  for (const a of list) {
    if (await store.match(a, { ignoreVary: true })) continue;
    const file = await io.fetch(a);
    // 없는 파일 대신 온 오류나 다른 화면(HTML)을 JS·CSS 자리에 넣지 않는다
    if (!file.ok || isType(file, 'text/html') || isType(file, 'application/json')) throw new Error(`cannot keep ${a}`);
    await store.put(a, file);
  }
  if (html !== before) await store.put('/', res);
  // 막 바뀌었으면 바로 앞 버전의 파일은 한 번 더 둔다: 다른 탭이 옛 첫 화면을 받아 놓고 아직 JS 를 읽는 중일 수 있다 (다음 확인 때 지운다)
  const wanted = new Set(['/', ...list, ...(html === before ? [] : assetsOf(before))]);
  for (const a of [...wanted]) if (a.endsWith('.css')) for (const f of fontsOf((await (await store.match(a, { ignoreVary: true }))?.text()) ?? '')) wanted.add(f);
  for (const { url } of await store.keys()) {
    const path = new URL(url).pathname;
    if (!wanted.has(path)) await store.delete(path);
  }
  // 글꼴: 화면이 이미 받아 둔 것이라 다시 내려받지 않는다 (이름의 해시가 같으면 브라우저가 가진 것을 준다)
  for (const f of wanted) {
    if (!f.endsWith('.woff2') || (await store.match(f, { ignoreVary: true }))) continue;
    const file = await io.fetch(f);
    if (file.ok && isType(file, 'font/')) await store.put(f, file);
  }
}

const isType = (res: Response, type: string): boolean => (res.headers.get('content-type') ?? '').startsWith(type);
