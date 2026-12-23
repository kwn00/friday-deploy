import type { Snapshot } from '@friday-deploy/shared';
import type { ChestMsg } from './chest';
import type { SfxId } from './sounds';

/**
 * 보물상자 창 (1.2.0). 혼자 하는 판은 월드가 멈춘 채(최대 CHEST_OPENING_SECONDS) 릴이 돌고, 함께 하는 판은 아래쪽 띠에 짧게.
 *
 * 뼈대: 아무것도 보여 주지 않는다. show 가 false 를 돌려주면 main.ts 가 예전처럼 알림 한 줄을 띄우고, 멈춰 있을 월드를 바로 풀어 준다
 * (5갈래가 채운다). 빈 영역은 index.html 의 #screen-chest(창)와 #chest-strip(띠)이다
 */
export interface ChestHost {
  root: HTMLElement;
  strip: HTMLElement;
  /** 소리. pitch: 음의 높이 배율 (칸이 멈출 때마다 두 반음씩 올린다) */
  play: (id: SfxId, pitch?: number) => void;
  /**
   * 창을 닫았다 (받기를 눌렀거나 스스로 닫았다). 서버에 opened 를 보내고 캐릭터를 바로 움직이게 하는 것은 main.ts 가 한다.
   * 서버가 먼저 풀어서 닫을 때도 부른다: 늦은 opened 는 서버가 조용히 무시한다
   */
  closed: () => void;
}

export class ChestScreen {
  constructor(private readonly host: ChestHost) {}

  /** 창이 떠 있는지. 그동안 이동·레벨업 창·음악이 멈추거나 준다 (main.ts). 띠는 세지 않는다 */
  get isOpen(): boolean {
    return false;
  }

  /**
   * 상자를 열었다. msg.items 의 저마다 오른 뒤의 단계가 msg.levels 에 있다 (levels[i] - 1 → levels[i]. 1 이고 evolutionOf 가 있으면 진화).
   * 스냅샷의 내 강화 단계로 세지 않는다: 한 장 늦을 수 있다. solo: 혼자 하는 판이면 창, 아니면 띠. 보여 줬으면 true
   */
  show(_msg: ChestMsg, _solo: boolean, _now: number): boolean {
    return false;
  }

  /**
   * 스냅샷을 받을 때마다: 멈춘 장면(paused)을 본 뒤에 다시 움직이는 장면이 오면 서버가 먼저 푼 것이다: 닫는다.
   * (상자를 연 틱의 스냅샷은 아직 paused 가 아니다. 그것을 보고 닫으면 안 된다).
   * 서버가 풀면서 곧바로 선택지를 보낼 수도 있다: 그때는 계속 paused 라 여기서는 모르고, main.ts 가 선택지를 띄우기 전에 reset 으로 닫는다
   */
  snapshot(_s: Snapshot): void {}

  /** 프레임마다 (릴의 시간표) */
  frame(_now: number): void {}

  /** 다시 붙었거나, 선택지가 왔거나, 판이 끝났거나, 나갔다: 알리지 않고(closed 를 부르지 않고) 창도 띠도 닫는다 */
  reset(): void {}
}
