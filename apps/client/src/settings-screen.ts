import type { Settings } from './settings';

/**
 * 설정 화면 (1.2.0). 메뉴 위에 겹쳐 뜬다. 바꾸면 바로 적용하고 저장한다. 빈 영역은 index.html 의 #screen-settings.
 *
 * 뼈대: 여는 버튼이 아직 없다 (5갈래가 채운다)
 */
export interface SettingsHost {
  /** 하나 바뀔 때마다 (저장하고, 렌더러와 소리에 적용한다) */
  change: (next: Settings) => void;
}

export class SettingsScreen {
  private readonly root = document.getElementById('screen-settings') as HTMLElement;

  /** behind: 열려 있는 동안 포커스/읽기에서 빼 둘 뒤 화면들 */
  constructor(
    private readonly behind: HTMLElement[],
    private readonly host: SettingsHost,
  ) {}

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(_now: Settings): void {}

  close(): void {
    this.root.classList.add('hidden');
  }
}
