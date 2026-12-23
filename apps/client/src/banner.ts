/**
 * 가운데의 큰 띠 한 줄 (1.2.0. index.html 의 #hud-banner): 보스를 쓰러뜨림, 전면 장애의 단계, 30:00.
 * 자리가 하나라 boss-card.ts 와 finale-scene.ts 가 이것 하나를 같이 쓴다 (bannerOn). 문구는 textContent 로만 넣는다
 */
export interface BannerOptions {
  /** 아래의 작은 줄 */
  sub?: string;
  ms?: number;
  /** 더 큰 띠 (결전을 이겼을 때, 30:00) */
  big?: boolean;
  /** 좋은 소식(초록)이 아니라 경고 (전면 장애의 단계) */
  alarm?: boolean;
  /** 이 시각(ms)에 뜬다: 보이는 장면은 받은 장면보다 조금 뒤다 */
  at?: number;
}

interface Item {
  text: string;
  sub: string;
  big: boolean;
  alarm: boolean;
  at: number;
  until: number;
}

const SHOW_MS = 1900;

export class Banner {
  private item: Item | null = null;
  private shown = false;

  constructor(private readonly el: HTMLElement) {}

  /** 띄운다. 큰 띠가 떠 있는 동안에는 작은 것이 덮지 않는다 */
  show(text: string, now: number, o: BannerOptions = {}): void {
    if (this.item?.big && !o.big && now < this.item.until) return;
    const at = o.at ?? now;
    this.hide();
    this.item = { text, sub: o.sub ?? '', big: o.big === true, alarm: o.alarm === true, at, until: at + (o.ms ?? SHOW_MS) };
  }

  /** 띠가 떠 있거나 곧 뜬다 */
  get busy(): boolean {
    return this.item !== null;
  }

  /** 같은 자리에 다른 것(보스의 이름표)이 떠 있다: 아직 안 뜬 띠는 그것이 사라진 뒤로 미룬다 (떠 있을 시간은 그대로) */
  hold(now: number): void {
    const it = this.item;
    if (!it || this.shown || now < it.at) return;
    it.until += now + 1 - it.at;
    it.at = now + 1;
  }

  frame(now: number): void {
    const it = this.item;
    if (!it) return;
    if (now >= it.until) return this.hide();
    if (this.shown || now < it.at) return;
    this.shown = true;
    const line = document.createElement('strong');
    line.textContent = it.text;
    this.el.replaceChildren(line);
    if (it.sub) {
      const sub = document.createElement('span');
      sub.textContent = it.sub;
      this.el.append(sub);
    }
    this.el.classList.toggle('fx__banner--big', it.big);
    this.el.classList.toggle('fx__banner--alarm', it.alarm);
    this.el.classList.remove('hidden');
  }

  hide(): void {
    this.item = null;
    this.shown = false;
    this.el.classList.add('hidden');
    this.el.replaceChildren();
  }
}

const made = new WeakMap<HTMLElement, Banner>();
export function bannerOn(el: HTMLElement): Banner {
  let b = made.get(el);
  if (!b) made.set(el, (b = new Banner(el)));
  return b;
}
