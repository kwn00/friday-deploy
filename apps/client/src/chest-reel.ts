/**
 * 보물상자 릴의 시간표와 문구 (1.2.0). 언제 무엇이 일어나는지는 모두 여기서 정하고, 그리고 소리 내는 것은 chest-screen.ts 가 한다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 *
 * 칸의 수와 내용은 서버가 이미 정해서 보냈다. 처음부터 진짜 칸 수로 돌고, 도는 동안 보이는 아이콘도 내가 가진 것뿐이다:
 * 더 많이 나올 뻔했다거나 아깝게 놓쳤다고 믿게 하는 연출은 하지 않는다.
 */
import { CHEST_OPENING_SECONDS, UPGRADES, evolutionOf, upgradeText, type Evolution, type UpgradeId } from '@friday-deploy/shared';
import { payPercent } from './chest';

/** 도는 동안 아이콘을 바꾸는 간격, 첫 칸이 멈추는 때, 칸과 칸 사이 (ms) */
export const SPIN_MS = 60;
export const FIRST_STOP = 500;
export const STOP_GAP = 380;
/** 창이 뜨고 이만큼은 누르기를 받지 않는다. 릴이 막 다 멈췄을 때와 진화 장면이 막 시작했을 때도: 두 번 누르기의 두 번째가 본 적 없는 것을 넘기지 않게 */
export const PRESS_AFTER = 250;
/** 함께 하기의 띠: 릴은 이 안에 모두 멈추고, 읽을 틈을 두고 사라진다 */
export const STRIP_REEL = 1200;
export const STRIP_SHOW = 3200;
/** 서버가 저절로 이어 가기(CHEST_OPENING_SECONDS) 전에 스스로 닫는다. 이만큼은 통신에 걸리는 시간으로 남긴다 */
export const AUTO_CLOSE = CHEST_OPENING_SECONDS * 1000 - 400;

/** 진화 장면: 재료가 모임 → 번쩍 → 새 무기 → 도장. JOIN + FLASH 뒤에 새 무기가 나오고, SCENE 에 다 끝난다. 그 뒤 HOLD 만큼은 읽을 틈 */
export const JOIN_MS = 300;
export const FLASH_MS = 60;
export const STAMP_AT = 620;
export const SCENE_MS = 900;
const HOLD_MS = 1200;
const MIN_HOLD = 200;

/** 창의 i 번째(0부터) 칸이 멈추는 때 */
export const stopAt = (i: number): number => FIRST_STOP + STOP_GAP * i;

/** 띠의 칸들이 멈추는 때: 칸이 많아도 STRIP_REEL 안에 */
export function stripStops(n: number): number[] {
  const first = 300;
  const gap = n > 1 ? Math.min(STOP_GAP, (STRIP_REEL - 180 - first) / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => Math.round(first + gap * i));
}

/** i 번째 칸이 멈출 때의 음 높이: 두 반음씩 오른다 */
export const stopPitch = (i: number): number => 2 ** ((2 * i) / 12);

/** 진화 장면 하나의 시간표 (장면이 시작된 때부터, ms) */
export interface EvolvePlan {
  /** 새 무기가 번쩍이며 나오는 때, 도장을 찍는 때, 움직임이 다 끝난 때, 저절로 넘어가는 때 */
  flash: number;
  show: number;
  stamp: number;
  settled: number;
  end: number;
}

/**
 * seen: 이 브라우저에서 이미 본 진화면 절반 길이. calm(동작 줄이기): 모이지도 번쩍이지도 않고 다 된 모습부터.
 * hold: 다 끝난 뒤 읽을 틈 (서버가 이어 가기까지 남은 시간이 모자라면 줄인다)
 */
export function evolvePlan(seen: boolean, calm: boolean, hold = HOLD_MS): EvolvePlan {
  const k = seen ? 0.5 : 1;
  const settled = calm ? 0 : SCENE_MS * k;
  const at = (ms: number): number => (calm ? 0 : ms * k);
  return { flash: at(JOIN_MS), show: at(JOIN_MS + FLASH_MS), stamp: at(STAMP_AT), settled, end: settled + Math.max(MIN_HOLD, hold * k + (calm ? SCENE_MS * k : 0)) };
}

/** 그 순간에 할 일. at: 몇 번째 칸, 몇 번째 진화인지 */
export type ChestCue =
  | { do: 'stop'; at: number }
  /** 칸이 모두 멈췄다 (이제 누르면 받는다) */
  | { do: 'settled' }
  /** 진화 장면이 시작됐다 / 번쩍 / 새 무기가 나왔다 / 도장을 찍었다 */
  | { do: 'evolve'; at: number; plan: EvolvePlan }
  | { do: 'flash'; at: number }
  | { do: 'show'; at: number }
  | { do: 'stamp'; at: number }
  | { do: 'close' };

/**
 * 상자 창 하나의 흐름. 시간은 창이 뜬 때부터 센 ms 다 (메뉴로 멈춰 있던 시간은 부르는 쪽이 뺀다).
 * 아무것도 누르지 않아도 AUTO_CLOSE 안에 진화 장면까지 다 보여 주고 닫힌다
 */
export class ChestPlay {
  private readonly evos: UpgradeId[];
  private stopped = 0;
  private settledAt = -1;
  private accepted = false;
  private scene = -1;
  private sceneFrom = 0;
  private plan: EvolvePlan = evolvePlan(false, true);
  /** 장면에서 이미 알린 데까지: 0 모이는 중, 1 번쩍, 2 새 무기, 3 도장 */
  private beat = 0;
  closed = false;

  constructor(
    private readonly items: readonly UpgradeId[],
    private readonly seen: (id: UpgradeId) => boolean,
    private readonly calm: boolean,
  ) {
    this.evos = items.filter((id) => evolutionOf(id) !== undefined);
  }

  get settled(): boolean {
    return this.settledAt >= 0;
  }

  /** 진화 장면이 도는 중인지 */
  get evolving(): boolean {
    return this.scene >= 0 && !this.closed;
  }

  /** t 까지 일어난 일들 */
  frame(t: number): ChestCue[] {
    const out: ChestCue[] = [];
    if (this.closed) return out;
    if (!this.settled) {
      while (this.stopped < this.items.length && (this.calm || t >= stopAt(this.stopped))) out.push({ do: 'stop', at: this.stopped++ });
      if (this.stopped === this.items.length) this.settle(t, out);
    }
    if (this.settled && !this.accepted && t >= this.autoAt()) this.accept(t, out);
    this.runScene(t, out);
    return out;
  }

  /** 화면이나 Enter·Space 를 눌렀다: 도는 중이면 모두 멈추고, 멈췄으면 받는다. 진화 장면에서는 끝까지 보이고, 다 보였으면 다음으로 */
  press(t: number): ChestCue[] {
    const out = this.frame(t);
    if (this.closed || t < PRESS_AFTER) return out;
    if (!this.settled) {
      while (this.stopped < this.items.length) out.push({ do: 'stop', at: this.stopped++ });
      this.settle(t, out);
    } else if (!this.accepted) {
      if (t - this.settledAt >= PRESS_AFTER) this.accept(t, out);
    } else if (t - this.sceneFrom >= PRESS_AFTER) {
      const now = t - this.sceneFrom;
      if (now >= this.plan.settled) this.next(t, out);
      else {
        // 남은 움직임을 건너뛰고 다 된 모습으로. 읽을 틈은 그때부터 다시 센다
        this.sceneFrom = t - this.plan.settled;
        this.runScene(t, out);
      }
    }
    return out;
  }

  private settle(t: number, out: ChestCue[]): void {
    this.settledAt = t;
    out.push({ do: 'settled' });
  }

  /** 누르지 않았을 때 저절로 받는 때: 진화 장면이 있으면 그것까지 다 보이게 앞당긴다 */
  private autoAt(): number {
    const scenes = this.evos.reduce((ms, id) => ms + evolvePlan(this.seen(id), this.calm).end, 0);
    return Math.max(this.settledAt + (this.evos.length > 0 ? 600 : PRESS_AFTER), AUTO_CLOSE - scenes);
  }

  private accept(t: number, out: ChestCue[]): void {
    this.accepted = true;
    this.next(t, out);
  }

  /** 다음 진화 장면으로. 없으면 닫는다 */
  private next(t: number, out: ChestCue[]): void {
    this.scene++;
    const id = this.evos[this.scene];
    if (id === undefined) {
      this.closed = true;
      out.push({ do: 'close' });
      return;
    }
    const full = evolvePlan(this.seen(id), this.calm);
    // 남은 시간을 남은 장면이 나눠 갖는다: 뒤의 진화가 보이기 전에 서버가 이어 가지 않게
    const room = (AUTO_CLOSE - t) / (this.evos.length - this.scene);
    this.plan = room >= full.end ? full : { ...full, end: Math.max(full.settled + MIN_HOLD, room) };
    this.sceneFrom = t;
    this.beat = 0;
    out.push({ do: 'evolve', at: this.scene, plan: this.plan });
  }

  private runScene(t: number, out: ChestCue[]): void {
    while (this.accepted && !this.closed) {
      const now = t - this.sceneFrom;
      const at = this.scene;
      if (this.beat < 1 && now >= this.plan.flash) {
        this.beat = 1;
        // 동작 줄이기에는 번쩍임이 없다
        if (!this.calm) out.push({ do: 'flash', at });
      }
      if (this.beat < 2 && now >= this.plan.show) {
        this.beat = 2;
        out.push({ do: 'show', at });
      }
      if (this.beat < 3 && now >= this.plan.stamp) {
        this.beat = 3;
        out.push({ do: 'stamp', at });
      }
      if (now < this.plan.end) return;
      this.next(t, out);
    }
  }
}

/* ───────────── 문구 ───────────── */

/** 창의 제목: 몇 칸짜리 상자였는지 (강화와 야근 수당) */
export const chestTitle = (n: number): string => (n >= 5 ? '🎉 메이저 릴리즈!' : n >= 3 ? '📦 마이너 릴리즈!' : '🔧 패치 릴리즈');

const JOKES = ['0 vulnerabilities (아직은요)', 'peer dependency 경고 12개는 못 본 걸로', 'node_modules 가 조금 더 무거워졌다', 'README 는 읽지 않았다'] as const;

/** 제목 아래의 농담 한 줄. rnd: 0 이상 1 미만 */
export const chestJoke = (rnd: number): string => JOKES[Math.min(JOKES.length - 1, Math.floor(rnd * JOKES.length))]!;

/** 빈 칸 대신 받은 것 (강화를 모두 마쳤다): 야근 수당과 찬 체력. 목록의 맨 아래에 적는다 */
export function chestExtras(pay: number, heal: number): { name: string; step: string }[] {
  const out: { name: string; step: string }[] = [];
  if (pay > 0) out.push({ name: '💼 야근 수당', step: `피해량 +${payPercent(pay)}%` });
  if (heal > 0) out.push({ name: '❤️ 체력', step: `+${Math.round(heal)}` });
  return out;
}

/** 칸 하나의 설명: 무엇이 몇 단계에서 몇 단계가 됐는지, 그래서 무엇이 좋아졌는지 */
export function chestRow(id: UpgradeId, level: number): { name: string; step: string; text: string } {
  const def = UPGRADES[id];
  const evo = evolutionOf(id);
  if (evo) return { name: def.name, step: '진화!', text: partsOf(evo).map((p) => UPGRADES[p].name).join(' + ') };
  return { name: def.name, step: level > 1 ? `${level - 1} → ${level}단계` : '1단계', text: upgradeText(id, level) };
}

/** 진화의 재료와 짝 (장면에서 가운데로 모이는 것들) */
export const partsOf = (e: Evolution): UpgradeId[] => (e.with === null ? [...e.from] : [...e.from, e.with]);

/** 도는 동안 보일 아이콘들: 내가 가진 것 가운데 아직 오를 수 있는 것과 이번에 나온 것. 너무 적으면 상자 아이콘을 섞는다 (한 그림만 깜빡이면 멈춘 것 같다) */
export function reelIcons(up: Partial<Record<UpgradeId, number>>, items: readonly UpgradeId[]): string[] {
  const owned = (Object.keys(up) as UpgradeId[]).filter((id) => (up[id] ?? 0) > 0 && Object.hasOwn(UPGRADES, id) && !evolutionOf(id));
  const got = items.filter((id) => !evolutionOf(id));
  const icons = [...new Set([...owned, ...got].map((id) => UPGRADES[id].icon))];
  return icons.length >= 3 ? icons : [...icons, '📦', '🎁', '❔'];
}

/** 도는 칸 cell 이 t 에 보일 아이콘의 번호: 칸마다 다른 데서 시작해 이웃한 칸이 같은 그림이 되지 않게 */
export const reelIcon = (t: number, cell: number, count: number): number => (Math.floor(Math.max(0, t) / SPIN_MS) + cell * (count > 4 ? 2 : 1)) % Math.max(1, count);

/** 화면 낭독기에 한 번에 읽어 줄 요약 */
export function chestSpoken(items: readonly UpgradeId[], levels: readonly number[], pay: number, heal: number): string {
  const parts = items.map((id, i) => {
    const row = chestRow(id, levels[i] ?? 1);
    return `${row.name} ${row.step}`;
  });
  // 이모지는 읽어도 뜻이 없다
  for (const e of chestExtras(pay, heal)) parts.push(`${e.name.replace(/^\S+ /, '')} ${e.step}`);
  return parts.join(', ');
}
