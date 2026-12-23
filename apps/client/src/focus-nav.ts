/**
 * 창의 카드를 키보드로 고르기 (1.2.0): 1~4 (숫자판 포함) 바로 고름, 방향키·WASD 로 초점 옮기기, R 새로고침.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다): 무엇을 할지만 정하고, 하는 것은 main.ts 의 선택창이 한다.
 *
 * 뼈대: 아무 키도 받지 않는다 (5갈래가 채운다)
 */
export type OfferKey = { do: 'pick'; at: number } | { do: 'focus'; at: number } | { do: 'reroll' };

/** code: KeyboardEvent.code, count: 카드 수, focused: 지금 초점이 있는 카드 (없으면 -1), columns: 한 줄의 카드 수. 할 일이 없으면 null */
export function offerKeyOf(_code: string, _count: number, _focused: number, _columns: number): OfferKey | null {
  return null;
}
