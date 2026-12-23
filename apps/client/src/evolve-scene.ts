import { UPGRADES, evolutionOf, type UpgradeId } from '@friday-deploy/shared';
import { partsOf, type EvolvePlan } from './chest-reel';
import { icon, node } from './dom';

/**
 * 진화 장면 (1.2.0): 재료와 짝의 아이콘이 가운데로 모임 → 흰 번쩍 → 새 무기가 세 배로 → 도장 BREAKING CHANGE.
 * 상자 창(chest-screen.ts) 안에서 받기를 누른 뒤에 돈다. 언제 넘어가는지는 chest-reel.ts 의 시간표가 정하고, 여기는 그 순간마다
 * 클래스만 바꾼다 (움직임은 windows.css). 모든 문자열은 textContent 로 넣는다
 */
const SPARKS = 14;

export class EvolveScene {
  readonly root = node('div', 'evo hidden');
  private readonly parts = node('div', 'evo__parts');
  private readonly big = icon('evo__icon', '');
  private readonly name = node('p', 'evo__name');
  private readonly desc = node('p', 'evo__desc');
  private readonly mark = node('p', 'evo__stamp', 'BREAKING CHANGE');

  constructor() {
    const stage = node('div', 'evo__stage');
    const sparks = node('div', 'evo__sparks');
    sparks.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < SPARKS; i++) {
      const s = node('i');
      // 고르게 퍼지되 멀리 가는 것과 가까이 가는 것을 섞는다
      s.style.setProperty('--a', `${(i / SPARKS) * 360}deg`);
      s.style.setProperty('--d', `${i % 3 === 0 ? 150 : i % 3 === 1 ? 118 : 92}px`);
      sparks.append(s);
    }
    this.parts.setAttribute('aria-hidden', 'true');
    this.mark.setAttribute('aria-hidden', 'true');
    stage.append(node('div', 'evo__rays'), sparks, this.parts, this.big);
    const text = node('div', 'evo__text');
    text.setAttribute('role', 'status');
    text.append(this.name, this.desc, this.mark);
    this.root.append(stage, text, node('div', 'evo__flash'));
  }

  start(id: UpgradeId, plan: EvolvePlan, calm: boolean): void {
    const def = UPGRADES[id];
    const evo = evolutionOf(id)!;
    this.root.className = `evo${calm ? ' evo--calm' : ''}`;
    // 다음 진화로 바로 이어질 때도 움직임을 처음부터: 클래스를 비운 것을 브라우저가 한 번 보게 한다
    void this.root.offsetWidth;
    this.root.style.setProperty('--join', `${plan.flash}ms`);
    const all = partsOf(evo);
    this.parts.replaceChildren(
      ...all.map((p, i) => {
        const n = icon('evo__part evo__part__icon', UPGRADES[p].icon);
        // 양쪽 끝에서 마주 보고 온다
        n.style.setProperty('--x', `${all.length < 2 ? 0 : (i / (all.length - 1)) * 2 - 1}`);
        return n;
      }),
    );
    this.big.textContent = def.icon;
    this.name.textContent = def.name;
    this.desc.textContent = def.desc;
    this.root.classList.add('evo--join');
  }

  flash(): void {
    this.root.classList.add('evo--flash');
  }

  show(): void {
    this.root.classList.remove('evo--join');
    this.root.classList.add('evo--show');
  }

  stamp(): void {
    this.root.classList.add('evo--stamp');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }
}
