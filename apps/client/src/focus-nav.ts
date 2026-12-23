/**
 * 창의 카드를 키보드로 고르기 (1.2.0): 1~4 (숫자판 포함) 바로 고름, 방향키·WASD 로 초점 옮기기, R 새로고침.
 * Enter·Space 는 여기서 다루지 않는다: 초점이 있는 카드(진짜 버튼)를 브라우저가 누른다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다): 무엇을 할지만 정하고, 하는 것은 main.ts 의 선택창이 한다.
 */
export type OfferKey = { do: 'pick'; at: number } | { do: 'focus'; at: number } | { do: 'reroll' };

const STEP: Readonly<Record<string, 'left' | 'right' | 'up' | 'down'>> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
};

/** code: KeyboardEvent.code, count: 카드 수, focused: 지금 초점이 있는 카드 (없으면 -1), columns: 한 줄의 카드 수. 할 일이 없으면 null */
export function offerKeyOf(code: string, count: number, focused: number, columns: number): OfferKey | null {
  if (count < 1) return null;
  if (code === 'KeyR') return { do: 'reroll' };
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1];
  if (digit) {
    const at = Number(digit) - 1;
    return at < count ? { do: 'pick', at } : null;
  }
  const dir = Object.hasOwn(STEP, code) ? STEP[code]! : null;
  if (!dir) return null;
  const back = dir === 'left' || dir === 'up';
  // 아직 아무 카드에도 없으면: 앞으로 가는 키는 첫 카드, 뒤로 가는 키는 마지막 카드
  if (focused < 0 || focused >= count) return { do: 'focus', at: back ? count - 1 : 0 };
  const wide = Math.max(1, Math.min(count, columns));
  // 한 줄뿐이거나 한 칸씩 쌓였으면 네 방향이 모두 앞뒤다. 여러 줄이면 위아래는 같은 칸의 윗줄·아랫줄 (없으면 그대로)
  if (wide === 1 || wide === count || dir === 'left' || dir === 'right') return { do: 'focus', at: (focused + (back ? count - 1 : 1)) % count };
  const at = focused + (back ? -wide : wide);
  return { do: 'focus', at: at < 0 || at >= count ? focused : at };
}

/** 카드가 새로 뜬 뒤 누르기를 받지 않는 시간(ms) */
export const OFFER_GUARD_MS = 400;
/** 앞의 창이 닫힌 지 이만큼 안에 뜬 창은 연타가 이어지는 중일 수 있다 (상자 창을 톡톡 닫던 손가락): 그 창에서만 누를 때마다 미룬다 */
export const CHAIN_MS = 600;
/** 그때 막는 동안 또 누르면 거기서부터 이만큼 더: 상자 창을 톡톡 닫던 손가락의 다음 누르기(0.13~0.3초 간격)가 읽지도 않은 카드를 고르지 않게 */
const GUARD_MORE_MS = 350;
/** 아무리 눌러도 이만큼까지만 막는다 (창이 눌리지 않는 것처럼 보이지 않게). 결정은 되돌릴 수 없어 조금 더 */
const GUARD_MAX_MS = 1000;
const GUARD_MAX_ADR_MS = 1500;

/**
 * 막는 동안 또 눌렀을 때 언제부터 받을지. from: 창이 뜬 때, ready: 지금까지 정해진 때, now: 누른 때 (모두 ms),
 * chain: 앞의 창에 바로 이어서 뜬 창 (CHAIN_MS). 아니면 미루지 않는다: 카드를 빨리 고르는 사람의 두세 번째 누르기를 버리지 않게 */
export const guardUntil = (from: number, ready: number, now: number, adr: boolean, chain: boolean): number =>
  !chain || now >= ready ? ready : Math.max(ready, Math.min(from + (adr ? GUARD_MAX_ADR_MS : GUARD_MAX_MS), now + GUARD_MORE_MS));

/**
 * 창에서 받을 키누름인지. 누르고 있던 키의 되풀이(창이 뜨기 전부터 누르고 있던 것도 되풀이로 온다)와
 * 브라우저의 단축키(Ctrl·Cmd·Alt 와 함께)는 받지 않는다
 */
export const freshKey = (e: { repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean => !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey;
