import { ENEMIES, ENEMY_IDS, FIELD_ITEM_KINDS, STAGE_TIME, type EnemyId, type Snapshot, type StageId } from '@friday-deploy/shared';
import { bannerOn, type Banner } from './banner';
import { BOSS_TAG, HpTrail, PHASE_NAME, barBoss, bossAhead, bossFell, isBigBoss, isBoss, phaseOf, tookText } from './boss-text';
import type { SfxId } from './sounds';
import type { ToastFn } from './toasts';

/**
 * 보스의 예고, 이름표, 아래 가운데의 체력 막대, 해결 띠 (1.2.0). 모두 이미 받는 값(웨이브 표, 스냅샷의 e·b)으로 안다.
 * 문구와 셈은 boss-text.ts. 문구는 textContent 로만 넣는다.
 *
 * 쓰러뜨렸는지는 스냅샷에서 사라진 것으로 안다 (k 에는 화면 둘레의 것만 있다). 멀어져서 빠진 것과는 마지막 자리로 가린다 (bossFell).
 * 30:00 에는 못 쓰러뜨린 보스도 모두 사라진다: 그것은 해결이 아니다
 */
export interface BossCardHost {
  /** 큰 보스가 오기 전에 붉게 두 번 켜지는 화면 가장자리, 가운데 위의 이름표, 아래 가운데의 체력 막대, 띠 ('✅ 해결됨 · 43초'). 처음에는 모두 hidden 이다 */
  edge: HTMLElement;
  card: HTMLElement;
  bar: HTMLElement;
  banner: HTMLElement;
  toast: ToastFn;
  /** 이 열쇠의 알림을 치운다 (toasts.ts) */
  drop: (key: string) => void;
  play: (id: SfxId) => void;
}

/** 이름표 한 장이 떠 있는 시간, 붉은 가장자리가 두 번 켜지는 시간 (ms. fx.css 의 fx-edge 와 같게) */
const CARD_MS = 1800;
const EDGE_MS = 1400;
/** 스냅샷은 화면에 나오기 조금 전에 온다: 띠는 보스가 무너지는 것(render.ts)에 맞춰 이만큼 늦게 */
const SHOW_LATE = 220;
/** 막대가 떠 있는 동안 알림을 올리는 높이 (px): 보통 보스, 전면 장애 */
const LIFT = '20px';
const LIFT_OUTAGE = '26px';
/** '롤백 성공' 띠가 떠 있는 시간 (ms): 결전을 이긴 순간은 길게 */
const WON_MS = 2600;
const CAUSE_NO = FIELD_ITEM_KINDS.indexOf('cause');

interface Seen {
  type: EnemyId;
  /** 처음 본 판의 시간(초) */
  since: number;
}

export class BossCard {
  private readonly banner: Banner;
  /** 지금 살아 있는(것으로 아는) 보스들. 멀어져 안 보이는 동안에도 잊지 않는다: 다시 보여도 이름표는 한 번 */
  private bosses = new Map<number, Seen>();
  private was: Snapshot | null = null;
  private queue: EnemyId[] = [];
  private card: { type: EnemyId; left: number } | null = null;
  private edgeUntil = 0;
  private last = 0;
  /** 보고 있는 전면 장애의 id 와 단계. 막대에 무엇이 보이든 이것으로만 센다 */
  private outage = -1;
  private phase = 0;
  private wonUntil = 0;
  /** 막대에 보이는 보스의 id 와 남은 체력(%) */
  private barId = -1;
  private pct = 0;
  private trail = new HpTrail();
  private fill: HTMLElement | null = null;
  private ghost: HTMLElement | null = null;
  private name: HTMLElement | null = null;

  constructor(private readonly host: BossCardHost) {
    this.banner = bannerOn(host.banner);
  }

  /** 결전을 이긴 순간의 띠가 떠 있는지 (곧 뜰 때부터). 그동안 여는 상자는 창으로 덮지 않는다 (main.ts) */
  celebrating(now: number): boolean {
    return now < this.wonUntil;
  }

  /** 스냅샷을 받을 때마다 */
  snapshot(s: Snapshot, stage: StageId, now: number): void {
    // 틱이 거꾸로 가면 새 판이다
    if (this.was && s.tick < this.was.tick) this.reset();
    const was = this.was;
    this.was = s;
    if (was && bossAhead(stage, was.time, s.time)) {
      this.edgeUntil = now + EDGE_MS;
      this.restart(this.host.edge);
      this.host.play('bossWarn');
    }
    const here = new Set<number>();
    for (const e of s.e) {
      const type = ENEMY_IDS[e[1]];
      if (!type || !isBoss(type)) continue;
      here.add(e[0]);
      if (this.bosses.has(e[0])) continue;
      this.bosses.set(e[0], { type, since: s.time });
      // 처음 받은 장면에 이미 있던 보스(다시 붙음, 도중 합류)는 막 나타난 것이 아니다
      if (!was) continue;
      if (isBigBoss(type)) this.queue.push(type);
      else this.host.toast(`${ENEMIES[type].name} · ${BOSS_TAG[type]}`, 'item', { minor: true });
    }
    if (was) for (const e of was.e) if (this.bosses.has(e[0]) && !here.has(e[0])) this.left(e, was, s, now);
    if (was) this.cause(was, s);
    this.track(s, now);
  }

  /** 지난 장면에 있던 보스가 없다: 쓰러졌는지, 멀어졌는지, 30:00 에 치워졌는지 */
  private left(e: Snapshot['e'][number], was: Snapshot, s: Snapshot, now: number): void {
    const boss = this.bosses.get(e[0])!;
    const wiped = was.time < STAGE_TIME && s.time >= STAGE_TIME;
    if (!wiped && !bossFell(e, was, s)) return;
    this.bosses.delete(e[0]);
    this.queue = this.queue.filter((t) => t !== boss.type);
    if (wiped) return;
    const took = tookText(s.time - boss.since);
    const won = boss.type === 'outage';
    if (won) this.wonUntil = now + SHOW_LATE + WON_MS;
    this.banner.show(won ? `✅ 롤백 성공 · ${took}` : `✅ 해결됨 · ${took}`, now, { sub: ENEMIES[boss.type].name, at: now + SHOW_LATE, ms: won ? WON_MS : undefined, big: won });
  }

  /**
   * 원인이 사라졌고 새로 놓이지도 않았는데 결전이 이어지면 누군가 주운 것이다 (너무 멀어진 것은 같은 틱에 다시 놓인다).
   * 결전이 끝나서 사라진 것이면 '원인이 보여요!' 는 지난 말이다: 함께 치운다
   */
  private cause(was: Snapshot, s: Snapshot): void {
    if (!was.i.some((it) => it[1] === CAUSE_NO) || s.i.some((it) => it[1] === CAUSE_NO)) return;
    if (s.time >= STAGE_TIME || !s.b.some(([id]) => this.bosses.get(id)?.type === 'outage')) this.host.drop('cause');
    else
      this.host.toast('🔍 원인을 찾았어요! 보스가 크게 다쳤어요', 'item', { pinned: true, key: 'cause' });
  }

  /** 막대에 보일 보스(boss-text.ts 의 barBoss)와 전면 장애의 단계 */
  private track(s: Snapshot, now: number): void {
    const all = s.b.flatMap(([id, pct]) => {
      const type = this.bosses.get(id)?.type;
      return type ? [{ id, type, pct }] : [];
    });
    const bar = barBoss(all, this.barId);
    const id = bar?.id ?? -1;
    if (id !== this.barId) {
      this.barId = id;
      this.trail.reset();
      this.dress(id);
    }
    if (bar) {
      this.pct = bar.pct;
      this.trail.push(now, bar.pct);
    }
    const outage = all.find((b) => b.type === 'outage');
    if (!outage) return;
    const phase = phaseOf(outage.pct);
    // 처음 보는 것(막 나타났거나, 도중에 다시 붙었다)이면 지금 단계에서 시작한다
    if (outage.id !== this.outage) {
      this.outage = outage.id;
      this.phase = phase;
    }
    if (phase > this.phase) {
      this.banner.show(`🚨 ${phase + 1}단계 · ${PHASE_NAME[phase]}`, now, { ms: 1500, at: now + SHOW_LATE, alarm: true });
      this.host.play('outagePhase');
    }
    this.phase = phase;
  }

  /** 막대의 이름과 모양을 바꾼다 (id 가 -1 이면 숨긴다). 전면 장애는 세 칸으로 나눈 굵은 막대다 */
  private dress(id: number): void {
    const { bar } = this.host;
    const root = document.documentElement;
    const type = this.bosses.get(id)?.type;
    bar.classList.toggle('hidden', !type);
    if (!type) {
      root.style.removeProperty('--toast-lift');
      return;
    }
    if (!this.fill || !this.ghost || !this.name) {
      const make = (tag: string, cls: string): HTMLElement => {
        const n = document.createElement(tag);
        n.className = cls;
        return n;
      };
      this.name = make('span', 'bossbar__name');
      const track = make('div', 'bossbar__track');
      this.ghost = make('i', 'bossbar__ghost');
      this.fill = make('i', 'bossbar__fill');
      track.append(this.ghost, this.fill, make('i', 'bossbar__cut bossbar__cut--a'), make('i', 'bossbar__cut bossbar__cut--b'));
      bar.replaceChildren(this.name, track);
    }
    this.name.textContent = ENEMIES[type].name;
    bar.classList.toggle('bossbar--outage', type === 'outage');
    root.style.setProperty('--toast-lift', type === 'outage' ? LIFT_OUTAGE : LIFT);
  }

  /** 프레임마다. covered: 창(선택지·상자·메뉴)이 화면을 덮고 있다: 이름표는 닫힌 뒤에 보여 준다 */
  frame(now: number, covered: boolean): void {
    const dt = Math.min(200, now - this.last);
    this.last = now;
    // 이름표와 띠는 한 번에 하나: 좁은 화면에서 위아래로 쌓으면 띠가 내 캐릭터를 덮는다
    if (this.card && !covered) this.banner.hold(now);
    this.banner.frame(now);
    if (this.edgeUntil > 0 && now >= this.edgeUntil) {
      this.edgeUntil = 0;
      this.host.edge.classList.add('hidden');
    }
    if (this.barId >= 0 && this.fill && this.ghost) {
      this.fill.style.transform = `scaleX(${this.pct / 100})`;
      this.ghost.style.transform = `scaleX(${Math.max(this.pct, this.trail.at(now)) / 100})`;
    }
    if (covered) {
      if (this.card) this.host.card.classList.add('hidden');
      return;
    }
    if (this.card) {
      this.host.card.classList.remove('hidden');
      this.card.left -= dt;
      if (this.card.left > 0) return;
      this.card = null;
      this.host.card.classList.add('hidden');
    }
    const next = this.banner.busy ? undefined : this.queue.shift();
    if (!next) return;
    // 뒤에 기다리는 이름표가 있으면 조금 짧게
    this.card = { type: next, left: this.queue.length > 0 ? CARD_MS * 0.7 : CARD_MS };
    const name = document.createElement('strong');
    name.textContent = ENEMIES[next].name;
    const tag = document.createElement('span');
    tag.textContent = BOSS_TAG[next] ?? '';
    this.host.card.replaceChildren(name, tag);
    this.host.card.classList.toggle('fx__card--sev0', next === 'outage');
    this.restart(this.host.card);
  }

  /** 보이면서 CSS 의 움직임을 처음부터 */
  private restart(el: HTMLElement): void {
    el.classList.add('hidden');
    void el.offsetWidth;
    el.classList.remove('hidden');
  }

  /** 새 판, 판의 끝, 나감: 모두 숨기고 잊는다 */
  reset(): void {
    this.bosses.clear();
    this.was = null;
    this.queue = [];
    this.card = null;
    this.edgeUntil = 0;
    this.phase = 0;
    this.outage = -1;
    this.wonUntil = 0;
    this.barId = -1;
    this.trail.reset();
    this.dress(-1);
    this.banner.hide();
    this.host.edge.classList.add('hidden');
    this.host.card.classList.add('hidden');
  }
}
