import { icon, node } from './dom';
import { VOLUME_MAX, volumeOf, withVolume, type Settings } from './settings';

/**
 * 설정 화면 (1.2.0). 메뉴나 첫 화면 위에 겹쳐 뜬다. 바꾸면 바로 적용하고 저장한다 (확인 버튼을 기다리지 않는다).
 * 크기는 네이티브 range, 고르는 것은 네이티브 radio 라 방향키와 화면 낭독기가 그대로 된다. 모든 문자열은 textContent 로 넣는다
 */
export interface SettingsHost {
  /** 하나 바뀔 때마다 (저장하고, 렌더러와 소리에 적용한다). which: 바뀐 것 (소리는 바로 들려주려고) */
  change: (next: Settings, which: keyof Settings) => void;
  /** 진동을 쓸 수 있는 기기인지 (아니면 그 줄이 없다) */
  vibration: () => boolean;
}

/** 고르는 줄 하나: 값과 보이는 말 */
type Choice<K extends keyof Settings> = { key: K; label: string; hint: string; options: readonly [Settings[K], string][] };
const ON_OFF: readonly [boolean, string][] = [[true, '켬'], [false, '끔']];
const SHAKE: Choice<'shake'> = { key: 'shake', label: '화면 흔들림', hint: '', options: [[0, '끔'], [0.5, '약하게'], [1, '보통']] };
const FLASH: Choice<'flash'> = { key: 'flash', label: '번쩍임', hint: '맞은 버그와 큰 순간의 흰빛', options: ON_OFF };
const NUMBERS: Choice<'numbers'> = { key: 'numbers', label: '피해 숫자', hint: '', options: [['all', '모두'], ['crit', '치명타만'], ['off', '끔']] };
const VIBRATE: Choice<'vibrate'> = { key: 'vibrate', label: '진동', hint: '', options: ON_OFF };

export class SettingsScreen {
  private readonly root = document.getElementById('screen-settings') as HTMLElement;
  private readonly body = document.getElementById('settings-body') as HTMLElement;
  private readonly okBtn = document.getElementById('btn-settings-ok') as HTMLButtonElement;
  private now: Settings | null = null;
  private opener: HTMLElement | null = null;
  /** 지금 값을 줄마다 다시 그린다 (한쪽을 바꾸면 다른 쪽이 바뀌기도 한다: 모두 꺼 둔 채로 하나를 키웠을 때) */
  private paints: ((s: Settings) => void)[] = [];

  /** behind: 열려 있는 동안 포커스/읽기에서 빼 둘 뒤 화면들 */
  constructor(
    private readonly behind: HTMLElement[],
    private readonly host: SettingsHost,
  ) {
    this.okBtn.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    this.root.addEventListener('keydown', (e) => {
      // Esc 는 여기서 받는다: 크기를 움직이는 칸(input)에 초점이 있으면 main.ts 의 단축키까지 가지 않는다
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        return this.close();
      }
      // 창 안에서만 Tab 을 돌린다. radio 묶음은 고른 것 하나에만 Tab 이 멈춘다
      if (e.key !== 'Tab') return;
      const first = this.body.querySelector<HTMLElement>('input')!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        this.okBtn.focus();
      } else if (!e.shiftKey && document.activeElement === this.okBtn) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(now: Settings): void {
    if (this.isOpen) return;
    this.now = now;
    if (this.paints.length === 0) this.build();
    for (const paint of this.paints) paint(now);
    this.opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    this.root.classList.remove('hidden');
    for (const b of this.behind) b.inert = true;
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

  private set(next: Settings, which: keyof Settings): void {
    this.now = next;
    for (const paint of this.paints) paint(next);
    this.host.change(next, which);
  }

  private build(): void {
    this.body.replaceChildren(
      this.volume('sfx', '🔊', '효과음'),
      this.volume('music', '🎵', '음악'),
      this.choice(SHAKE),
      this.choice(FLASH),
      this.choice(NUMBERS),
      ...(this.host.vibration() ? [this.choice(VIBRATE)] : []),
    );
  }

  private volume(which: 'sfx' | 'music', glyph: string, label: string): HTMLElement {
    const row = node('label', 'set set--range');
    const name = node('span', 'set__label');
    name.append(icon('set__icon', glyph), ` ${label}`);
    const input = node('input', 'set__range');
    input.type = 'range';
    input.min = '0';
    input.max = String(VOLUME_MAX);
    input.step = '1';
    const value = node('b', 'set__value');
    value.setAttribute('aria-hidden', 'true');
    input.addEventListener('input', () => this.set(withVolume(this.now!, which, Number(input.value)), which));
    row.append(name, input, value);
    this.paints.push((s) => {
      const v = volumeOf(s, which);
      if (input.value !== String(v)) input.value = String(v);
      // 지나온 만큼을 채워 보인다 (브라우저마다 다른 네이티브 모양 대신)
      input.style.setProperty('--fill', `${(v / VOLUME_MAX) * 100}%`);
      input.setAttribute('aria-valuetext', v === 0 ? '끔' : `${v}`);
      value.textContent = v === 0 ? '끔' : String(v);
    });
    return row;
  }

  private choice<K extends keyof Settings>(c: Choice<K>): HTMLElement {
    const set = node('fieldset', 'set set--choice');
    set.append(node('legend', 'sr-only', c.label));
    const name = node('span', 'set__label', c.label);
    name.setAttribute('aria-hidden', 'true');
    if (c.hint) name.append(node('small', 'set__hint', c.hint));
    const tiles = node('span', 'set__tiles');
    const radios = c.options.map(([value, text]) => {
      const tile = node('label', 'set__tile');
      const radio = node('input', 'starter__radio');
      radio.type = 'radio';
      radio.name = `set-${c.key}`;
      radio.addEventListener('change', () => {
        if (radio.checked) this.set({ ...this.now!, [c.key]: value }, c.key);
      });
      tile.append(radio, node('span', 'set__name', text));
      tiles.append(tile);
      return { value, radio, tile };
    });
    set.append(name, tiles);
    this.paints.push((s) => {
      for (const r of radios) {
        const on = s[c.key] === r.value;
        r.radio.checked = on;
        r.tile.classList.toggle('set__tile--on', on);
      }
    });
    return set;
  }
}
