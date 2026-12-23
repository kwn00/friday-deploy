import { STAGE_TIME } from '@friday-deploy/shared';

/**
 * 첫 판 안내: 처음 하는 사람에게 움직이기 → 목표(30분 버티기) → 경험치 줍기 → 레벨업 → 체력(피자)을 한 줄씩 차례로 알려 준다.
 * 다 보면 브라우저에 기억해서(DONE_KEY) 다음 판부터는 나오지 않는다. 판이 중간에 끝나면 다음 판에서 처음부터 다시 나온다.
 *
 * 화면(DOM)과 저장소를 쓰지 않는 순수한 상태 기계라 단위 테스트에서 검사한다. 판정은 아무것도 하지 않는다:
 * 언제 다음 줄로 넘어갈지를 화면에 보이는 것(움직였는지, 경험치·레벨)으로 정할 뿐이다 (서버 권위와 상관없다).
 */

/** 다 봤는지 기억하는 브라우저 저장소의 키 (값 '1') */
export const GUIDE_DONE_KEY = 'guide-done';

export type GuideStep = 'move' | 'goal' | 'gems' | 'levelup' | 'heal';
export const GUIDE_STEPS: readonly GuideStep[] = ['move', 'goal', 'gems', 'levelup', 'heal'];

/** 키보드로 하는 기기의 첫 줄. 휴대폰에는 없는 키를 말하지 않게 따로 둔다 (첫 화면의 조작 안내와 같은 기준: main.ts) */
export const GUIDE_MOVE_KEYS = '⌨️ 방향키나 WASD 로 움직여요. 무기는 저절로 쏴요';

/** 안내 문구 (쉬운 말로, 한 줄에 하나) */
export const GUIDE_TEXT: Record<GuideStep, string> = {
  move: '👆 화면을 끌면 움직여요. 무기는 저절로 쏴요',
  // 목표는 움직이는 법 바로 뒤에: 첫 판은 짧게 끝나기 쉬워서, 뒤에 두면 못 보고 끝난다. 할 일이 없는 줄이라 가장 짧게 적는다
  goal: `🌙 ${STAGE_TIME / 60}분을 버티면 퇴근이에요!`,
  gems: '💎 버그를 잡으면 경험치가 떨어져요. 가까이 가면 주워져요',
  levelup: '⬆️ 경험치가 차면 레벨업! 강화를 하나 골라요',
  // 자석과 보물상자는 떨어질 때의 알림이 말한다. 체력은 깎이는 까닭과 채우는 법을 아무도 말해 주지 않는다 (1.2.0)
  heal: '🍕 버그에 닿으면 체력이 깎여요. 피자를 주우면 다시 차요',
};

/** 한 줄을 적어도 이만큼은 보여 주고(읽을 틈), 아무리 길어도 이만큼만 보여 준다 (초) */
const MIN_SHOW = 3;
const MAX_SHOW = 10;
/** 움직이기: 이만큼 움직여 보면 다음 줄로 (초) */
const MOVE_ENOUGH = 1.5;
/** 체력 줄은 할 일이 없으니 이만큼 보여 주고 끝낸다 (초) */
const HEAL_SHOW = 6;

/** 붉은 자리(1.2.0)를 처음 만났을 때의 한 줄과, 그것을 보여 줬는지 기억하는 키 (값 '1') */
export const DANGER_DONE_KEY = 'danger-done';
export const DANGER_TEXT = '🟥 붉은 자리는 곧 터져요. 걸어서 나와요';
const DANGER_SHOW = 5;

/**
 * 예고 공격을 처음 본 순간 뜨는 한 줄. 첫 판 안내의 차례와 상관없이 그때 바로 뜬다 (피하는 법은 지금 필요하다).
 * 안내를 이미 다 본 사람에게도 한 번은 나온다: 1.1.1 까지는 없던 공격이다
 */
export class DangerTip {
  private left = 0;

  constructor(private seen: boolean) {}

  get text(): string | null {
    return this.left > 0 ? DANGER_TEXT : null;
  }

  /** dt: 흐른 시간(초. 멈춰 있으면 0), danger: 붉은 자리가 화면에 있다. 방금 처음 떴으면 true (그때 봤다고 기억한다) */
  update(dt: number, danger: boolean): boolean {
    if (this.left > 0) this.left -= Math.min(0.5, Math.max(0, dt));
    if (this.seen || !danger || !(dt > 0)) return false;
    this.seen = true;
    this.left = DANGER_SHOW;
    return true;
  }
}

/** 한 프레임에 안내가 보는 것 */
export interface GuideView {
  /** 지난 프레임에서 흐른 시간(초). 게임이 멈춰 있거나(선택창·메뉴) 쓰러져 있으면 0 을 넘긴다 */
  dt: number;
  /** 이번 프레임에 움직이려고 했는지 (조이스틱·방향키) */
  moving: boolean;
  /** 지금 레벨과 경험치 (스냅샷) */
  level: number;
  xp: number;
}

export class Guide {
  /** 지금 보여 주는 줄의 순서 (GUIDE_STEPS 의 길이면 끝났다) */
  private at = 0;
  /** 지금 줄을 보여 준 시간과, 그동안 움직인 시간 (초) */
  private shown = 0;
  private moved = 0;

  /** 이미 다 봤으면 처음부터 끝난 상태로 만든다. keys: 키보드로 하는 기기 */
  constructor(done = false, private readonly keys = false) {
    if (done) this.at = GUIDE_STEPS.length;
  }

  get done(): boolean {
    return this.at >= GUIDE_STEPS.length;
  }

  /** 지금 보여 줄 줄 (끝났으면 null) */
  get step(): GuideStep | null {
    return GUIDE_STEPS[this.at] ?? null;
  }

  get text(): string | null {
    const s = this.step;
    if (s === 'move' && this.keys) return GUIDE_MOVE_KEYS;
    return s ? GUIDE_TEXT[s] : null;
  }

  /** 한 프레임 진행. 이번에 안내가 막 끝났으면 true (그때 다 봤다고 기억한다) */
  update(v: GuideView): boolean {
    if (this.done) return false;
    const dt = Number.isFinite(v.dt) && v.dt > 0 ? Math.min(v.dt, 0.5) : 0;
    this.shown += dt;
    if (v.moving) this.moved += dt;
    if (!this.finished(v)) return false;
    this.at++;
    // 첫 선물 덕에 첫 레벨업은 2~3초에 온다: 차례가 왔을 때 이미 해 본 것이면 읽을 틈도 쓰지 않고 넘긴다
    if (this.step === 'levelup' && v.level > 1) this.at++;
    this.shown = 0;
    this.moved = 0;
    return this.done;
  }

  /** 지금 줄을 넘겨도 되는지 */
  private finished(v: GuideView): boolean {
    if (this.shown >= MAX_SHOW) return true;
    if (this.shown < MIN_SHOW) return false;
    switch (this.step) {
      case 'move':
        return this.moved >= MOVE_ENOUGH;
      case 'gems':
        return v.xp > 0 || v.level > 1;
      case 'levelup':
        return v.level > 1;
      case 'heal':
        return this.shown >= HEAL_SHOW;
      default:
        return true;
    }
  }
}
