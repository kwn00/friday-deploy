/**
 * 플레이어 능력치: 패시브 단계 → 실제 값. 서버 시뮬레이션만 쓴다 (클라이언트는 서버가 보낸 결과를 그릴 뿐이다).
 */
import { OVERTIME_PAY_MAX, OVERTIME_PAY_MIGHT, PLAYER_BASE_HP, PLAYER_BASE_PICKUP, PLAYER_BASE_SPEED } from './constants';
import { adrMight, adrMods, type AdrId, type AdrState } from './adr';
import { charMods, type CharacterId } from './characters';
import { SUPPORT_PASSIVES, UPGRADES, supportMight, weaponStats, type StatKind, type UpgradeId, type WeaponDef, type WeaponId, type WeaponStats } from './content';

/** 능력치 계산에 필요한 것만 (sim.ts 의 Player 와 순환 참조하지 않게) */
export interface HasUpgrades {
  up: Partial<Record<UpgradeId, number>>;
  /** 야근 수당을 받은 횟수 (강화를 모두 마친 뒤의 레벨업. OVERTIME_PAY_MIGHT) */
  overtimePay?: number;
  /** 캐릭터 (0.9.0). 없으면 기본 캐릭터(신입 개발자: 배율 모두 1) */
  char?: CharacterId;
  /** 고른 결정 (1.2.0. adr.ts). 아래 셋은 상태를 보는 결정이 쓴다: 없으면 0 으로 본다 (메뉴의 수치는 상태를 모른다) */
  adr?: readonly AdrId[];
  adrState?: Readonly<AdrState>;
  /** 쉬지 않고 걸은 시간(초)과 지금 체력 */
  moveTime?: number;
  hp?: number;
}

export const lv = (p: HasUpgrades, id: UpgradeId): number => Math.max(0, Math.min(UPGRADES[id].max, p.up[id] ?? 0));

/** npm install 단계마다 끌어당기는 범위에 곱하는 값 (뱀서 Attractorb: 1.5, 1.995, 2.494, 2.993, 3.980 배) */
const MAGNET_STEPS = [1.5, 1.33, 1.25, 1.2, 1.33];

/** 최대 체력: 다크 모드 단계마다 1.2 배 (곱한다. 뱀서 Hollow Heart: 5단계 2.488 배) */
export const maxHpOf = (p: HasUpgrades): number => PLAYER_BASE_HP * (charMods(p.char).hp ?? 1) * 1.2 ** lv(p, 'dark_mode');
export const moveSpeedOf = (p: HasUpgrades): number => PLAYER_BASE_SPEED * (charMods(p.char).speed ?? 1) * (1 + 0.1 * lv(p, 'coffee'));
/** 야근 수당 횟수 (0 ~ OVERTIME_PAY_MAX) */
export const overtimePayOf = (p: HasUpgrades): number => Math.max(0, Math.min(OVERTIME_PAY_MAX, Math.floor(p.overtimePay ?? 0)));
/**
 * 피해량: Stack Overflow 단계마다 +10%, 생존·편의 패시브 7종이 저마다 1단계 +5%·그 뒤 +1%씩 (content.ts 의 SUPPORT_PASSIVES),
 * 야근 수당마다 +2% (OVERTIME_PAY_MIGHT), 상태에 따라 붙는 결정의 몫 (adr.ts 의 adrMight)
 */
export const mightOf = (p: HasUpgrades): number =>
  (charMods(p.char).might ?? 1) *
  (1 +
  0.1 * lv(p, 'stack_overflow') +
  SUPPORT_PASSIVES.reduce((sum, id) => sum + supportMight(lv(p, id)), 0) +
  OVERTIME_PAY_MIGHT * overtimePayOf(p) +
  adrMight(p));
export const cooldownMultOf = (p: HasUpgrades): number => (charMods(p.char).cd ?? 1) * (1 - 0.08 * lv(p, 'mech_keyboard'));
export const areaMultOf = (p: HasUpgrades): number => 1 + 0.1 * lv(p, 'dual_monitor');
export const speedMultOf = (p: HasUpgrades): number => 1 + 0.1 * lv(p, 'cdn');
export const durationMultOf = (p: HasUpgrades): number => 1 + 0.1 * lv(p, 'keep_alive');
export const amountBonusOf = (p: HasUpgrades): number => lv(p, 'git_fork');
export const pickupOf = (p: HasUpgrades): number => {
  let r = PLAYER_BASE_PICKUP * (charMods(p.char).pickup ?? 1);
  const n = lv(p, 'npm_install');
  for (let i = 0; i < n; i++) r *= MAGNET_STEPS[i]!;
  return r;
};
/** 테스트 커버리지(방어): 한 대 맞을 때 피해를 단계마다 1 줄인다. 그래도 1 아래로는 줄지 않는다 (뱀서 Armor) */
export const armorOf = (p: HasUpgrades): number => lv(p, 'test_coverage') + (charMods(p.char).armor ?? 0);
export const hitDamage = (p: HasUpgrades, power: number): number => Math.max(1, power - armorOf(p));
/** 워라밸: 1초에 회복하는 체력 (뱀서 Pummarola 는 단계마다 0.2. 1단계는 한 대 맞으면 사라져서 0.5 로 올렸다) */
export const recoveryOf = (p: HasUpgrades): number => 0.5 * lv(p, 'work_life');
/**
 * 회복 아이템 하나로 차는 체력: 30, 워라밸 단계마다 20% 더 (뱀서 Floor Chicken: 회복력 0.1 마다 10%).
 * 0.4.0 에 1초 회복을 올리면서 회복 아이템 몫은 예전 크기(회복력 0.2 = 20%)로 떼어 두었다
 */
export const HEAL_AMOUNT = 30;
export const healAmountOf = (p: HasUpgrades): number => HEAL_AMOUNT * (1 + 0.2 * lv(p, 'work_life'));
/** 운: 배포 기도 단계마다 +15% (0.5.0. 그 전에는 +10%: 0.4.0 통계로 고른 비율 10%) */
export const luckOf = (p: HasUpgrades): number => 1 + 0.15 * lv(p, 'deploy_prayer');
/** 레벨업 선택지가 하나 더(4개) 나올 확률: 1 - 1/운 (뱀서) */
export const extraOfferChanceOf = (p: HasUpgrades): number => 1 - 1 / luckOf(p);
/**
 * 사이드 프로젝트: 얻는 경험치 배율. 20, 40 레벨에 머무는 동안은 +100% 더 (뱀서 Growth).
 * 단계마다 +15% (뱀서는 +8%: 필요 경험치가 레벨 제곱으로 늘어 +8% 는 레벨 약 +4% 에 그쳤다)
 */
export const growthOf = (p: HasUpgrades & { level?: number }): number =>
  (charMods(p.char).growth ?? 1) * (1 + 0.15 * lv(p, 'side_project')) + (p.level === 20 || p.level === 40 ? 1 : 0);
/** 운영 서버 직접 수정(저주): 버그의 체력·속도·수·빈도 배율 (뱀서 Curse) */
export const curseOf = (p: HasUpgrades): number => 1 + 0.1 * lv(p, 'prod_hotfix');

/** 쿨다운의 하한 (초): 패시브를 다 모아도 한 틱에 여러 번 쓰지 않게 */
const MIN_COOLDOWN = 0.1;

/** 패시브와 결정까지 적용한 무기 능력치. 무기가 받지 않는 패시브(뱀서의 "Ignores ...")는 건너뛴다 (결정은 adrMods 가 무기마다 정한다) */
export function effectiveStats(p: HasUpgrades, id: WeaponId): WeaponStats {
  const s = weaponStats(id, lv(p, id));
  const ignores: readonly StatKind[] = (UPGRADES[id] as WeaponDef).ignores ?? [];
  const use = (k: StatKind, v: number): number => (ignores.includes(k) ? 1 : v);
  const adr = adrMods(p, id);
  return {
    dmg: s.dmg * use('might', mightOf(p)) * adr.dmg,
    cd: Math.max(MIN_COOLDOWN, s.cd * use('cd', cooldownMultOf(p)) * adr.cd),
    amount: s.amount + (ignores.includes('amount') ? 0 : amountBonusOf(p)) + adr.amount,
    area: s.area * use('area', areaMultOf(p)) * adr.area,
    speed: s.speed * use('speed', speedMultOf(p)),
    dur: s.dur * use('dur', durationMultOf(p)),
    pierce: s.pierce + adr.pierce,
    chance: s.chance * luckOf(p),
  };
}
