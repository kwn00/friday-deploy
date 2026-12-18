import type { AchievementEntry } from './achievements';

/**
 * 업적 오버레이 (0.9.0). 도감(codex-screen.ts)과 같은 방식: 타이틀 화면 위에 겹쳐 뜨는 읽기 전용 화면이다.
 * 이름과 설명은 코드에 든 고정 문자열이지만, 다른 화면과 같은 규칙으로 textContent 로만 넣는다.
 */

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export class AchievementsScreen {
  private readonly root = document.getElementById('screen-achv') as HTMLElement;
  private readonly body = document.getElementById('achv-body') as HTMLElement;
  private readonly count = document.getElementById('achv-count') as HTMLElement;
  private readonly closeBtn = document.getElementById('btn-achv-close') as HTMLButtonElement;
  private readonly okBtn = document.getElementById('btn-achv-ok') as HTMLButtonElement;
  private opener: HTMLElement | null = null;

  /** behind: 열려 있는 동안 포커스/읽기에서 빼 둘 뒤 화면들 */
  constructor(private readonly behind: HTMLElement[]) {
    this.closeBtn.addEventListener('click', () => this.close());
    this.okBtn.addEventListener('click', () => this.close());
    // 배경(패널 바깥)을 눌러도 닫는다
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    this.root.addEventListener('keydown', (e) => {
      // 오버레이 안에서만 Tab 을 돌린다
      if (e.key !== 'Tab') return;
      const first = this.closeBtn;
      const last = this.okBtn;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(entries: AchievementEntry[]): void {
    const done = entries.filter((x) => x.done).length;
    this.count.textContent = `${done}/${entries.length}`;
    this.body.replaceChildren(
      ...entries.map((x) => {
        const li = node('li', x.done ? 'achv__item' : 'achv__item achv__item--todo');
        const icon = node('span', 'achv__icon', x.icon);
        icon.setAttribute('aria-hidden', 'true');
        li.append(icon, node('span', 'achv__name', x.done ? `${x.name} ✓` : x.name), node('span', 'achv__text', x.desc));
        if (x.reward) li.append(node('span', 'achv__reward', x.reward));
        // 화면 낭독기: 이뤘는지를 글로 (✓ 와 흐린 색은 보이기만 한다)
        li.setAttribute('aria-label', `${x.name}${x.done ? ' (이룸)' : ' (아직)'}: ${x.desc}${x.reward ? `, ${x.reward}` : ''}`);
        return li;
      }),
    );
    if (!this.isOpen) {
      this.opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      this.root.classList.remove('hidden');
      for (const b of this.behind) b.inert = true;
    }
    this.body.scrollTop = 0;
    this.okBtn.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.add('hidden');
    for (const b of this.behind) b.inert = false;
    const back = this.opener;
    this.opener = null;
    if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) document.activeElement.blur();
    if (back && back.isConnected && back.getClientRects().length > 0) back.focus({ preventScroll: true });
  }
}
