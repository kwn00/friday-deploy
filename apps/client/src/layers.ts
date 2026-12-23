import type { Snapshot } from '@friday-deploy/shared';

/**
 * 월드 위에 덧그리는 층 (1.2.0). 위험 구역·티켓·살리기·결전의 장면처럼 저마다 다른 파일이 그리는 것을 render.ts 가 정해진 자리에서 부른다.
 * 그리는 쪽은 render.ts 를, render.ts 는 무엇을 그리는지를 몰라도 된다. 아무것도 등록하지 않으면 화면은 예전과 같다.
 */

/** 한 프레임을 그리는 데 필요한 것 (render.ts 의 draw 가 프레임마다 만든다) */
export interface WorldView {
  ctx: CanvasRenderingContext2D;
  /** 화면 시계(ms)와 지난 프레임에서 흐른 시간(초) */
  now: number;
  dt: number;
  /** 지금 보이는 장면의 틱 (소수). 가장 최근 스냅샷보다 조금 뒤다 (timeline.ts). 예고 공격은 이것으로 그리면 늦다: newest 를 쓴다 */
  tick: number;
  /**
   * 내 캐릭터를 가장 최근 스냅샷보다 앞서 그린 시간(초. predict.ts). 앞서 그리지 않는 동안(쓰러짐, 관전, 창이 떠 있음, 월드가 멈춤)에는 0.
   * 위험 구역의 시계 = newest.tick + lead × TICK_RATE: 지금 그린 내 자리와 같은 때다
   */
  lead: number;
  /** 보이는 장면과, 받은 것 가운데 가장 최근 스냅샷 (위험 구역의 시계는 이것의 틱에서 센다) */
  curr: Snapshot;
  newest: Snapshot;
  /** 논리 픽셀 하나 = 기기 픽셀 S 개 */
  S: number;
  /** 월드 좌표 → 기기 픽셀 */
  sx: (x: number) => number;
  sy: (y: number) => number;
  /** 화면 중심(월드)과 화면 반쪽 크기(월드 단위). 이 밖은 그릴 필요가 없다 */
  cx: number;
  cy: number;
  viewW: number;
  viewH: number;
  /** 동작 줄이기 */
  calm: boolean;
  /** 이번 프레임에 그 사람을 그리는 자리 (나는 예측한 자리). 몸이 없으면 null */
  spotOf: (pid: number) => [number, number] | null;
}

/** 화면 끝 화살표와 미니맵에 더 표시할 것 하나 */
export interface Mark {
  /** 필드 아이템의 id 와 겹치지 않게 음수로 */
  id: number;
  /** 월드 좌표 */
  x: number;
  y: number;
  /** 화살표의 차례 (edge.ts 의 EDGE_RANK) */
  rank: number;
  color: string;
  /** 상자 안의 그림: (x, y) 는 상자 가운데(기기 픽셀), S 는 배율. 상자 안쪽은 16×16 논리 픽셀이다 */
  icon: (ctx: CanvasRenderingContext2D, x: number, y: number, S: number) => void;
  /** 화살표 위에 적을 이름 (쓰러진 동료) */
  label?: string;
  /** 깜빡인다 (곧 사라지는 것, 급한 것) */
  blink?: boolean;
}

/** 모두 선택이다. 차례: floor → (웅덩이·발자국) → ground → (경험치·적·캐릭터·투사체·무기 효과) → over → (이름·파편·피해 숫자) → top → (눈·화살표·조이스틱) */
export interface WorldLayer {
  /** 바닥 바로 위 */
  floor?(v: WorldView): void;
  /** 바닥에 고이는 것들 위, 경험치와 적 아래 */
  ground?(v: WorldView): void;
  /** 캐릭터와 무기 효과 위, 이름 아래 */
  over?(v: WorldView): void;
  /** 월드의 모든 것 위 */
  top?(v: WorldView): void;
  /** 화면 끝 화살표에 더할 것 */
  marks?(curr: Snapshot): readonly Mark[];
  /** 스냅샷을 받은 순간 (화면에 나오기 전이다). 한 번만 오는 것(d, zr)을 여기서 기억한다 */
  push?(snap: Snapshot): void;
  /** 화면에 그리던 것을 치운다 (새 판, 다시 붙음, 나감) */
  reset?(): void;
}
