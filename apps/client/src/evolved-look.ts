import { UPGRADES, effectiveStats, weaponStats, type Snapshot, type UpgradeId } from '@friday-deploy/shared';

/**
 * 플레이어 둘레에 그리는 것(러버덕, 방화벽 고리, 방패 고리)이 진화한 무기의 것인지 (1.1.0).
 *
 * 투사체와 영역은 스냅샷에 진화 표시가 있지만 이 셋은 없다 (마리 수, 반경, 방패 수만 온다). 전송량을 늘리지 않고 이렇게 안다:
 * - 나: 내 강화 단계(me.up)
 * - 동료: 재료 무기로는 나올 수 없는 값인지. 러버덕은 많아야 6마리, 방화벽은 듀얼 모니터까지 모아도 반경 90, 2단계 인증은 방패 3개까지다.
 *   진화한 무기는 오리 7마리, 반경 92 부터, 방패 5개다. 보안 키의 방패가 3개 이하로 줄면 동료의 고리는 2단계 인증처럼 보인다 (보이는 것만의 차이다)
 * 무기 수치를 바꿔 이 구분이 깨지면 evolved-look.test.ts 가 실패한다.
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */
export interface EvolvedLook {
  /** 코드 리뷰의 오리 */
  ducks: boolean;
  /** 방해 금지 모드의 고리 */
  aura: boolean;
  /** 보안 키의 방패 */
  shield: boolean;
}

/** 재료 무기로 나올 수 있는 가장 큰 값 (패시브를 모두 모았을 때) */
export const MOST_DUCKS = effectiveStats({ up: { rubber_duck: UPGRADES.rubber_duck.max, git_fork: UPGRADES.git_fork.max } }, 'rubber_duck').amount;
export const WIDEST_FIREWALL = Math.round(effectiveStats({ up: { firewall: UPGRADES.firewall.max, dual_monitor: UPGRADES.dual_monitor.max } }, 'firewall').area);
export const MOST_2FA_SHIELDS = weaponStats('two_factor', UPGRADES.two_factor.max).amount;

/** @param p 스냅샷의 플레이어 한 줄 @param up 내 줄이면 내 강화 단계, 동료의 줄이면 null */
export function evolvedLook(p: Snapshot['p'][number], up: Partial<Record<UpgradeId, number>> | null): EvolvedLook {
  if (up) return { ducks: (up.code_review ?? 0) > 0, aura: (up.do_not_disturb ?? 0) > 0, shield: (up.security_key ?? 0) > 0 };
  return { ducks: p[6] > MOST_DUCKS, aura: p[10] > WIDEST_FIREWALL, shield: p[11] > MOST_2FA_SHIELDS };
}
