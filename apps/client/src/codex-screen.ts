import { codexProgress, codexSections, type Codex } from './codex';

/**
 * 도감 오버레이 (0.6.0). 새 소식(notes.ts)과 같은 방식: 타이틀 화면 위에 겹쳐 뜨는 읽기 전용 화면이다.
 * 이름과 설명은 코드에 든 고정 문자열이지만, 다른 화면과 같은 규칙으로 textContent 로만 넣는다.
 */

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export class CodexScreen {
  private readonly root = document.getElementById('screen-codex') as HTMLElement;
  private readonly body = document.getElementById('codex-body') as HTMLElement;
  private readonly count = document.getElementById('codex-count') as HTMLElement;
  private readonly closeBtn = document.getElementById('btn-codex-close') as HTMLButtonElement;
  private readonly okBtn = document.getElementById('btn-codex-ok') as HTMLButtonElement;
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
      const items = [this.closeBtn, this.body, this.okBtn];
      const first = items[0]!;
      const last = items[items.length - 1]!;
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

  open(codex: Codex): void {
    const { found, total } = codexProgress(codex);
    this.count.textContent = `${found}/${total}`;
    this.body.replaceChildren(
      ...codexSections(codex).map((sec) => {
        const box = node('section', 'codex__section');
        const head = node('h3', 'codex__head');
        head.append(node('span', '', sec.title), node('span', 'codex__num', `${sec.found}/${sec.total}`));
        const list = node('ul', 'codex__list');
        for (const x of sec.entries) {
          const li = node('li', x.found ? 'codex__item' : 'codex__item codex__item--unknown');
          li.append(node('span', 'codex__icon', x.icon), node('span', 'codex__name', x.name));
          if (x.text) li.append(node('span', 'codex__text', x.text));
          list.append(li);
        }
        box.append(head, list);
        return box;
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
