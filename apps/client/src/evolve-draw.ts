import { UPGRADES, type Snapshot, type WeaponId } from '@friday-deploy/shared';
import type { WorldLayer, WorldView } from './layers';

/**
 * 함께 하는 판에서 동료가 무기를 진화시켰을 때 (1.2.0): 그 캐릭터 머리 위로 새 무기의 아이콘이 잠깐 떠오른다.
 * 남의 강화는 스냅샷에 실리지 않으므로 서버의 evolved 메시지로 안다 (나의 진화는 상자 창·띠가 보여 준다: chest-screen.ts).
 * 보랏빛 고리가 퍼지며 아이콘이 두 배로 튀어나왔다가 제 크기로 떠오른다. 동작 줄이기에서는 떠 있기만 한다
 */
const SHOW_MS = 1500;
/** 떠오르는 높이와 시작하는 높이 (논리 픽셀. 이름표 위에서 시작한다) */
const RISE = 10;
const HEAD = 26;
/** 튀어나오는 시간(ms)과, 고리가 퍼지는 시간과 크기 */
const POP_MS = 180;
const RING_MS = 420;
const RING = 22;

export class EvolveView implements WorldLayer {
  private shown: { pid: number; icon: string; at: number }[] = [];

  /** 동료 pid 가 무기 id 로 진화시켰다 (모양은 messages.ts 가 확인했다) */
  add(pid: number, id: WeaponId, now: number): void {
    // 한 상자에서 둘을 진화시켰으면 차례로 뜬다
    const last = this.shown.filter((s) => s.pid === pid).at(-1);
    this.shown.push({ pid, icon: UPGRADES[id].icon, at: last ? Math.max(now, last.at + SHOW_MS / 2) : now });
  }

  /** 스냅샷을 받을 때마다: 나간 사람의 것은 잊는다 */
  push(snap: Snapshot): void {
    if (this.shown.length > 0) this.shown = this.shown.filter((s) => snap.p.some((p) => p[0] === s.pid));
  }

  reset(): void {
    this.shown = [];
  }

  top(v: WorldView): void {
    if (this.shown.length === 0) return;
    this.shown = this.shown.filter((s) => v.now - s.at < SHOW_MS);
    const { ctx, S } = v;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const s of this.shown) {
      const k = (v.now - s.at) / SHOW_MS;
      const spot = k < 0 ? null : v.spotOf(s.pid);
      if (!spot) continue;
      const age = v.now - s.at;
      const x = v.sx(spot[0]);
      const y = v.sy(spot[1]) - (HEAD + 5 + (v.calm ? RISE : Math.min(1, k * 3) * RISE)) * S;
      if (!v.calm && age < RING_MS) {
        const q = age / RING_MS;
        ctx.globalAlpha = 1 - q;
        ctx.strokeStyle = '#cba6f7';
        ctx.lineWidth = 2 * S;
        ctx.beginPath();
        ctx.arc(x, y, (6 + (RING - 6) * Math.sqrt(q)) * S, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
      ctx.font = `${Math.round(12 * S * (v.calm ? 1 : 2 - Math.min(1, age / POP_MS)))}px sans-serif`;
      ctx.fillText(s.icon, x, y);
    }
    ctx.restore();
  }
}
