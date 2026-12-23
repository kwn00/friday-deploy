import type { Snapshot } from '@friday-deploy/shared';
import type { Mark, WorldLayer, WorldView } from './layers';
import type { ToastFn } from './toasts';

/**
 * 쓰러진 동료 살리기의 화면 (1.2.0, 함께 하기): 묘비 위의 차오르는 고리, 이름이 붙은 화살표, 알림, 쓰러진 사람의 안내 한 줄.
 * 새 메시지는 없다: 스냅샷 p 줄의 맨 뒤 칸(게이지 0~7)과 alive 가 바뀌는 것으로 안다. 판정은 서버가 한다.
 *
 * 뼈대: 부르는 자리만 이어져 있다 (3갈래가 채운다)
 */
export interface RaiseHost {
  toast: ToastFn;
  /** 동료의 이름 (서버가 보낸 이름이라 textContent 와 캔버스에만 쓴다). 모르면 undefined */
  nameOf: (pid: number) => string | undefined;
}

const NONE: readonly Mark[] = [];

export class RaiseView implements WorldLayer {
  /** 이번 판에 내가 곁에서 살린 동료의 수 (업적 '코드 리뷰어의 손길'. main.ts 의 noteAchievements 가 읽는다) */
  raises = 0;

  constructor(private readonly host: RaiseHost) {}

  /** 스냅샷을 받을 때마다 (함께 하는 판에서만). 동료가 쓰러졌거나 일어난 것을 알리고 센다. 소리는 sound-cues.ts 가 낸다 */
  snapshot(_s: Snapshot, _now: number): void {}

  /**
   * 쓰러져 관전하는 나에게 보일 안내의 둘째 줄: '민지 님이 살리는 중 60%' / '동료가 곁에 오면 다시 일어나요'.
   * 일어날 길이 없으면(몸이 없는 관전자, 30분 뒤) 빈 문자열: '이 판이 끝나면 다시 참가해요' 가 보인다 (main.ts)
   */
  spectateText(_s: Snapshot): string {
    return '';
  }

  /** 새 판이 시작됐다: 이번 판에 센 것까지 비운다 */
  newRun(): void {
    this.raises = 0;
    this.reset();
  }

  reset(): void {}

  over(_v: WorldView): void {}

  marks(_curr: Snapshot): readonly Mark[] {
    return NONE;
  }
}
