/**
 * 키보드 이동 입력 (WASD/방향키): 눌린 키를 모아 이동 방향을 만든다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 키 이벤트를 받는 것은 input.ts 가 한다.
 */

const KEYMAP: Readonly<Record<string, readonly [number, number]>> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/** 이동에 쓰는 키인지 (KeyboardEvent.code) */
export const isMoveKey = (code: string): boolean => Object.hasOwn(KEYMAP, code);

/**
 * 지금 이동 키를 어떻게 다룰지 (main.ts 가 정한다).
 * move: 판이 진행 중이고 겹친 화면이 없다. 이동으로 쓴다
 * hold: 판은 진행 중인데 메뉴·선택창 같은 겹친 화면이 떠 있다. 움직이지 않고 무엇이 눌려 있는지만 기억한다:
 *       닫히면 누르고 있던 방향으로 바로 이어서 움직이게 (자동 반복은 마지막에 누른 키만 오므로, 비워 두면 대각선이 풀린다)
 * off: 판이 아니다 (타이틀, 대기실, 결과). 기억하지도 않는다
 */
export type KeyMode = 'move' | 'hold' | 'off';

export class MoveKeys {
  private held = new Set<string>();

  /**
   * 키를 눌렀다. 이동 입력으로 받았으면 true: 그때만 브라우저의 기본 동작(스크롤 등)을 막는다.
   * 겹친 화면이 떠 있으면(hold) 기억만 하고 false: 방향키로 메뉴의 목록을 스크롤할 수 있게
   */
  down(code: string, mode: KeyMode): boolean {
    if (mode === 'off' || !isMoveKey(code)) return false;
    this.held.add(code);
    return mode === 'move';
  }

  /** 키를 뗐다 (받지 않았던 키여도 괜찮다). 겹친 화면이 떠 있는 동안에 떼도 잊는다 */
  up(code: string): void {
    this.held.delete(code);
  }

  clear(): void {
    this.held.clear();
  }

  /** 눌린 키로 만든 이동 방향 (길이 1, 아무것도 없거나 서로 지우면 0). 이동으로 쓸 때가 아니면 눌려 있어도 0 */
  dir(mode: KeyMode): { dx: number; dy: number } {
    let x = 0;
    let y = 0;
    if (mode !== 'move') return { dx: 0, dy: 0 };
    for (const k of this.held) {
      const v = KEYMAP[k];
      if (v) {
        x += v[0];
        y += v[1];
      }
    }
    x = Math.sign(x);
    y = Math.sign(y);
    const len = Math.hypot(x, y) || 1;
    return { dx: x / len, dy: y / len };
  }
}

/**
 * 판이 끝나는 장면(1.2.0. end-scene.ts)이 도는 동안 누른 키를 어떻게 할지. skip: 장면을 넘긴다 / block: 아무 일도 하지 않게 막기만 한다 / pass: 브라우저에 맡긴다 (새로고침 등).
 * 쓰러지는 순간에는 대개 이동 키를 누르고 있다: 자동 반복이나 방향을 바꿔 누른 것으로 장면이 넘어가면 키보드로 하는 사람은 장면을 볼 수 없다
 */
export function sceneKey(e: { key: string; code: string; repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): 'skip' | 'block' | 'pass' {
  if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) return 'pass';
  if (e.repeat || isMoveKey(e.code) || e.key === 'Shift') return 'block';
  return 'skip';
}
