import { ENEMIES, ENEMY_IDS, type Snapshot } from '@friday-deploy/shared';
import type { EndFacts, EndScene, SceneStage } from './end-scene';
import { DEATH_ZOOM, SKIP_AFTER, deathFrame, killerOf, stackTrace } from './scene-time';

/**
 * 쓰러지는 장면 (1.2.0): 90ms 멈춤 → 확대와 흑백 → 나를 쓰러뜨린 버그에 동그라미 → 스택 추적 네 줄. 1.5초.
 * 30분을 넘긴 판(f.cleared)은 회색이 아니라 흰 빛으로 1초, '출근했습니다'. 시간표와 문구는 scene-time.ts 의 순수 함수다.
 * 확대와 흑백은 CSS 로 캔버스에만 건다 (그림을 다시 그리지 않는다)
 */
export function deathScene(f: EndFacts, stage: SceneStage): EndScene | null {
  const { canvas, overlay, renderer, sound, calm } = stage;
  const monday = f.cleared;
  const make = (cls: string, text = ''): HTMLElement => {
    const n = document.createElement('p');
    n.className = cls;
    n.textContent = text;
    return n;
  };
  const white = document.createElement('div');
  white.className = 'death__white';
  const box = document.createElement('div');
  box.className = monday ? 'death__monday' : 'death__trace';
  const lines = (monday ? ['출근했습니다'] : stackTrace(f.killer, f.last.time)).map((t) => make('death__line', t));
  box.append(...lines);
  const ring = document.createElement('div');
  ring.className = 'death__ring';
  overlay.replaceChildren(white, ring, box);
  overlay.classList.add('scene--death');
  overlay.classList.remove('hidden');
  document.documentElement.classList.add('in-scene');
  sound.playMusic(null);
  const culprit = monday ? null : culpritOf(f.last, f.killer);
  ring.style.display = 'none';
  let shown = -1;
  return {
    frame(now) {
      const k = deathFrame(now - f.now, calm, monday);
      canvas.style.transform = k.zoom === 1 ? '' : `scale(${k.zoom.toFixed(3)})`;
      canvas.style.filter = k.gray > 0 ? `grayscale(${k.gray.toFixed(2)}) contrast(${(1 + 0.15 * k.gray).toFixed(2)})` : '';
      white.style.opacity = String(k.white);
      if (k.mark && culprit) {
        // 캔버스의 가운데가 내 자리다: 확대한 만큼 멀어진다
        const u = renderer.unitPx * k.zoom;
        const x = culprit[0] * u;
        const y = culprit[1] * u;
        const r = Math.max(18, culprit[2] * u * 1.5);
        const inside = Math.abs(x) < window.innerWidth / 2 + r && Math.abs(y) < window.innerHeight / 2 + r;
        ring.style.display = inside ? '' : 'none';
        ring.style.width = ring.style.height = `${Math.round(r * 2)}px`;
        ring.style.transform = `translate(${Math.round(x - r)}px, ${Math.round(y - r)}px)`;
      }
      if (k.lines !== shown) {
        shown = k.lines;
        box.style.visibility = shown > 0 ? 'visible' : 'hidden';
        lines.forEach((l, i) => (l.style.visibility = i < shown ? 'visible' : 'hidden'));
      }
      return k.done;
    },
    skip: (now) => now - f.now >= SKIP_AFTER,
    stop() {
      canvas.style.transform = '';
      canvas.style.filter = '';
      overlay.replaceChildren();
      overlay.classList.remove('scene--death');
      overlay.classList.add('hidden');
      document.documentElement.classList.remove('in-scene');
    },
  };
}

/** 나를 쓰러뜨린 버그의 자리(내 자리에서, 월드 단위)와 크기: 그 종류 가운데 가장 가까운 것. 확대한 화면 안에 있을 만큼 가까울 때만 */
function culpritOf(s: Snapshot, killer: unknown): [number, number, number] | null {
  const k = killerOf(killer);
  if (!k?.enemy) return null;
  const no = ENEMY_IDS.indexOf(k.enemy);
  let best: [number, number, number] | null = null;
  let near = 420 / DEATH_ZOOM;
  for (const e of s.e) {
    if (e[1] !== no) continue;
    const dx = e[2] - s.view[0];
    const dy = e[3] - s.view[1];
    const d = Math.hypot(dx, dy);
    if (d >= near) continue;
    near = d;
    best = [dx, dy, ENEMIES[k.enemy].r];
  }
  return best;
}
