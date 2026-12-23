import type { Snapshot, TicketMsg } from '@friday-deploy/shared';
import type { Mark, WorldLayer, WorldView } from './layers';
import type { SfxId } from './sounds';
import type { ToastFn } from './toasts';

/**
 * 장애 티켓의 화면 (1.2.0): 바닥의 하늘색 원과 진행 고리(적의 빨강과 구분한다), 배달·수집의 빛기둥, 화면 끝 화살표, 알림과 소리.
 * 판정은 서버가 한다: 여기는 ticket 메시지를 기억했다가 그릴 뿐이다.
 *
 * 뼈대: 부르는 자리만 이어져 있다 (3갈래가 채운다)
 */
export interface TicketHost {
  toast: ToastFn;
  /** 'ticketNew' | 'ticketDone' | 'ticketFail' */
  play: (id: SfxId) => void;
}

const NONE: readonly Mark[] = [];

export class TicketView implements WorldLayer {
  /** 이번 판에 닫은 티켓 수 (업적 '온콜 담당'. main.ts 의 noteAchievements 가 읽는다) */
  closed = 0;

  constructor(private readonly host: TicketHost) {}

  /** 티켓 소식을 받았다 (모양은 net.ts 가 확인했다). state 가 'step' 인데 모르던 티켓이면 이어서 그린다 (알림과 소리 없이) */
  receive(_msg: TicketMsg, _now: number): void {}

  /** 새 판이 시작됐다: 이번 판에 센 것까지 비운다 (다시 붙었을 때는 reset 만 온다. 서버가 진행 중인 티켓을 다시 보낸다) */
  newRun(): void {
    this.closed = 0;
    this.reset();
  }

  reset(): void {}

  ground(_v: WorldView): void {}

  over(_v: WorldView): void {}

  /** 화면 끝 화살표와 미니맵 (main.ts 가 미니맵에도 같은 것을 넘긴다) */
  marks(_curr: Snapshot): readonly Mark[] {
    return NONE;
  }
}
