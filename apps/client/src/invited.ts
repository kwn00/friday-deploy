/**
 * 초대 링크로 들어온 사람의 첫 화면 (1.2.0): 친구의 방에 들어가려고 온 사람이다. 맨 위의 큰 초록 버튼을 '👥 방에 들어가기' 로 바꾸고,
 * 혼자 하기는 그 아래의 보통 버튼이 된다. 방 코드 칸은 제자리에 남는다 (코드를 고쳐 다른 방에 갈 수 있다).
 * 버튼을 새로 만들지 않고 참가 버튼을 그 자리로 옮긴다: 누르면 하는 일과 켜고 끄는 규칙(setPhase)이 그대로 따라온다
 */
export interface InvitedHost {
  solo: HTMLButtonElement;
  join: HTMLButtonElement;
}

/** 되돌릴 때 쓸 참가 버튼의 원래 자리와 내용. 초대받은 모습이 아니면 null */
let home: { parent: ParentNode & Node; children: Node[] } | null = null;

/** code: 초대받은 방 코드. null 이면 보통 첫 화면으로 되돌린다 (방에 들어갔거나, 그 방이 없어졌다) */
export function paintInvited({ solo, join }: InvitedHost, code: string | null): void {
  if ((code !== null) === (home !== null)) return;
  if (code !== null) {
    if (!join.parentNode) return;
    home = { parent: join.parentNode, children: [...join.childNodes] };
    join.textContent = '👥 방에 들어가기';
    solo.before(join);
  } else if (home) {
    join.replaceChildren(...home.children);
    home.parent.appendChild(join);
    home = null;
  }
  join.classList.toggle('btn--primary', code !== null);
  solo.classList.toggle('btn--primary', code === null);
}
