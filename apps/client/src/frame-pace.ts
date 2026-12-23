/**
 * 화면이 느린지 지켜본다 (1.2.0). 30프레임보다 느린 채로 5초가 이어지면 파편을 줄이고 잔상을 끈다 (render.ts).
 * 한 번 줄이면 그 판이 끝날 때까지 그대로 둔다: 줄여서 빨라졌다고 다시 늘리면 5초마다 껐다 켰다 한다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */

/** 이보다 오래 걸리는 프레임이 느린 것 (ms). 절전 모드의 휴대폰은 33.3ms 로 고르게 나오므로 그보다 조금 넉넉히 */
const SLOW_FRAME = 35;
const SLOW_FOR = 5000;
/** 이보다 긴 틈은 느린 것이 아니라 화면을 떠났다 온 것이다 (ms) */
const AWAY = 500;

export class FramePace {
  slow = false;
  private avg = 16;
  private slowMs = 0;

  reset(): void {
    this.slow = false;
    this.avg = 16;
    this.slowMs = 0;
  }

  /** 지난 프레임부터 실제로 흐른 시간(ms) */
  step(ms: number): void {
    if (this.slow || ms <= 0 || ms > AWAY) return;
    // 한두 프레임의 튐이 아니라 반 초쯤의 평균을 본다
    this.avg += (ms - this.avg) * Math.min(1, ms / 500);
    this.slowMs = this.avg > SLOW_FRAME ? this.slowMs + ms : 0;
    if (this.slowMs >= SLOW_FOR) this.slow = true;
  }
}
