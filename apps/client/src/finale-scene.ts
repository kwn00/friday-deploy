import { STAGE_TIME, type Snapshot } from '@friday-deploy/shared';
import { bannerOn, type Banner } from './banner';
import type { EndFacts, EndScene, SceneStage } from './end-scene';
import type { WorldLayer, WorldView } from './layers';
import type { Renderer } from './render';
import { DEPLOY_SHAKE, OUTAGE_NOTICE, SKIP_AFTER, countdownOf, crossed, dawnAlpha, winFrame, winLog } from './scene-time';
import type { SfxId } from './sounds';
import type { ToastFn } from './toasts';

/**
 * 끝으로 가는 화면 (1.2.0): 25분부터 바닥이 새벽빛으로 물들고, 29:50 부터 큰 숫자를 세고, 30:00 에 버그가 가까운 것부터 차례로 터진다.
 * 모두 시간과 스냅샷으로 안다 (서버가 따로 알려 주지 않는다). 시간표는 scene-time.ts 의 순수 함수다
 */
export interface FinaleHost {
  /** 가운데 위의 큰 숫자 (index.html 의 #finale-count)와 띠 (#hud-banner. boss-card.ts 와 같이 쓴다). 처음에는 hidden 이다 */
  count: HTMLElement;
  banner: HTMLElement;
  toast: ToastFn;
  /** 'countdown' */
  play: (id: SfxId) => void;
  /** 못 이긴 판의 30:00 에 화면을 흔들고 파편을 낼 때 (render.ts) */
  renderer: Renderer;
}

/** 못 이긴 판의 30:00 뒤에 종이 가루가 내리는 시간 (ms). 월요일 아침이 오기 조금 전에 그친다 */
const PARTY_MS = 5000;

/** 이긴 장면이 도는 중: 마지막 스냅샷의 30:00 을 못 이긴 판의 장면으로 한 번 더 그리지 않는다 */
let winning = false;

export class FinaleView implements WorldLayer {
  private readonly banner: Banner;
  /** 마지막으로 받은 시간 (받은 순간의 일: 알림과 숫자)과, 마지막으로 그린 장면 (보이는 순간의 일: 30:00) */
  private time: number | null = null;
  private shown: Snapshot | null = null;
  private count = 0;
  private partyUntil = 0;

  constructor(private readonly host: FinaleHost) {
    this.banner = bannerOn(host.banner);
  }

  /** 스냅샷을 받을 때마다 */
  snapshot(s: Snapshot, _now: number): void {
    const was = this.time;
    this.time = s.time;
    if (was !== null && crossed(was, s.time, OUTAGE_NOTICE)) this.host.toast('🚨 장애 알림이 쏟아져요', 'item', { urgent: true });
    const n = countdownOf(s.time);
    if (n === this.count) return;
    this.count = n;
    const { count } = this.host;
    count.classList.add('hidden');
    if (n === 0) return;
    count.textContent = String(n);
    count.classList.toggle('fx__count--last', n <= 3);
    // 숫자마다 튀어나오는 움직임을 처음부터
    void count.offsetWidth;
    count.classList.remove('hidden');
    this.host.play('countdown');
  }

  /** 프레임마다 (숫자 세기) */
  frame(now: number): void {
    this.banner.frame(now);
    if (this.partyUntil > 0 && now >= this.partyUntil) {
      this.partyUntil = 0;
      this.host.renderer.celebrate(false);
    }
  }

  /** 새벽빛은 바닥 바로 위에. 30:00 을 넘는 장면이 보이는 순간도 여기서 안다 */
  floor(v: WorldView): void {
    const alpha = dawnAlpha(v.curr.time);
    if (alpha > 0) {
      v.ctx.globalAlpha = alpha;
      v.ctx.fillStyle = '#fab387';
      v.ctx.fillRect(0, 0, v.ctx.canvas.width, v.ctx.canvas.height);
      v.ctx.globalAlpha = 1;
    }
    // 30:00 뒤 월요일 아침이 오기까지: 화면 아래에서 아침빛이 올라왔다가 사그라든다
    const left = this.partyUntil - v.now;
    if (left > 0) {
      const { width, height } = v.ctx.canvas;
      const sky = v.ctx.createLinearGradient(0, height, 0, height * 0.15);
      sky.addColorStop(0, '#fab387');
      sky.addColorStop(0.45, 'rgba(249,226,175,0.45)');
      sky.addColorStop(1, 'rgba(249,226,175,0)');
      v.ctx.globalAlpha = 0.6 * Math.min(1, left / 1500, (PARTY_MS - left) / 900);
      v.ctx.fillStyle = sky;
      v.ctx.fillRect(0, 0, width, height);
      v.ctx.globalAlpha = 1;
    }
    const was = this.shown;
    this.shown = v.curr;
    if (!winning && was && was !== v.curr && crossed(was.time, v.curr.time, STAGE_TIME)) this.deploy(was, v);
  }

  /** 못 이긴 판의 30:00: 버그가 모두 터지고 배포는 끝났다. 월요일 아침은 몇 초 뒤에 온다 */
  private deploy(was: Snapshot, v: WorldView): void {
    const r = this.host.renderer;
    r.purge(was.e, v.cx, v.cy, v.now);
    r.whiteout(v.now);
    r.shake(DEPLOY_SHAKE, v.now);
    r.celebrate(true);
    this.partyUntil = v.now + PARTY_MS;
    this.banner.show('DEPLOY SUCCEEDED', v.now, { sub: '30분을 버텼어요!', big: true, ms: 3600, at: v.now + 200 });
    this.host.play('deploy');
  }

  reset(): void {
    this.time = null;
    this.shown = null;
    this.count = 0;
    if (this.partyUntil > 0) this.host.renderer.celebrate(false);
    this.partyUntil = 0;
    this.host.count.classList.add('hidden');
    this.banner.hide();
  }
}

/** 이긴 판이 끝나는 장면 (4.5초): 남은 버그가 차례로 터지고, 해가 뜨고, 배포 기록이 한 줄씩 찍힌다 */
export function winScene(f: EndFacts, stage: SceneStage): EndScene | null {
  const { overlay, renderer, sound, calm } = stage;
  const make = (tag: string, cls: string, text = ''): HTMLElement => {
    const n = document.createElement(tag);
    n.className = cls;
    n.textContent = text;
    return n;
  };
  const sun = make('div', 'win__sun');
  const light = make('div', 'win__light');
  const title = make('strong', 'win__title', 'DEPLOY SUCCEEDED');
  const log = make('div', 'win__log');
  const lines = winLog(f.last.me.kills).map((t) => make('p', 'win__line', t));
  log.append(...lines);
  const box = make('div', 'win__box');
  box.append(title, log);
  overlay.replaceChildren(light, sun, box);
  overlay.classList.add('scene--win');
  overlay.classList.remove('hidden');
  document.documentElement.classList.add('in-scene', 'in-scene--win');
  winning = true;
  renderer.purge(f.last.e, f.last.view[0], f.last.view[1], f.now);
  renderer.whiteout(f.now);
  renderer.shake(DEPLOY_SHAKE, f.now);
  renderer.celebrate(true, true);
  sound.playMusic(null);
  sound.play('deploy');
  let shown = -1;
  return {
    frame(now) {
      const k = winFrame(now - f.now, calm);
      light.style.opacity = String(k.sun);
      sun.style.opacity = String(Math.min(1, k.sun * 2));
      sun.style.transform = `translate(-50%, ${Math.round((1 - k.sun) * 60)}%)`;
      title.style.visibility = k.title ? 'visible' : 'hidden';
      title.style.transform = `scale(${k.scale.toFixed(3)})`;
      if (k.lines !== shown) {
        shown = k.lines;
        log.style.visibility = shown > 0 ? 'visible' : 'hidden';
        lines.forEach((l, i) => (l.style.visibility = i < shown ? 'visible' : 'hidden'));
      }
      return k.done;
    },
    skip: (now) => now - f.now >= SKIP_AFTER,
    stop() {
      winning = false;
      renderer.celebrate(false);
      overlay.replaceChildren();
      overlay.classList.remove('scene--win');
      overlay.classList.add('hidden');
      document.documentElement.classList.remove('in-scene', 'in-scene--win');
    },
  };
}
