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

/**
 * 창에서 받을 키누름인지. 누르고 있던 키의 되풀이(창이 뜨기 전부터 누르고 있던 것도 되풀이로 온다)와
 * 브라우저의 단축키(Ctrl·Cmd·Alt 와 함께)는 받지 않는다
 */
export const freshKey = (e: { repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean => !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey;
