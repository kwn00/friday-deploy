/**
 * 초대 링크로 들어온 사람의 첫 화면 (1.2.0): 친구의 방에 들어가려고 온 사람이다. 참가 줄을 버튼들 맨 위로 옮겨 큰 초록 버튼
 * '👥 방에 들어가기' 하나로 만들고, 혼자 하기는 그 아래의 보통 버튼이 된다. 방 코드는 이미 채워져 있으니 칸은 감춘다
 * (그 방이 없어졌으면 보통 첫 화면으로 되돌리므로, 그때 코드를 고칠 수 있다).
 * 새 버튼을 만들지 않고 있던 줄을 옮긴다: 누르면 하는 일, 켜고 끄는 규칙(setPhase), 낮은 가로 화면의 자리(style.css)가 그대로 따라온다
 */
export interface InvitedHost {
  solo: HTMLButtonElement;
  join: HTMLButtonElement;
}

/** 되돌릴 때 쓸 참가 버튼의 원래 내용. 초대받은 모습이 아니면 null */
let label: Node[] | null = null;

/** code: 초대받은 방 코드. null 이면 보통 첫 화면으로 되돌린다 (방에 들어갔거나, 그 방이 없어졌다) */
export function paintInvited({ solo, join }: InvitedHost, code: string | null): void {
  const on = code !== null;
  const row = join.parentElement;
  const buttons = solo.parentElement;
  if (on === (label !== null) || !row || !buttons) return;
  if (on) {
    label = [...join.childNodes];
    join.textContent = '👥 방에 들어가기';
    buttons.before(row);
  } else {
    join.replaceChildren(...label!);
    label = null;
    buttons.after(row);
  }
  for (const other of row.children) if (other !== join) other.classList.toggle('hidden', on);
  row.classList.toggle('join--invited', on);
  join.classList.toggle('btn--primary', on);
  solo.classList.toggle('btn--primary', !on);
}
