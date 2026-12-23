/** 링크 미리보기(og:), 앱 매니페스트와 아이콘, 빌드한 화면 파일을 확인한다 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { build } from 'vite';
import { assetsOf, fontsOf, isOurPage } from './saved-page';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const pub = (name: string): Buffer => readFileSync(path.join(ROOT, 'public', name));
/** PNG 의 [폭, 높이] */
const size = (name: string): [number, number] => {
  const b = pub(name);
  assert.equal(b.subarray(1, 4).toString('latin1'), 'PNG', name);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

test('앱 매니페스트: 이름·시작 주소·아이콘(192, 512, maskable)이 있고, 화면 방향은 고정하지 않는다', () => {
  const m = JSON.parse(pub('manifest.webmanifest').toString()) as { name: string; short_name: string; start_url: string; display: string; icons: { src: string; sizes: string; purpose?: string }[] } & Record<string, unknown>;
  assert.equal(m.name, 'FRIDAY DEPLOY');
  assert.ok(m.short_name.length <= 12, '홈 화면에서 잘리지 않는 길이');
  assert.deepEqual([m.start_url, m.display, m.orientation], ['/', 'standalone', undefined]);
  for (const i of m.icons) assert.equal(size(i.src.slice(1)).join('x'), i.sizes, i.src);
  assert.deepEqual(m.icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`), ['192x192 any', '512x512 any', '512x512 maskable']);
  assert.deepEqual(size('apple-touch-icon.png'), [180, 180]);
});

test('링크 미리보기: 그림은 1200×630 이고 작다. 게임을 여는 브라우저가 받게 되는 자리에는 쓰지 않는다', () => {
  assert.deepEqual(size('share.png'), [1200, 630]);
  assert.ok(pub('share.png').length < 300 * 1024);
  const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal([...html.matchAll(/share\.png/g)].length, 1, 'og:image 한 곳에만');
  assert.ok(!readFileSync(path.join(ROOT, 'src/style.css'), 'utf8').includes('share.png'));
});

test('빌드: 서비스 워커가 알아보는 첫 화면이고, 미리보기 주소는 전체 주소이며, 압축본의 내용이 원본과 같다', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'friday-build-'));
  try {
    await build({ root: ROOT, logLevel: 'silent', build: { outDir: dir, emptyOutDir: true } });
    const html = readFileSync(path.join(dir, 'index.html'), 'utf8');
    // 여기서 걸리면 큰일이다: 서비스 워커가 새 화면을 남의 것으로 보고 옛 저장본만 보여 준다 (public/sw.js 의 isOurPage)
    assert.ok(isOurPage(html));
    const list = assetsOf(html);
    const fonts = list.filter((a) => a.endsWith('.css')).flatMap((a) => fontsOf(readFileSync(path.join(dir, a), 'utf8')));
    assert.equal(fonts.length, 2, '보통체와 굵은체');
    assert.ok(statSync(path.join(dir, 'fonts/OFL.txt')).size > 4000, '글꼴의 라이선스가 함께 나간다');
    assert.deepEqual(readdirSync(path.join(dir, 'assets')).filter((f) => !/\.(br|gz)$/.test(f)).sort(), [...list, ...fonts].map((a) => path.basename(a)).sort(), '첫 화면과 그 CSS 가 가리키는 것이 전부다 (저장본에 빠지는 파일이 없다)');
    const meta = (p: string): string | undefined => new RegExp(`<meta (?:property|name)="${p}" content="([^"]*)"`).exec(html)?.[1];
    assert.match(meta('og:url') ?? '', /^https:\/\/[^/]+\/$/);
    assert.equal(meta('og:image'), `${meta('og:url')}share.png`);
    for (const p of ['og:title', 'og:description', 'twitter:card']) assert.ok(meta(p), p);
    assert.ok(!html.includes('%PUBLIC_URL%'));
    let packed = 0;
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      const un = f.endsWith('.br') ? brotliDecompressSync : f.endsWith('.gz') ? gunzipSync : null;
      if (!un) continue;
      packed++;
      const raw = readFileSync(path.join(dir, f.slice(0, -3)));
      assert.ok(un(readFileSync(path.join(dir, f))).equals(raw), f);
      assert.ok(statSync(path.join(dir, f)).size < raw.length, f);
    }
    for (const f of ['index.html', 'sw.js', ...list]) for (const ext of ['br', 'gz']) assert.ok(statSync(path.join(dir, `${f}.${ext}`)).isFile());
    assert.ok(packed >= 8);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
