import { UPGRADES, evolutionOf, type Snapshot, type UpgradeId } from '@friday-deploy/shared';
import { keep, type ChestMsg } from './chest';
import { ChestPlay, FIRST_STOP, STRIP_SHOW, chestExtras, chestJoke, chestRow, chestSpoken, chestTitle, reelIcon, reelIcons, stopPitch, stripStops, type ChestCue } from './chest-reel';
import { calmNow, icon, node } from './dom';
import { EvolveScene } from './evolve-scene';
import type { SfxId } from './sounds';

/**
 * 보물상자 창 (1.2.0). 혼자 하는 판은 월드가 멈춘 채(최대 CHEST_OPENING_SECONDS) 릴이 돌고, 함께 하는 판은 아래쪽 띠에 짧게.
 * 언제 무엇이 멈추고 넘어가는지는 chest-reel.ts 의 시간표가 정한다: 여기서는 그리고, 소리 내고, 누르기를 받는다.
 * 영역은 index.html 의 #screen-chest(창)와 #chest-strip(띠). 모든 문자열은 textContent 로 넣는다
 */
export interface ChestHost {
  root: HTMLElement;
  strip: HTMLElement;
  /** 소리. pitch: 음의 높이 배율 (칸이 멈출 때마다 두 반음씩 올린다) */
  play: (id: SfxId, pitch?: number) => void;
  /** 칸이 멈출 때의 가벼운 진동 */
  tick: () => void;
  /** 지금 내가 가진 것 (릴이 도는 동안 보이는 아이콘은 이 안에서만 고른다) */
  owned: () => Partial<Record<UpgradeId, number>>;
  /** 이 브라우저에서 이미 본 진화인지 (장면을 절반으로 줄인다) */
  seen: (id: UpgradeId) => boolean;
  /**
   * no 번째 상자의 창을 닫았다 (받기를 눌렀거나 스스로 닫았다). 서버에 opened 를 보내고 캐릭터를 바로 움직이게 하는 것은 main.ts 가 한다.
   * 서버가 먼저 풀어서 닫을 때도 부른다: 늦은 opened 는 번호가 달라 다음 상자의 창을 닫지 못하고, 서버가 조용히 무시한다
   */
  closed: (no: number) => void;
}

interface Cell {
  root: HTMLElement;
  glyph: HTMLElement;
  id: UpgradeId;
  level: number;
}

/** 칸 하나. 도는 동안의 그림과 멈춘 그림이 같은 자리를 쓴다 */
function cellOf(id: UpgradeId, level: number): Cell {
  const root = node('span', 'reel__cell reel__cell--spin');
  const glyph = icon('reel__icon', '');
  root.append(glyph);
  return { root, glyph, id, level };
}

/** 칸을 멈춘다: 진짜 그림을 보이고 튀어 오르게 */
function landCell(c: Cell): void {
  const evo = evolutionOf(c.id) !== undefined;
  c.glyph.textContent = UPGRADES[c.id].icon;
  c.root.classList.remove('reel__cell--spin');
  c.root.classList.add('reel__cell--on', evo ? 'reel__cell--evo' : `reel__cell--${UPGRADES[c.id].kind}`);
}

/** 결전 중에 연 상자의 창을 미루는 가장 긴 시간(ms). 보통은 바로 뒤따르는 스냅샷이 먼저 온다 */
const HOLD_MS = 150;

export class ChestScreen {
  private readonly panel = node('div', 'panel panel--chest');
  private readonly title = node('h2', 'panel__title chest__title');
  private readonly joke = node('p', 'panel__sub chest__joke');
  private readonly reel = node('div', 'reel');
  private readonly list = node('ul', 'chest__list');
  private readonly ok = node('button', 'btn btn--primary chest__ok');
  private readonly okText = node('span');
  /** 화면 낭독기에 결과를 한 번에 (칸이 도는 것은 읽지 않는다) */
  private readonly spoken = node('p', 'sr-only');
  private readonly scene: EvolveScene;

  private play: ChestPlay | null = null;
  private cells: Cell[] = [];
  private rows: HTMLElement[] = [];
  private icons: string[] = [];
  /** 창이 뜬 시각. 멈춰 있던 시간만큼 뒤로 민다 */
  private from = 0;
  private lastNow = 0;
  /** 멈춘 장면을 본 적이 있는지 (상자를 연 틱의 스냅샷은 아직 멈추기 전이다) */
  private paused = false;
  /** 띄우기를 잠깐 미룬 상자 (hold) */
  private held: { msg: ChestMsg; known: ReadonlySet<UpgradeId>; until: number } | null = null;
  private evos: UpgradeId[] = [];
  /** 지금 창이 보여 주는 상자의 번호와, 화면 낭독기에 읽어 줄 글 */
  private no = 0;
  private said = '';

  /** 함께 하기의 띠 */
  private strip: { cells: Cell[]; stops: number[]; stopped: number; from: number; icons: string[]; note: HTMLElement; text: string; calm: boolean } | null = null;

  constructor(private readonly host: ChestHost) {
    this.title.id = 'chest-title';
    this.panel.tabIndex = -1;
    this.reel.setAttribute('aria-hidden', 'true');
    this.spoken.setAttribute('role', 'status');
    this.ok.type = 'button';
    this.ok.append(this.okText);
    this.scene = new EvolveScene();
    this.panel.append(this.title, this.joke, this.reel, this.list, this.ok, this.spoken);
    host.root.replaceChildren(this.panel, this.scene.root);
    // 화면 어디를 눌러도 된다. 누르기 시작한 것만 받는다: 창이 뜨기 전부터 조이스틱을 잡고 있던 손가락을 떼는 것은 세지 않는다
    host.root.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.press();
    });
    // 화면 낭독기는 누르기 시작하는 일 없이 버튼만 누른다 (키보드로 누른 것은 key 가 받는다)
    this.ok.addEventListener('click', (e) => {
      if (e.detail === 0) this.press();
    });
  }

  /** 창이 떠 있는지. 그동안 이동·레벨업 창·음악이 멈추거나 준다 (main.ts). 띠는 세지 않는다 */
  get isOpen(): boolean {
    return this.play !== null;
  }

  /** 띄우기를 미루고 있는지 (hold). 창은 아직 없지만 월드는 상자를 보는 동안 멈춘다: 캐릭터를 세워 둔다 (main.ts) */
  get waiting(): boolean {
    return this.held !== null;
  }

  /**
   * 결전 중에 상자를 열었다: 다음 스냅샷까지 창을 미룬다. 전면 장애를 쓰러뜨린 틱의 상자는 그 스냅샷보다 먼저 오므로, 바로 띄우면
   * '롤백 성공' 앞에서 창이 한 번 번쩍인다. 이겼는지는 main.ts 가 그 스냅샷을 보고 정한다 (이겼으면 띠로 show, 아니면 settle).
   * 스냅샷이 늦으면 HOLD_MS 뒤에 창을 띄운다
   */
  hold(msg: ChestMsg, now: number): void {
    this.reset();
    this.held = { msg, known: this.knownOf(msg), until: now + HOLD_MS };
  }

  /** 미뤄 둔 상자가 있으면 이제 창으로 띄운다 */
  settle(now: number): void {
    if (this.held) this.show(this.held.msg, true, now, this.held.known);
  }

  /** 이미 본 진화. 상자 소식이 온 때에 묻는다: 다음 스냅샷이 오면 이번에 이룬 것도 도감에 적혀 있다 */
  private knownOf(msg: ChestMsg): ReadonlySet<UpgradeId> {
    return new Set(msg.items.filter((id) => this.host.seen(id)));
  }

  /**
   * 상자를 열었다. msg.items 의 저마다 오른 뒤의 단계가 msg.levels 에 있다 (levels[i] - 1 → levels[i]. 1 이고 evolutionOf 가 있으면 진화).
   * 스냅샷의 내 강화 단계로 세지 않는다: 한 장 늦을 수 있다. solo: 혼자 하는 판이면 창, 아니면 띠. 보여 줬으면 true
   */
  show(msg: ChestMsg, solo: boolean, now: number, known = this.knownOf(msg)): boolean {
    this.reset();
    // 진화한 칸은 맨 앞에 (상자 안의 차례는 뜻이 없다)
    const order = msg.items.map((id, i) => ({ id, level: msg.levels[i] ?? 1 })).sort((a, b) => Number(evolutionOf(b.id) !== undefined) - Number(evolutionOf(a.id) !== undefined));
    const items = order.map((o) => o.id);
    const levels = order.map((o) => o.level);
    if (!solo) return this.showStrip(items, levels, msg.pay, now);

    const calm = calmNow();
    this.play = new ChestPlay(items, (id) => known.has(id), calm);
    this.evos = items.filter((id) => evolutionOf(id));
    this.icons = reelIcons(this.host.owned(), items);
    this.no = msg.no;
    this.said = chestSpoken(items, levels, msg.pay, msg.heal);
    this.from = this.lastNow = now;
    this.paused = false;
    this.title.textContent = chestTitle(items.length + msg.pay);
    this.joke.textContent = chestJoke(Math.random());
    this.spoken.textContent = '';
    this.cells = order.map((o) => cellOf(o.id, o.level));
    this.reel.replaceChildren(...this.cells.map((c) => c.root));
    // 줄은 처음부터 자리를 차지하고 숨어 있다: 칸이 멈출 때마다 창이 자라면 버튼이 손가락 밑으로 움직인다
    this.rows = order.map((o) => this.rowOf(o.id, o.level));
    const extras = chestExtras(msg.pay, msg.heal).map((e) => {
      const li = node('li', 'chest__row');
      li.append(node('span', 'chest__name', e.name), ' ', node('span', 'chest__step', e.step));
      return li;
    });
    this.list.replaceChildren(...this.rows, ...extras);
    this.panel.dataset.n = String(items.length);
    this.panel.classList.remove('chest--done');
    this.setButton('모두 멈추기');
    this.scene.hide();
    this.panel.classList.remove('hidden');
    this.host.root.classList.remove('hidden');
    this.panel.focus({ preventScroll: true });
    this.run(this.play.frame(0));
    return true;
  }

  /**
   * 스냅샷을 받을 때마다: 멈춘 장면(paused)을 본 뒤에 다시 움직이는 장면이 오면 서버가 먼저 푼 것이다: 닫는다.
   * (상자를 연 틱의 스냅샷은 아직 paused 가 아니다. 그것을 보고 닫으면 안 된다).
   * 서버가 풀면서 곧바로 선택지를 보낼 수도 있다: 그때는 계속 paused 라 여기서는 모르고, main.ts 가 선택지를 띄우기 전에 reset 으로 닫는다
   */
  snapshot(s: Snapshot): void {
    if (!this.play) return;
    if (s.paused) this.paused = true;
    else if (this.paused) this.close();
  }

  /** 프레임마다. held: 메뉴를 열어 판이 멈춰 있다. 서버도 그동안은 상자의 시간을 세지 않으므로 릴도 멈춘다 */
  frame(now: number, held = false): void {
    const step = now - this.lastNow;
    this.lastNow = now;
    if (this.strip) this.stripFrame(now);
    if (this.held && now >= this.held.until) this.settle(now);
    if (!this.play) return;
    if (held) this.from += Math.max(0, step);
    const t = now - this.from;
    if (!this.play.settled && !held) {
      for (const [i, c] of this.cells.entries()) {
        if (!c.root.classList.contains('reel__cell--spin')) continue;
        const glyph = this.icons[reelIcon(t, i, this.icons.length)]!;
        if (c.glyph.textContent !== glyph) c.glyph.textContent = glyph;
      }
      // 도는 소리: 첫 칸이 멈출 때까지 점점 높아진다 (멈춘 뒤로는 멈추는 소리가 박자를 이끈다)
      if (t < FIRST_STOP) this.spinTick(t);
    }
    if (!held) this.run(this.play.frame(t));
  }

  /** Enter·Space 를 눌렀다 (되풀이 입력은 main.ts 가 거른다). 창이 떠 있으면 true */
  key(e: KeyboardEvent): boolean {
    if (!this.play || (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space')) return false;
    // 버튼에 초점이 있어도 브라우저가 한 번 더 누르지 않게
    e.preventDefault();
    if (!e.repeat) this.press();
    return true;
  }

  /** 다시 붙었거나, 선택지가 왔거나, 판이 끝났거나, 나갔다: 알리지 않고(closed 를 부르지 않고) 창도 띠도 닫는다 */
  reset(): void {
    this.play = null;
    this.held = null;
    this.host.root.classList.add('hidden');
    this.scene.hide();
    this.strip = null;
    this.host.strip.classList.add('hidden');
    this.host.strip.replaceChildren();
  }

  private lastTick = -1;
  private spinTick(t: number): void {
    const n = Math.floor(t / 100);
    if (n === this.lastTick || calmNow()) return;
    this.lastTick = n;
    this.host.play('click', 0.6 + n * 0.08);
  }

  private setButton(text: string): void {
    if (this.okText.textContent !== text) this.okText.textContent = text;
  }

  private press(): void {
    if (this.play) this.run(this.play.press(this.lastNow - this.from));
  }

  private rowOf(id: UpgradeId, level: number): HTMLElement {
    const row = chestRow(id, level);
    const li = node('li', `chest__row${evolutionOf(id) ? ' chest__row--evo' : ''}`);
    li.append(node('span', 'chest__name', row.name), ' ', node('span', 'chest__step', row.step), node('span', 'chest__text', row.text));
    return li;
  }

  private run(cues: ChestCue[]): void {
    const stops = cues.filter((c) => c.do === 'stop').length;
    for (const c of cues) {
      switch (c.do) {
        case 'stop': {
          landCell(this.cells[c.at]!);
          this.rows[c.at]!.classList.add('chest__row--on');
          // 한꺼번에 멈췄으면 마지막 것의 소리만
          if (stops === 1 || c.at === this.cells.length - 1) this.host.play('pick', stopPitch(c.at));
          this.host.tick();
          break;
        }
        case 'settled':
          this.settled();
          break;
        case 'evolve':
          this.panel.classList.add('hidden');
          this.scene.start(this.evos[c.at]!, c.plan, calmNow());
          // 팡파르는 0.35초 뒤에 이어지도록 적혀 있다: 모이기 시작할 때 부르면 번쩍이는 순간에 터진다
          this.host.play('evolve', c.plan.flash > 0 && c.plan.flash < 300 ? 1.12 : 1);
          break;
        case 'flash':
          this.scene.flash();
          break;
        case 'show':
          this.scene.show();
          break;
        case 'stamp':
          this.scene.stamp();
          this.host.play('adrStamp');
          break;
        case 'close':
          this.close();
          return;
      }
    }
  }

  private settled(): void {
    this.panel.classList.add('chest--done');
    // 빈 칸 대신 받은 것(야근 수당, 체력)은 칸이 모두 멈춘 뒤에
    for (const li of this.list.children) li.classList.add('chest__row--on');
    this.setButton(this.evos.length > 0 ? '✨ 진화시키기' : '받기');
    if (this.cells.length >= 5) this.host.play('backup');
    else if (this.cells.length >= 3) this.host.play('pickup');
    this.spoken.textContent = this.said;
  }

  private close(): void {
    this.reset();
    this.host.closed(this.no);
  }

  /* ───────────── 함께 하기의 띠 ───────────── */

  private showStrip(items: UpgradeId[], levels: number[], pay: number, now: number): boolean {
    const calm = calmNow();
    const note = node('p', 'strip__text');
    const cells = items.map((id, i) => cellOf(id, levels[i]!));
    const reel = node('div', 'reel reel--strip');
    reel.setAttribute('aria-hidden', 'true');
    reel.append(...cells.map((c) => c.root));
    const evo = items.filter((id) => evolutionOf(id));
    // 칸 옆에 이름까지 다 적으면 두세 줄이 된다: 진화했으면 그것만, 아니면 무엇이 올랐는지
    const got = evo.length > 0 ? evo.map((id) => keep(`✨ ${UPGRADES[id].name} 진화!`)).join(' ') : [...new Map(items.map((id, i) => [id, levels[i]!]))].map(([id, lv]) => keep(`${UPGRADES[id].name} ${lv}단계`)).join(' · ');
    const text = [got, ...chestExtras(pay, 0).map((e) => keep(`${e.name} ${e.step}`))].join(' · ');
    this.host.strip.replaceChildren(reel, note);
    this.strip = { cells, stops: stripStops(items.length), stopped: 0, from: now, icons: reelIcons(this.host.owned(), items), note, text, calm };
    this.lastNow = now;
    this.host.strip.classList.remove('hidden');
    this.stripFrame(now);
    return true;
  }

  private stripFrame(now: number): void {
    const s = this.strip!;
    const t = now - s.from;
    let landed = false;
    while (s.stopped < s.cells.length && (s.calm || t >= s.stops[s.stopped]!)) {
      landCell(s.cells[s.stopped]!);
      this.host.play('pick', stopPitch(s.stopped));
      s.stopped++;
      landed = true;
    }
    if (landed) this.host.tick();
    for (const [i, c] of s.cells.entries()) if (i >= s.stopped) c.glyph.textContent = s.icons[reelIcon(t, i, s.icons.length)]!;
    if (s.stopped === s.cells.length && s.note.textContent !== s.text) {
      s.note.textContent = s.text;
      if (s.cells.some((c) => evolutionOf(c.id))) this.host.play('evolve');
    }
    if (t < STRIP_SHOW) return;
    this.strip = null;
    this.host.strip.classList.add('hidden');
    this.host.strip.replaceChildren();
  }
}
