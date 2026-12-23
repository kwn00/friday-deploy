/**
 * style.css 의 몇 가지 자리 계산을 확인한다 (실제 화면 확인은 Playwright 로 한다. 이것은 숫자를 바꿀 때 놓치지 않게 하는 것).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHARACTERS, CHARACTER_IDS, STAGES, STAGE_IDS } from '@friday-deploy/shared';
import { ALL_THEMES } from './themes';

const CSS = readFileSync(new URL('./style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** 1.2.0 의 새 창들 (상자, 결정, 회고, 설정) */
const WINDOWS = readFileSync(new URL('./windows.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * 맨 위(top-level) 또는 head 로 시작하는 @media 블록들 안의 규칙들: 선택자 → 선언들
 * (같은 head 의 블록이 여럿이면 모두 합친다. 같은 선택자가 여럿이면 뒤의 것이 덮는다)
 */
function rules(head?: string, css = CSS): Map<string, Record<string, string>> {
  let body = css;
  if (head) {
    const blocks: string[] = [];
    for (let start = css.indexOf(`${head} {`); start >= 0; start = css.indexOf(`${head} {`, start + 1)) {
      let depth = 0;
      let end = start;
      for (let i = css.indexOf('{', start); i < css.length; i++) {
        if (css[i] === '{') depth++;
        else if (css[i] === '}' && --depth === 0) {
          end = i;
          break;
        }
      }
      blocks.push(css.slice(css.indexOf('{', start) + 1, end));
    }
    assert.ok(blocks.length > 0, `style.css 에 ${head} 가 없다`);
    body = blocks.join('\n');
  } else {
    // 맨 위 규칙만: @media 블록을 지운다
    body = body.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  }
  const out = new Map<string, Record<string, string>>();
  for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: Record<string, string> = {};
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':');
      if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    for (const sel of m[1]!.split(',').map((s) => s.trim())) out.set(sel, { ...out.get(sel), ...decls });
  }
  return out;
}

const px = (v: string | undefined, what: string): number => {
  const m = /^(-?[\d.]+)px$/.exec(v ?? '');
  assert.ok(m, `${what}: px 값이 아니다 (${v})`);
  return Number(m[1]);
};

/** 줄 높이: 픽셀 글꼴이 또렷하게 px 로 적은 곳이 많다. 숫자만 적었으면 글자 크기의 배수 */
const line = (v: string | undefined, font: number, what: string): number => (/^[\d.]+$/.test(v ?? '') ? Number(v) * font : px(v, what));

const LOW_LANDSCAPE = '@media (orientation: landscape) and (max-height: 480px)';
/** 세로가 모자란 화면의 타이틀과 대기실 (style.css 의 "세로가 모자란 화면"). 모두 함께 쓰는 것 · 세로 · 짧은 세로 · 가로 · 가로로 든 휴대폰 */
const SHORT = '@media (max-height: 799px)';
const SHORT_PORTRAIT = '@media (orientation: portrait) and (max-height: 799px), (max-width: 479px) and (max-height: 799px)';
const TINY_PORTRAIT = '@media (orientation: portrait) and (max-height: 620px), (max-width: 479px) and (max-height: 620px)';
const SHORT_LANDSCAPE = '@media (orientation: landscape) and (min-width: 480px) and (max-height: 799px)';
const PHONE_LANDSCAPE = '@media (orientation: landscape) and (min-width: 480px) and (max-height: 480px)';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const TITLE = HTML.slice(HTML.indexOf('id="screen-title"'), HTML.indexOf('id="screen-lobby"'));
const LOBBY = HTML.slice(HTML.indexOf('id="screen-lobby"'), HTML.indexOf('id="screen-levelup"'));

test('화면: 세로가 모자란 화면에서는 구석 버튼(버전·소리)이 떠 있지 않고 패널의 맨 아래 줄에 들어간다 (다른 버튼을 덮지 않게)', () => {
  // 떠 있으면(position: fixed) 화면보다 긴 패널이 그 밑으로 지나가, '업적'·'참가' 모서리를 누르면 새 소식이 열렸다
  const foot = TITLE.slice(TITLE.indexOf('class="title__foot"'));
  for (const id of ['btn-sound', 'btn-version', 'status-text']) assert.ok(foot.includes(`id="${id}"`), `${id} 는 맨 아래 줄(.title__foot) 안에`);
  assert.ok(!/class="(btn|join)\b/.test(foot), '맨 아래 줄 뒤에 다른 버튼이 없다');
  // 앱으로 설치 버튼은 조작 안내의 자리를 쓴다: 줄이 늘지 않고, 상태 문구가 뜨면 비켜 준다
  assert.match(foot, /<button id="btn-install" class="install hidden"/);
  assert.equal(rules().get('.install:not(.hidden) ~ .hint')?.display, 'none');
  assert.equal(rules().get('.install:has(~ .status:not(:empty))')?.display, 'none');
  assert.ok(px(rules().get('.install')?.['min-height'], '.install min-height') >= 44);
  const top = rules();
  assert.equal(top.get('.version')?.position, 'fixed', '세로가 넉넉한 화면은 화면 구석에');
  assert.ok(px(top.get('.version')?.['min-height'], '.version min-height') >= 44 && px(top.get('.version')?.['min-width'], '.version min-width') >= 44, '손가락 크기(44px) 이상');
  const short = rules(SHORT);
  assert.equal(short.get('.title__foot .version')?.position, 'static');
  assert.equal(short.get('.title__foot')?.display, 'grid');
  // 그 뒤에 .version 을 다시 띄우는 화면 크기가 없다
  assert.equal([...CSS.matchAll(/\.version\b[^{}]*\{[^{}]*position:\s*(?:fixed|absolute)/g)].length, 1);
});

test('화면: 결과 화면의 버튼은 공유가 있어도 줄이 늘지 않는다. 낮은 가로 화면은 보이는 것(3~4개)을 모두 한 줄에 놓는다', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const over = html.slice(html.indexOf('id="screen-over"'), html.indexOf('</section>', html.indexOf('id="screen-over"')));
  assert.match(over, /class="panel panel--over"/, '결과 화면 패널에 panel--over');
  // 순서대로: 다시 하기가 맨 앞이라 뒤의 버튼이 늘어도 밀리지 않는다
  const at = ['btn-retry', 'btn-result-board', 'btn-share', 'btn-home'].map((id) => over.indexOf(`id="${id}"`));
  assert.ok(at.every((i) => i > 0) && [...at].sort((a, b) => a - b).join() === at.join(), at.join());
  // 세로 화면: 다시 하기는 한 줄 전체, 나머지는 한 줄에 둘씩
  const top = rules();
  assert.deepEqual([top.get('.panel--over .buttons')?.display, top.get('.panel--over .buttons')?.['flex-wrap']], ['flex', 'wrap']);
  assert.equal(top.get('.panel--over .btn')?.flex, '1 1 calc(50% - 4px)');
  assert.equal(top.get('.panel--over .btn--primary')?.['flex-basis'], '100%');
  const low = rules(LOW_LANDSCAPE).get('.panel--over .buttons');
  assert.ok(px(rules(LOW_LANDSCAPE).get('.panel--over .btn')?.['min-height'], '.panel--over .btn') >= 44);
  assert.ok(low, '.panel--over .buttons 규칙이 없다');
  // 칸 수를 정하지 않고(none) 보이는 버튼 수만큼 칸을 만든다: 순위에 오르지 않아 3개일 때 빈 칸이 생기지 않게
  assert.equal(low.display, 'grid');
  assert.equal(low['grid-template-columns'], 'none');
  assert.equal(low['grid-auto-flow'], 'column');
  assert.equal(low['grid-auto-columns'], 'minmax(0, 1fr)');
});

test('화면: 메뉴의 계속하기는 가진 아이템 목록보다 앞에 있고, 목록만 따로 스크롤된다 (Tab 으로 고를 수 있다)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const pause = html.slice(html.indexOf('id="screen-pause"'), html.indexOf('id="screen-over"'));
  assert.match(pause, /class="panel panel--menu panel--pause"/);
  const at = (id: string): number => {
    const i = pause.indexOf(`id="${id}"`);
    assert.ok(i >= 0, id);
    return i;
  };
  // 목록이 길어도 계속하기가 밀려 내려가지 않게 목록보다 앞에 둔다 (세로 화면은 위에서 아래로 이 순서)
  for (const id of ['pause-items', 'btn-minimap', 'btn-settings', 'btn-quit']) assert.ok(at('btn-resume') < at(id), id);
  assert.match(pause, /id="pause-items"[^>]*tabindex="0"/, '목록은 키보드로 스크롤할 수 있게 Tab 이 멈춘다');

  const top = rules();
  assert.equal(top.get('.panel.panel--pause')?.['max-height'], '100%', '패널이 화면 높이를 넘지 않는다');
  assert.equal(top.get('.pause__body')?.['min-height'], '0');
  assert.equal(top.get('.items')?.['overflow-y'], 'auto');
  assert.equal(top.get('.items')?.['min-height'], '0');
  // 버튼은 어느 배치에서도 손가락 크기(44px) 이상
  for (const [where, r] of [
    ['세로', top],
    ['넓은 화면', rules('@media (min-width: 768px)')],
    ['낮은 가로', rules(LOW_LANDSCAPE)],
  ] as const) {
    assert.ok(px(r.get('.pause__tools .btn')?.['min-height'], `${where} .pause__tools .btn`) >= 44, where);
  }
});

test('화면: 시작 무기는 타이틀의 닉네임 아래와 대기실에 네이티브 radio 묶음(fieldset·legend)으로 있다', () => {
  const at = (id: string): number => {
    const i = TITLE.indexOf(`id="${id}"`);
    assert.ok(i >= 0, id);
    return i;
  };
  // 닉네임 칸 아래, 시작 버튼 위
  assert.ok(at('name-input') < at('starter-title') && at('starter-title') < at('btn-solo'));
  assert.match(TITLE, /<fieldset id="starter-title" class="starter">\s*<legend class="starter__legend">/);
  assert.match(LOBBY, /<fieldset id="starter-lobby" class="starter starter--lobby">\s*<legend class="starter__legend">/);
  assert.ok(LOBBY.indexOf('id="starter-lobby"') < LOBBY.indexOf('id="btn-start"'), '시작 버튼보다 위');
});

test('화면: 시작 무기 타일은 어느 배치에서도 손가락 크기(44px) 이상이고, 320px 에서 넘치지 않게 네 칸이 줄어든다', () => {
  const top = rules();
  // fieldset 은 기본으로 내용보다 좁아지지 않는다: min-width 0 이어야 320px 패널 안에 들어간다
  assert.equal(top.get('.starter')?.['min-width'], '0');
  assert.equal(top.get('.starter__tiles')?.['grid-template-columns'], 'repeat(4, minmax(0, 1fr))');
  assert.equal(top.get('.starter__tile')?.['min-width'], '0');
  assert.ok(px(top.get('.starter__tile')?.['min-height'], '.starter__tile min-height') >= 44);
  for (const head of ['@media (min-width: 768px)', LOW_LANDSCAPE]) {
    const mh = rules(head).get('.starter__tile')?.['min-height'];
    if (mh) assert.ok(px(mh, `${head} .starter__tile`) >= 44, head);
  }
  // radio 는 숨기지 않고(display:none 이면 방향키·화면 낭독기가 못 쓴다) 투명하게 타일 전체를 덮는다
  const radio = top.get('.starter__radio')!;
  assert.deepEqual([radio.position, radio.inset, radio.opacity], ['absolute', '0', '0']);
  assert.notEqual(radio.display, 'none');
});

test('화면: 낮은 가로 화면은 타이틀과 대기실을 두 칸으로 나누고, 누르는 것은 모두 44px 이상이다', () => {
  const land = rules(SHORT_LANDSCAPE);
  const phone = rules(PHONE_LANDSCAPE);
  for (const p of ['.panel--title', '.panel--lobby']) {
    assert.equal(land.get(p)?.display, 'grid', p);
    assert.ok(px(land.get(p)?.['--row'], `${p} --row`) >= 44 && px(phone.get(p)?.['--row'], `${p} --row (휴대폰)`) >= 44, p);
  }
  for (const sel of ['.panel--title .btn', '.panel--title .field input', '.panel--title .join input', '.panel--title .starter__tile', '.panel--lobby .btn', '.panel--lobby .starter__tile'])
    assert.equal(land.get(sel)?.['min-height'], 'var(--row)', sel);
  // 같은 줄에 놓인 것끼리 겹치지 않는다 (칸을 직접 정하므로, 하나를 더하거나 옮기면 자리를 확인한다)
  const cells = ['.picks__desc', '#starter-title', '#btn-solo', '#char-title', '#btn-create', '#stage-title', '.panel--title .join', '.buttons__pair'].map((s) => land.get(s)?.['grid-area']);
  assert.deepEqual(cells, ['4 / 2', '5 / 2', '6 / 1', '6 / 2', '7 / 1', '7 / 2', '8 / 1', '8 / 2']);
  assert.equal(land.get('.title__foot')?.['grid-row'], '9');
  // 대기실의 시작 버튼은 오른쪽 칸에 있고, 왼쪽의 사람 목록이 길어지면 마지막 줄(1fr)만 늘어난다: 4명이 다 들어와도 시작 버튼이 밀려 내려가지 않게
  assert.equal(land.get('.panel--lobby')?.['grid-template-rows'], 'repeat(7, auto) minmax(0, 1fr)');
  assert.equal(land.get('.panel--lobby .players')?.['grid-area'], '5 / 1 / 9');
  assert.equal(land.get('.lobby__go')?.['grid-area'], '7 / 2');
  assert.match(LOBBY, /<div class="buttons lobby__go">\s*<button id="btn-start"/);
});

test('화면: 세로가 모자란 화면의 타이틀은 360×640 과 568×320 에 스크롤 없이 들어가는 높이다 (줄을 더하면 여기서 걸린다)', () => {
  // 패널 바로 아래의 줄들. 하나를 더했으면 아래 셈에도 넣고, 실제 화면(Playwright)에서도 잰다
  const panel = TITLE.slice(TITLE.indexOf('<div class="panel panel--title">'));
  const kids = [...panel.matchAll(/^ {8}<(?!\/|!--)[a-z0-9]+[^>]*?(?:class|id)="([^" ]+)/gm)].map((m) => m[1]);
  assert.deepEqual(kids, ['prompt', 'title-text', 'tagline-text', 'setup', 'picks', 'pick-desc', 'buttons', 'join', 'title__foot']);

  const top = rules();
  const text = line(top.get('body')?.['line-height'], px(top.get(':root')?.['--fs'], '--fs'), 'body');
  const border = 2 * 2 * px(top.get(':root')?.['--px'], '--px');
  const small = px(top.get('.picks__desc')?.['line-height'], '.picks__desc');
  // 캐릭터·스테이지 타일: 테두리와 안쪽 여백, 아이콘 한 줄, 사이, 이름 한 줄
  const tile = Math.max(44, 4 + 2 * 4 + px(top.get('.starter--stage .starter__icon')?.['font-size'], '아이콘') + 2 + px(top.get('.starter--stage .starter__name')?.['line-height'], '이름'));
  // 로고의 줄 높이는 글꼴의 키(14/12)다
  assert.equal(top.get('.logo')?.['line-height'], 'calc(14em / 12)');
  const logo = (size: string | undefined): number => (px(size, '로고') * 14) / 12;

  const pt = rules(SHORT_PORTRAIT);
  const mb = (sel: string): number => px(pt.get(sel)?.['margin-bottom'], `${sel} margin-bottom`);
  const gap = px(pt.get('.panel--title .buttons')?.gap, '.panel--title .buttons gap');
  const row = px(pt.get('.panel--title .btn')?.['min-height'], '.panel--title .btn');
  const solo = px(pt.get('#btn-solo')?.['min-height'], '#btn-solo');
  assert.ok(row >= 44 && solo >= 44);
  const portrait =
    2 * 8 + border + (8 + 2) + // 화면과 패널의 둘레
    text + (2 * 2 + logo(rules('@media (min-width: 360px)').get('.logo')?.['font-size'])) + (text + 2 * 8) + // ~/prod, 로고, 문구
    (text + 4 + 44 + mb('.panel--title .field')) + // 닉네임
    (44 + 2 * tile + 3 * mb('.panel--title .starter')) + // 고르기 셋
    (small + mb('.picks__desc')) +
    (solo + 2 * row + 2 * gap) + (px(pt.get('.panel--title .join')?.['margin-top'], '.join margin-top') + row) + 44;
  assert.ok(portrait <= 640 - 16, `360×640: ${portrait.toFixed(1)}px`);

  const ph = rules(PHONE_LANDSCAPE);
  const g = px(ph.get('.panel--title')?.['row-gap'], '.panel--title row-gap');
  const r = px(ph.get('.panel--title')?.['--row'], '--row');
  // 둘레 · 빈 두 줄의 사이 · 로고 · 설명 줄(아래로 4px 겹친다) · 네 줄 · 맨 아래 줄
  const landscape = 2 * 2 + border + 2 * g + logo(ph.get('.panel--title .logo')?.['font-size']) + g + (small - 4) + g + 4 * (r + g) + 44;
  assert.ok(landscape <= 320 - 8, `568×320: ${landscape.toFixed(1)}px`);

  // 짧은 세로 화면의 줄인 크기도 손가락 크기(44px) 이상
  assert.ok(px(rules(TINY_PORTRAIT).get('#btn-solo')?.['min-height'], '#btn-solo (짧은 세로)') >= 44);
  for (const sel of ['.panel--title .join input', '.panel--lobby .btn']) assert.ok(px(pt.get(sel)?.['min-height'], sel) >= 44, sel);
});

test('화면: 레벨업 카드 네 장이 모두 진화 안내 두 줄인 패시브여도 320×568 과 568×320 에 스크롤 없이 들어가는 높이다 (1.1.0)', () => {
  const top = rules();
  const text = line(top.get('body')?.['line-height'], px(top.get(':root')?.['--fs'], '--fs'), 'body');
  const border = 2 * px(top.get(':root')?.['--px'], '--px');
  const pad = (v: string | undefined, what: string): number => px(v?.split(' ')[0], what);
  for (const sel of ['.offer__name', '.offer__desc', '.offer__evo', '.panel__sub']) assert.equal(top.get(sel)?.['font-size'], '12px', sel);
  // 카드: 테두리, 위아래 여백, 이름 줄, 설명 세 줄(320px 에서 가장 긴 패시브), 안내 두 줄, 줄 사이 3개. 폭 때문에 안내가 저마다 한 줄인지는 브라우저로 잰다
  const card = (padding: number, desc: number, evo: number, lines: number): number => border + 2 * padding + text + lines * desc + 2 * evo + 3;
  const btn = px(top.get('.btn')?.['min-height'], '.btn');

  const p = rules('@media (orientation: portrait) and (max-height: 699px), (max-width: 479px) and (max-height: 699px)');
  const lines = (r: Map<string, Record<string, string>>, sel: string): number => px(r.get(sel)?.['line-height'], `${sel} line-height`);
  const title = (r: Map<string, Record<string, string>>): number => lines(r, '.panel--levelup .panel__title');
  const portrait =
    2 * pad(p.get('.panel--levelup')?.padding, '패널 여백') + 2 * border + title(p) + (text + 2 + 6) +
    4 * card(pad(p.get('.panel--levelup .offer')?.padding, '카드 여백'), lines(p, '.panel--levelup .offer__desc'), lines(p, '.panel--levelup .offer__evo'), 3) +
    3 * px(p.get('.panel--levelup .offers')?.gap, '카드 사이') + 4 + btn;
  assert.ok(portrait <= 568 - 24, `320×568: ${portrait.toFixed(1)}px`);
  // 칸 수(무기 3/6 · 패시브 2/6)는 새로고침 버튼과 같은 줄에 (따로 한 줄을 쓰지 않는다)
  assert.equal(p.get('.panel--levelup .slots')?.['grid-row'], p.get('.panel--levelup .reroll')?.['grid-row']);

  const l = rules(LOW_LANDSCAPE);
  const landscape =
    2 * pad(l.get('.panel--levelup')?.padding, '패널 여백') + 2 * border + title(l) + (text + 1 + 4) +
    2 * card(pad(l.get(".offers[data-n='4'] .offer")?.padding, '카드 여백'), lines(l, ".offers[data-n='4'] .offer__desc"), lines(l, ".offers[data-n='4'] .offer__evo"), 3) +
    px(l.get(".offers[data-n='4']")?.['row-gap'], '카드 사이');
  assert.ok(landscape <= 320 - 24, `568×320: ${landscape.toFixed(1)}px`);
});

test('화면: 가로로 든 휴대폰(767px 까지)의 레벨업 창에서 제목과 안내가 왼쪽 위 새로고침 버튼을 비켜 간다 (1.1.0)', () => {
  // 768px 부터는 패널이 넓어 겹치지 않는다. 639px 까지만 비켜 두었을 때 667×375, 740×360 에서 안내의 첫 글자가 가려졌다
  const r = rules('@media (orientation: landscape) and (max-height: 480px) and (max-width: 767px)');
  assert.ok(px(r.get('.panel--levelup .panel__sub')?.['margin-left'], '안내') >= 124);
  assert.ok(px(r.get('.panel--levelup .panel__title')?.padding?.split(' ')[3], '제목') >= 124);
});

test('화면: 캐릭터·스테이지 이름이 320px 폭에서도 타일에 다 들어가고, 이름표가 타일 밑으로 들어가지 않는다', () => {
  const top = rules();
  // 아이콘 위, 이름 아래: 나란히 두면(row) 이름 칸이 좁아져 '스…' 가 된다. 나란히 두는 것은 넓고 높은 화면에서만
  assert.equal(top.get('.starter__tile')?.['flex-direction'], 'column');
  assert.equal(top.get('.starter--stage .starter__tile')?.['flex-direction'], undefined);
  assert.equal([...CSS.matchAll(/flex-direction:\s*row/g)].length, 1);
  assert.equal(rules('@media (min-width: 768px) and (min-height: 800px)').get('.starter--stage .starter__tile')?.['flex-direction'], 'row');
  // 이름표: 가장 긴 '스테이지' 네 글자 (픽셀 글꼴의 한글은 꼭 1em, 기기의 글꼴은 그보다 넓지 않다)
  const em = Number(/^([\d.]+)em$/.exec(top.get('.starter__label')?.width ?? '')?.[1]);
  assert.ok(em >= 4, `이름표 폭 ${em}em`);
  // 폭 320: 화면 둘레 8×2, 패널 테두리 4×2 와 안쪽 여백, 이름표와 사이 8, 타일 사이, 타일 테두리 2×2
  const narrow = rules('@media (max-width: 359px)');
  const side = px(narrow.get('.panel')?.['padding-inline'], '패널 여백');
  const label = em * px(top.get('.starter__label')?.['font-size'], '이름표 글자');
  const gap = px(narrow.get('.starter--stage .starter__tiles')?.gap, '타일 사이');
  assert.equal(top.get('.starter--stage .starter__tile')?.padding, '4px 0');
  const size = px(top.get('.starter--stage .starter__name')?.['font-size'], '이름 글자');
  const room = (n: number): number => (320 - 16 - 8 - 2 * side - label - 8 - gap * (n - 1)) / n - 4;
  const width = (s: string): number => [...s].reduce((w, c) => w + (c === ' ' ? 0.5 : 1), 0) * size;
  for (const id of CHARACTER_IDS) assert.ok(width(CHARACTERS[id].short) <= room(CHARACTER_IDS.length), `${CHARACTERS[id].short}: ${width(CHARACTERS[id].short)} / ${room(CHARACTER_IDS.length).toFixed(1)}px`);
  for (const id of STAGE_IDS) assert.ok(width(STAGES[id].name) <= room(STAGE_IDS.length), STAGES[id].name);
});

test('화면: 잠긴 타일의 여는 방법이 보이는 자리가 어느 화면에나 있고, 화면 낭독기에도 전해진다', () => {
  // 세로가 넉넉하면 고르기마다 제 설명 줄, 모자라면 합친 한 줄, 대기실은 안내 줄
  for (const id of ['starter-title', 'char-title', 'stage-title']) {
    const set = TITLE.slice(TITLE.indexOf(`id="${id}"`), TITLE.indexOf('</fieldset>', TITLE.indexOf(`id="${id}"`)));
    assert.match(set, /<p class="starter__desc" aria-live="polite">/, id);
  }
  assert.match(TITLE, /<p id="pick-desc" class="picks__desc" aria-live="polite">/);
  assert.match(LOBBY, /<p id="lobby-status" class="hint" role="status">/);
  assert.equal(rules().get('.picks__desc')?.display, 'none');
  const short = rules(SHORT);
  assert.equal(short.get('.picks__desc')?.display, 'block');
  assert.equal(short.get('.panel--title .starter__desc')?.display, 'none', '둘이 함께 보이거나 읽히지 않는다');
  // radio 를 disabled 로 두면 눌러도 아무 일이 없다: aria-disabled 로 알리고 고르기만 막는다 (main.ts 의 setBlocked)
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  assert.ok(!/radio\.disabled\s*=/.test(main), 'radio.disabled 를 쓰지 않는다');
});

test('화면: 레벨업 카드는 막 떴을 때 누름을 받지 않고, 선택창과 메뉴는 누르고 있던 이동 키를 잊지 않는다 (main.ts 에 이어 붙인 자리)', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  const body = (name: string): string => main.slice(main.indexOf(`function ${name}(`), main.indexOf('\n}\n', main.indexOf(`function ${name}(`)));
  // 눌러서 고르는 것도 숫자 키로 고르는 것도 pickCard 하나를 지난다
  assert.match(body('showOffers'), /addEventListener\('click', \(\) => pickCard\(/);
  assert.match(body('pickCard'), /performance\.now\(\) < offersReadyAt\) return;/);
  assert.match(body('offerKeydown'), /!freshKey\(e\)[^;]*performance\.now\(\) < offersReadyAt\) return true;/);
  for (const name of ['showOffers', 'showMenu']) {
    assert.ok(body(name).length > 100, name);
    assert.ok(!body(name).includes('input.reset('), `${name}: 키까지 비우면 닫힌 뒤 멈춰 선다 (release 를 쓴다)`);
  }
});

/** WCAG 대비 (글자색, 바탕색: [r, g, b]) */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]): number => {
    const [r, g, bl] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('화면: 버튼 안의 작은 한글 설명이 모든 테마에서 읽힌다 (대비 4.5:1 이상)', () => {
  const hex = (s: string): number[] => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const top = rules();
  // 작은 글씨는 버튼 글자색을 물려받는다. 초록 버튼은 그대로, 다른 버튼은 조금 옅게
  assert.equal(top.get('.btn small')?.color, 'inherit');
  assert.equal(top.get('.btn--primary small')?.opacity, '1');
  assert.deepEqual([top.get('.btn--primary')?.color, top.get('.btn--primary')?.background], ['var(--line)', 'var(--green)']);
  assert.deepEqual([top.get('.btn')?.color, top.get('.btn')?.background], ['var(--text)', 'rgb(var(--btn-rgb))']);
  const alpha = Number(top.get('.btn small')?.opacity);
  for (const { id, ui } of ALL_THEMES) {
    const primary = contrast(hex(ui.line), hex(ui.green));
    assert.ok(primary >= 4.5, `${id} 초록 버튼: ${primary.toFixed(2)}`);
    const btn = ui['btn-rgb'].split(',').map(Number);
    const other = contrast(hex(ui.text).map((v, i) => v * alpha + btn[i]! * (1 - alpha)), btn);
    assert.ok(other >= 4.5, `${id} 다른 버튼: ${other.toFixed(2)}`);
  }
});

test('화면: 결과 창은 위쪽만 스크롤되고 버튼은 늘 아래에 보인다. 다음 목표와 원인이 무기별 피해보다 먼저 온다 (1.2.0)', () => {
  const over = HTML.slice(HTML.indexOf('id="screen-over"'), HTML.indexOf('id="screen-settings"'));
  const at = ['over-body', 'over-title', 'result', 'result-place', 'result-why', 'result-achv', 'result-report', 'btn-retry'].map((id) => over.indexOf(`id="${id}"`));
  assert.ok(at.every((i) => i > 0) && [...at].sort((a, b) => a - b).join() === at.join(), at.join());
  assert.match(over, /id="over-body"[^>]*tabindex="0"/, '키보드로 스크롤할 수 있게');
  const top = rules(undefined, WINDOWS);
  assert.deepEqual([top.get('.panel.panel--over')?.display, top.get('.panel.panel--over')?.['max-height'], top.get('.over__body')?.['overflow-y'], top.get('.over__body')?.['min-height']], ['flex', '100%', 'auto', '0']);
  assert.equal(top.get('.panel--over .buttons')?.flex, 'none');
  // 짧은 세로 화면에서도 버튼은 손가락 크기
  assert.ok(px(rules(TINY_PORTRAIT, WINDOWS).get('.panel--over .btn')?.['min-height'], '.panel--over .btn') >= 44);
});

test('화면: 320×568 의 결과에 제목 · 새 기록 · 목표 · 원인 · 무기 막대 세 개 · 다시 하기가 스크롤 없이 들어간다 (1.2.0)', () => {
  const top = rules(undefined, WINDOWS);
  const tiny = rules(TINY_PORTRAIT, WINDOWS);
  const get = (sel: string, prop: string): string | undefined => tiny.get(sel)?.[prop] ?? top.get(sel)?.[prop];
  const h = (sel: string, prop: string): number => px(get(sel, prop)?.split(' ')[0], `${sel} ${prop}`);
  const gap = h('.panel--over .result', 'margin-bottom');
  const text = 18;
  const body =
    h('.panel--over .panel__title', 'line-height') + (2 + 2 * h('.panel--over .panel__sub', 'line-height') + h('.panel--over .panel__sub', 'margin-bottom')) + // 제목, 두 줄짜리 부제
    (4 + 2 * 4 + 2 * text + gap) + // 시간 · 버그 · 레벨
    (2 * h('.panel--over .hint--result', 'line-height') + gap) + // 순위가 없는 까닭 두 줄
    (2 * (text + h('.why', 'gap')) + 2 * 4 + 3 * h('.cause', 'line-height') + gap) + // 새 기록, 다음 목표, 원인과 두 줄짜리 피하는 법
    (4 + 2 * 6 + 2 * text + 3 + gap) + // 새 업적 두 줄
    (h('.report__title', 'line-height') + 4) + 3 * (h('.dealt__row', 'line-height') + 2) + 2 * h('.dealt__list', 'gap');
  // 화면과 패널의 둘레, 버튼 두 줄 (다시 하기, 나머지 한 줄)
  const frame = 2 * 6 + 2 * h('.panel.panel--over', 'padding-block') + 2 * 4 + h('.panel.panel--over', 'gap') + 2 * h('.panel--over .btn', 'min-height') + h('.panel--over .buttons', 'gap');
  assert.ok(body + frame <= 568, `${body} + ${frame} = ${body + frame}px`);
  assert.equal(tiny.get('.cause__why')?.display, 'none');
});

test('화면: 상자의 다섯 칸이 320px 폭의 한 줄에 들어가고, 창들의 누를 것은 44px 이상이다 (1.2.0)', () => {
  const top = rules(undefined, WINDOWS);
  const cell = Number(/(\d+)px$/.exec(top.get('.reel__cell')?.flex ?? '')?.[1]);
  const inner = 320 - 24 - 8 - 2 * px(rules('@media (max-width: 359px)').get('.panel')?.['padding-inline'], '패널 여백');
  assert.equal(cell, 44);
  assert.ok(5 * cell + 4 * px(top.get('.reel')?.gap, '.reel gap') <= inner, `${inner}`);
  for (const sel of ['.chest__ok', '.set', '.set__tile']) assert.ok(px(top.get(sel)?.['min-height'], sel) >= 44, sel);
  assert.ok(px(top.get('.set__range')?.height, '.set__range') >= 44);
  // 줄은 칸이 멈추기 전에도 자리를 차지한다: 창이 자라 버튼이 손가락 밑으로 움직이지 않게
  assert.equal(top.get('.chest__row')?.visibility, 'hidden');
});

test('화면: 창들은 화면 낭독기에 대화상자로 읽히고 이름이 있다. 고르는 창은 창 자체가 초점을 받는다 (1.2.0)', () => {
  for (const id of ['screen-levelup', 'screen-chest', 'screen-pause', 'screen-over', 'screen-settings']) {
    const tag = new RegExp(`<section id="${id}"[^>]*>`).exec(HTML)?.[0] ?? '';
    assert.match(tag, /role="dialog" aria-modal="true" aria-labelledby="[a-z-]+"/, id);
  }
  assert.match(HTML, /id="levelup-panel" class="panel panel--levelup" tabindex="-1"/);
});

test('화면: 동작 줄이기에서는 새 창의 움직임이 모두 멈춘다 (1.2.0)', () => {
  const calm = rules('@media (prefers-reduced-motion: reduce)', WINDOWS);
  const moving = new Set<string>();
  for (const m of WINDOWS.replace(/@media \(prefers-reduced-motion[\s\S]*$/, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/(^|\s)animation:/.test(m[2]!)) for (const s of m[1]!.split(',')) moving.add(s.trim().split(' ').at(-1)!.replace(/:nth-child.*$/, ''));
  assert.ok(moving.size > 10);
  const still = [...calm].filter(([, d]) => d.animation === 'none' || d.display === 'none').map(([sel]) => sel);
  for (const sel of moving) {
    // 두 이름이 붙은 칸(.reel__cell--evo 는 언제나 .reel__cell--on 과 함께)과 안쪽 조각(i)은 부모로 본다
    const base = sel === 'i' ? null : sel === '.reel__cell--evo' ? '.reel__cell--on' : sel;
    if (base) assert.ok(still.some((s) => s.endsWith(base) || s.endsWith(base.split('::')[0]!)), `${sel} 의 움직임이 남는다`);
  }
  for (const s of ['.dealt__bar i', '.evo .evo__flash', '.evo .evo__sparks']) assert.ok(still.includes(s), s);
});
