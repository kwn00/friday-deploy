/**
 * 초대 링크로 들어온 사람의 첫 화면 (1.2.0): 큰 초록 버튼을 '👥 방에 들어가기' 로, 혼자 하기는 보통 버튼으로.
 *
 * 뼈대: 아무것도 바꾸지 않는다 (3갈래가 채운다. 버튼의 모양은 style.css 의 btn--primary 를 옮기면 된다)
 */
export interface InvitedHost {
  solo: HTMLButtonElement;
  join: HTMLButtonElement;
}

/** code: 초대받은 방 코드. null 이면 보통 첫 화면으로 되돌린다 (방에 들어갔거나 코드를 지웠다) */
export function paintInvited(_host: InvitedHost, _code: string | null): void {}
