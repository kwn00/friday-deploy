/**
 * 픽셀 글꼴(src/fonts)을 확인한다: 게임 문구의 글자가 모두 들어 있는지, 크기를 격자에 맞게 쓰는지, 라이선스가 함께 있는지.
 * 글자가 빠졌다고 나오면 tools/subset-font.py 의 설명대로 다시 굽는다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { fontChars, gameText } from '../tools/game-text';

const read = (path: string): Buffer => readFileSync(new URL(path, import.meta.url));
const CSS = (read('./style.css').toString() + read('./windows.css').toString()).replace(/\/\*[\s\S]*?\*\//g, '');
const REGULAR = read('./fonts/friday-pixel.woff2');
const BOLD = read('./fonts/friday-pixel-bold.woff2');

/** 기기의 이모지 글꼴에 맡기는 기호: 이모지 표시(U+FE0F) 없이 쓰고 있고 갈무리에도 없다 */
const DEVICE = ['⏱', '⏸', '🗺'];

/** woff2 를 풀어 표들을 꺼낸다 (cmap 과 name 은 모양을 바꾸지 않고 들어 있다. https://www.w3.org/TR/WOFF2/) */
function tablesOf(file: Buffer): Map<string, Buffer> {
  assert.equal(file.toString('latin1', 0, 4), 'wOF2');
  let at = 48;
  const varint = (): number => {
    for (let v = 0; ; ) {
      const b = file[at++]!;
      v = v * 128 + (b & 127);
      if (!(b & 128)) return v;
    }
  };
  // 자주 쓰는 표는 이름 대신 번호로 적는다: 여기서 보는 것만
  const known: Record<number, string> = { 0: 'cmap', 5: 'name', 10: 'glyf', 11: 'loca' };
  const list: [string, number][] = [];
  for (let n = file.readUInt16BE(12); n > 0; n--) {
    const flags = file[at++]!;
    const id = flags & 63;
    let tag = known[id] ?? `#${id}`;
    if (id === 63) tag = file.toString('latin1', at, (at += 4));
    const size = varint();
    const plain = tag === 'glyf' || tag === 'loca' ? flags >> 6 === 3 : flags >> 6 === 0;
    list.push([tag, plain ? size : varint()]);
  }
  const data = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  let from = 0;
  return new Map(list.map(([tag, size]) => [tag, data.subarray(from, (from += size))]));
}

/** 글꼴에 있는 글자들 (cmap 의 형식 4: 한 칸짜리 글자는 모두 여기에 있다) */
function charsOf(file: Buffer): Set<string> {
  const cmap = tablesOf(file).get('cmap')!;
  const out = new Set<string>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const t = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4));
    if (t.readUInt16BE(0) !== 4) continue;
    const segs = t.readUInt16BE(6) / 2;
    const at = (part: number, s: number): number => 14 + part * segs * 2 + (part ? 2 : 0) + s * 2;
    for (let s = 0; s < segs; s++) {
      const [end, start, delta, range] = [0, 1, 2, 3].map((p) => t.readUInt16BE(at(p, s))) as [number, number, number, number];
      for (let c = start; c <= end && c < 0xffff; c++) {
        const glyph = range ? t.readUInt16BE(at(3, s) + range + (c - start) * 2) : (c + delta) & 0xffff;
        if (glyph) out.add(String.fromCharCode(c));
      }
    }
  }
  return out;
}

test('글꼴: 게임 문구의 모든 글자가 보통체와 굵은체에 있다', () => {
  const need = fontChars().filter((c) => !DEVICE.includes(c));
  assert.ok(need.length > 500 && need.includes('배') && need.includes('✕') && need.includes('▶'), '글자를 모으지 못했다');
  for (const [name, file] of [['보통체', REGULAR], ['굵은체', BOLD]] as const) {
    const has = charsOf(file);
    const lost = need.filter((c) => !has.has(c));
    assert.deepEqual(lost, [], `${name}에 없는 글자: 다시 굽는다 (tools/subset-font.py). 이모지면 뒤에 U+FE0F 를 붙인다`);
  }
  // 주석은 세지 않고, 이모지는 기기의 글꼴에 맡긴다
  assert.deepEqual(fontChars('☕ 커피 ❤️ ▶'), ['▶', '커', '피']);
  assert.ok(gameText().includes('방 코드') && !gameText().includes('라이선스는 /fonts'));
});

test('글꼴: 닉네임에 쓰는 한글 2,350자와 첫소리 낱자가 보통체에 있고, 없는 글자가 낱자로 풀리지 않는다', () => {
  const has = charsOf(REGULAR);
  let hangul = 0;
  for (const c of has) if (c >= '가' && c <= '힣') hangul++;
  assert.ok(hangul >= 2350, `한글 ${hangul}자`);
  // 서버의 sanitizeName 이 NFKC 로 고친 'ㅋㅋ'
  for (const c of 'ㅋㅎㅇㅅ'.normalize('NFKC')) assert.ok(has.has(c), `U+${c.charCodeAt(0).toString(16)}`);
  // 가운뎃소리·끝소리 낱자까지 있으면 브라우저가 글꼴에 없는 '뷁' 을 ㅂㅞㄹㄱ 으로 풀어 그린다
  assert.ok(!has.has('뷁'));
  for (let c = 0x1160; c < 0x1200; c++) assert.ok(!has.has(String.fromCharCode(c)), `U+${c.toString(16)}`);
});

test('글꼴: 라이선스 전문과 저작권 표시가 함께 나가고, 고친 글꼴에 예약된 이름(Galmuri)을 쓰지 않는다', () => {
  const ofl = read('../public/fonts/OFL.txt').toString();
  assert.match(ofl, /Copyright \(c\) 2019–2025 Lee Minseo/);
  assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(ofl, /THE FONT SOFTWARE IS PROVIDED "AS IS"/);
  for (const file of [REGULAR, BOLD]) {
    const name = tablesOf(file).get('name')!;
    const text = (id: number): string[] => {
      const out: string[] = [];
      for (let i = 0; i < name.readUInt16BE(2); i++) {
        const r = 6 + i * 12;
        if (name.readUInt16BE(r + 6) !== id) continue;
        const from = name.readUInt16BE(4) + name.readUInt16BE(r + 10);
        out.push(Buffer.from(name.subarray(from, from + name.readUInt16BE(r + 8))).swap16().toString('utf16le'));
      }
      return out;
    };
    assert.match(text(0).join(), /Lee Minseo/);
    assert.match(text(13).join(), /SIL Open Font License/);
    for (const id of [1, 4, 6, 16]) for (const t of text(id)) assert.doesNotMatch(t, /galmuri/i);
    assert.deepEqual(text(1), ['Friday Pixel']);
  }
});

test('글꼴: 게임 코드를 받은 뒤에 받고(:root.pixel), 화면을 막지 않으며(swap), 캔버스도 같은 순서의 글꼴을 쓴다', () => {
  const faces = [...CSS.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
  assert.equal(faces.length, 2);
  for (const f of faces) assert.match(f, /font-display: swap/);
  // html 에 preload 로 적으면 서비스 워커가 글꼴까지 있어야 저장본을 쓴다 (saved-page.ts 의 assetsOf)
  assert.doesNotMatch(read('../index.html').toString(), /woff2|as="font"/);
  const device = /--font-device: ([^;]+);/.exec(CSS)![1]!;
  assert.deepEqual([...CSS.matchAll(/--font: ([^;]+);/g)].map((m) => m[1]), ['var(--font-device)', "'Friday Pixel', var(--font-device)"]);
  assert.match(CSS, /:root\.pixel \{\s*--font: 'Friday Pixel'/);
  assert.match(read('./main.ts').toString(), /document\.documentElement\.classList\.add\('pixel'\)/);
  assert.equal(/const UI_FONT = "([^"]+)"/.exec(read('./sprites.ts').toString())?.[1], `'Friday Pixel', ${device}`);
  assert.match(read('./render.ts').toString(), /document\.fonts\.addEventListener\('loadingdone', \(\) => this\.nameSprites\.clear\(\)\)/);
});

test('글꼴: 글자 크기는 12 의 배수만 쓴다 (그 사이의 크기는 픽셀이 뭉개진다)', () => {
  /** 이모지만 그리는 칸: 픽셀 글꼴이 아니므로 자리에 맞는 크기를 쓴다 */
  const icon = /__icon$|^\.version--left$|^\.stagetab$/;
  assert.match(CSS, /--fs: 12px;/);
  let seen = 0;
  for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const size = /font-size:\s*([^;]+);/.exec(m[2]!)?.[1];
    if (!size) continue;
    seen++;
    const sels = m[1]!.split(',').map((s) => s.trim());
    if (sels.every((s) => icon.test(s)) && !(sels.includes('.stagetab') && size === '12px')) continue;
    assert.ok(size === 'var(--fs)' || (/^\d+px$/.test(size) && parseInt(size, 10) % 12 === 0), `${sels.join(', ')}: ${size}`);
  }
  assert.ok(seen > 60);
});
