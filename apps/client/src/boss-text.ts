/**
 * 보스의 이름표 문구, 언제 오는지, 체력 막대의 셈 (1.2.0). 그리는 것은 boss-card.ts.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다: 보스마다 문구가 있는지)
 */
import { ENEMIES, ENEMY_IDS, FINALE_TIME, STAGES, type EnemyId, type Snapshot, type StageId } from '@friday-deploy/shared';

/** 이름 아래 한 줄: 장애 등급과 그 보스의 사정 */
export const BOSS_TAG: Partial<Record<EnemyId, string>> = {
  boss_bug: 'SEV3 · 재현율 100%',
  god_class: 'SEV1 · 4,812줄 · 책임이 너무 많음',
  monolith: 'SEV1 · 배포 한 번에 47분',
  legacy_code: 'SEV2 · 작성자: 퇴사함',
  spaghetti: 'SEV2 · 순환 참조 중',
  mainframe: 'SEV1 · 가동 14,235일째',
  y2k: 'SEV2 · 1900년에서 옴',
  outage: 'SEV0 · 모두 일어나세요',
};

/** 전면 장애의 단계 이름 */
export const PHASE_NAME = ['알림 폭주', '도미노', '롤백 불가'] as const;

/** 이름표를 띄우는 보스 (월요일 아침은 보스로 치지만 이름표가 아니라 알림이 따로 있다) */
export const isBoss = (id: EnemyId): boolean => ENEMIES[id].boss === true && id !== 'monday';
/** 큰 보스: 가운데 위의 이름표, 체력 막대, 붉은 가장자리. 왕버그는 알림 한 줄이다 */
export const isBigBoss = (id: EnemyId): boolean => isBoss(id) && id !== 'boss_bug';

/** 그 분(0~29)이 시작될 때 오는 큰 보스들. 28분과 29분에는 웨이브의 보스 대신 전면 장애 하나다 */
export function bigBossesAt(stage: StageId, minute: number): EnemyId[] {
  if (minute >= FINALE_TIME / 60) return minute === FINALE_TIME / 60 ? ['outage'] : [];
  const def = STAGES[stage];
  const wave = def.waves[minute]?.boss?.type;
  return [...(wave ? [wave] : []), ...def.extraBosses.filter((b) => b.minute === minute).map((b) => b.type)].filter(isBigBoss);
}

/** 미리 알리는 시간 (초) */
export const BOSS_LEAD = 3;
/** 지난 장면(was)과 이번 장면(now, 초) 사이에 큰 보스가 오기 3초 전을 지났는지. 오래 건너뛴 것은 알리지 않는다 */
export function bossAhead(stage: StageId, was: number, now: number): boolean {
  if (now <= was || now - was >= 2) return false;
  const minute = Math.floor((now + BOSS_LEAD) / 60);
  return minute > Math.floor((was + BOSS_LEAD) / 60) && bigBossesAt(stage, minute).length > 0;
}

/** 남은 체력(%) → 전면 장애의 단계 0~2. 서버는 경계(2/3, 1/3)에서 한 번 멈추므로 올림한 67% 와 34% 가 새 단계의 첫 값이다 */
export const phaseOf = (pct: number): 0 | 1 | 2 => (pct > 67 ? 0 : pct > 34 ? 1 : 2);

/** 이만큼(px) 안쪽에서 사라졌으면 멀어진 것이 아니라 쓰러진 것이다 (보스는 420px 안에 있는 동안 온다) */
const FELL_RANGE = 370;
const OUTAGE_NO = ENEMY_IDS.indexOf('outage');

/** 지난 장면에 있던 보스 줄(e)이 이번 장면에 없다: 쓰러졌는지. 전면 장애만은 멀리 있어도 늘 온다 */
export function bossFell(row: Snapshot['e'][number], was: Snapshot, now: Snapshot): boolean {
  if (row[1] === OUTAGE_NO) return true;
  const far = (s: Snapshot): number => Math.hypot(row[2] - s.view[0], row[3] - s.view[1]);
  return Math.max(far(was), far(now)) < FELL_RANGE;
}

/** 막대의 후보 하나: 살아 있는 보스의 id, 종류, 남은 체력(%) */
export interface BarBoss {
  id: number;
  type: EnemyId;
  pct: number;
}
/**
 * 막대에 보일 보스. 전면 장애가 있으면 언제나 그것이다 (앞의 보스가 남아 있어도 결전의 막대를 가리지 않는다).
 * 없으면 큰 보스 가운데 가장 많이 깎인 쪽, 같으면 지금 보이던 것(shown)
 */
export function barBoss(all: readonly BarBoss[], shown: number): BarBoss | null {
  let best: BarBoss | null = null;
  for (const b of all) {
    if (b.type === 'outage') return b;
    if (isBigBoss(b.type) && (!best || b.pct < best.pct || (b.pct === best.pct && b.id === shown))) best = b;
  }
  return best;
}

/** 걸린 시간: '43초', '1분 07초' */
export function tookText(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, '0')}초`;
}

/** 체력 막대에서 줄어든 자리를 늦게 따라오는 흰 띠: 0.4초 전의 값 */
export const TRAIL_MS = 400;
export class HpTrail {
  private log: [at: number, pct: number][] = [];

  reset(): void {
    this.log = [];
  }

  push(now: number, pct: number): void {
    this.log.push([now, pct]);
  }

  at(now: number): number {
    // 0.4초보다 오래된 것 가운데 가장 새 것만 남긴다
    while (this.log.length > 1 && this.log[1]![0] <= now - TRAIL_MS) this.log.shift();
    return this.log[0]?.[1] ?? 0;
  }
}
