/**
 * 화면 아래쪽 알림의 차례. 알림 자리는 하나뿐이라, 꼭 봐야 하는 알림(pinned: 업적·해금, 진화, 30분 경고, 동료의 연결 소식)이
 * 겹치면 서로 덮지 않게 줄을 세워 하나씩 보여 준다.
 *
 * - 가벼운 알림(minor: 자석, 체력 채우기)은 꼭 봐야 하는 알림이 떠 있으면 띄우지 않는다.
 * - 보통 알림(아이템이 놓였다, 상자를 열었다)은 꼭 봐야 하는 알림이 끝나기를 잠깐 기다린다. 가장 새 것 하나만, 늦었으면 버린다.
 * - 급한 알림(urgent: 30분 경고)은 기다리지 않고 바로 뜬다. 막 떠 있던 알림은 그 뒤에 다시 보여 준다.
 * - 기다리는 알림이 있으면 지금 것을 짧게 보여 준다: 늦은 소식이 줄에 한참 남지 않게.
 * - 창이 알림을 가리고 있으면 시계를 세워 둔다 (hold): 창 뒤에서 다 지나가지 않고, 창이 닫힌 뒤에 마저 보인다.
 *
 * 이 파일은 화면(DOM)과 시계를 쓰지 않는다 (단위 테스트에서 검사한다). 시각은 부르는 쪽(main.ts)이 넘긴다 (ms).
 */

/** 알림의 종류: 아이템·업적 소식(내가 쓰러지면 치운다) / 동료의 연결 소식(관전 중에도 보여 준다) */
export type ToastKind = 'item' | 'peer';

export interface ToastOptions {
  /** 자주 올 수 있는 가벼운 알림 */
  minor?: boolean;
  /** 다른 알림에 덮이지 않는다 (동료의 연결 소식은 언제나) */
  pinned?: boolean;
  /** 기다리지 않고 바로 (pinned 이기도 하다) */
  urgent?: boolean;
  /** 같은 열쇠의 새 소식은 옛 소식을 대신한다 (같은 동료가 끊겼다 바로 돌아오면 "끊겼어요"는 이미 틀린 말이다) */
  key?: string;
}

/** 알림을 띄우는 함수의 모양 (main.ts 의 toast). 새 화면 파일들이 넘겨받아 쓴다 */
export type ToastFn = (text: string, kind?: ToastKind, opts?: ToastOptions) => void;

/** 알림 하나를 보여 주는 시간 */
export const TOAST_MS = 3200;
/** 뒤에 기다리는 알림이 있을 때 (한 줄을 읽을 만큼) */
export const TOAST_QUEUED_MS = 2000;
/** 기다릴 수 있는 알림 수. 넘으면 가장 오래 기다린 것을 버린다 */
export const TOAST_WAITING = 4;
/** 이보다 오래 기다린 알림은 늦은 소식이라 버린다: 보통 알림 / 꼭 봐야 하는 알림 */
const STALE_MS = 3000;
const STALE_PINNED_MS = 10_000;
/** 급한 알림에 밀려난 알림이 이만큼도 떠 있지 못했으면 다시 보여 준다 */
const SEEN_MS = 1000;
/** 창에 가려질 때 이만큼도 남지 않은 알림은 다 본 것으로 친다: 창이 닫힌 뒤에 깜빡 떴다 사라지지 않게 */
const BLINK_MS = 600;

interface Entry {
  text: string;
  kind: ToastKind;
  pinned: boolean;
  key: string | undefined;
  /** 알림이 생긴 시각 */
  at: number;
}

export class Toasts {
  private cur: Entry | null = null;
  /** 지금 알림을 띄운 시각 */
  private since = 0;
  /** 기다리는 알림. 꼭 봐야 하는 것이 앞, 보통 알림은 맨 뒤에 하나만 */
  private wait: Entry[] = [];
  /** 시계를 세운 시각 (가는 중이면 null) */
  private held: number | null = null;

  /** 창이 알림을 가렸다(true)·걷혔다(false). 가려져 있는 동안 온 알림도 줄을 서고, 모두 그동안을 빼고 센다 */
  hold(on: boolean, now: number): void {
    if (on === (this.held !== null)) return;
    if (on) {
      if (this.cur && this.end() - now < BLINK_MS) this.cur = null;
      this.advance(now);
      this.held = now;
      return;
    }
    const away = now - this.held!;
    this.held = null;
    this.since += away;
    for (const w of this.wait) w.at += away;
  }

  /** 이 열쇠의 알림을 치운다: 이미 지난 말이 됐다 ('다음 보물상자에서 진화' 는 그 상자를 열면 끝이다) */
  drop(key: string, now: number): void {
    this.wait = this.wait.filter((w) => w.key !== key);
    if (this.cur?.key === key) this.cur = null;
    this.advance(this.held ?? now);
  }

  /** 새 알림. 바로 뜰지, 기다릴지, 버릴지 정한다 */
  push(text: string, kind: ToastKind, opts: ToastOptions, at: number): void {
    const now = this.held ?? at;
    this.advance(now);
    const entry: Entry = { text, kind, pinned: kind === 'peer' || opts.pinned === true || opts.urgent === true, key: opts.key, at: now };
    if (opts.key !== undefined) {
      this.wait = this.wait.filter((w) => w.key !== opts.key);
      if (this.cur?.key === opts.key) return this.show(entry, now);
    }
    if (!this.cur?.pinned) return this.show(entry, now);
    // 여기부터는 꼭 봐야 하는 알림이 떠 있다
    if (opts.minor) return;
    if (opts.urgent) {
      if (now - this.since < SEEN_MS) this.wait.unshift(this.cur);
      this.show(entry, now);
    } else if (entry.pinned) {
      const at = this.wait.findIndex((w) => !w.pinned);
      this.wait.splice(at < 0 ? this.wait.length : at, 0, entry);
    } else {
      this.wait = [...this.wait.filter((w) => w.pinned), entry];
    }
    // 넘치면 보통 알림(언제나 맨 뒤)을 먼저 버리고, 없으면 가장 오래 기다린 것을 버린다
    while (this.wait.length > TOAST_WAITING) {
      if (this.wait.at(-1)!.pinned) this.wait.shift();
      else this.wait.pop();
    }
  }

  /** 지금 띄울 알림과 다음에 바뀔 때까지 남은 시간(ms). 없으면 null */
  at(clock: number): { text: string; kind: ToastKind; left: number } | null {
    const now = this.held ?? clock;
    this.advance(now);
    if (!this.cur) return null;
    return { text: this.cur.text, kind: this.cur.kind, left: this.end() - now };
  }

  /** 내가 쓰러졌다: 아이템·업적 소식은 치우고 동료의 연결 소식만 남긴다. 치운 것이 있으면 true */
  dropItems(clock: number): boolean {
    const now = this.held ?? clock;
    const waiting = this.wait.length;
    this.wait = this.wait.filter((w) => w.kind === 'peer');
    const shown = this.cur?.kind === 'item';
    if (shown) this.cur = null;
    this.advance(now);
    return shown || this.wait.length !== waiting;
  }

  /** 모두 치운다 (판이 끝났거나, 새 판이거나, 타이틀로 나갔다) */
  clear(): void {
    this.cur = null;
    this.wait = [];
  }

  private show(entry: Entry, now: number): void {
    this.cur = entry;
    this.since = now;
  }

  private end(): number {
    return this.since + (this.wait.length > 0 ? TOAST_QUEUED_MS : TOAST_MS);
  }

  /** 지금 알림이 다 됐으면 다음 것으로 (늦은 것은 건너뛴다) */
  private advance(now: number): void {
    if (this.cur && now < this.end()) return;
    this.cur = null;
    for (let next = this.wait.shift(); next; next = this.wait.shift()) {
      if (now - next.at <= (next.pinned ? STALE_PINNED_MS : STALE_MS)) return this.show(next, now);
    }
  }
}
