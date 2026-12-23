import { FIELD_ITEMS, OVERTIME_PAY_MIGHT, UPGRADES, evolutionOf, isUpgradeId, type UpgradeId } from '@friday-deploy/shared';

/** 보물상자 하나에 들어 있을 수 있는 강화의 최대 수 (서버는 1, 3, 5개를 준다) */
export const CHEST_MAX_ITEMS = 5;

export interface ChestMsg {
  t: 'chest';
  /** 이번 판에 연 몇 번째 상자인지: 다 봤다고 알릴 때 돌려보낸다 */
  no: number;
  items: UpgradeId[];
  /** 저마다 오른 뒤의 단계 (items 와 같은 차례. 1 은 진화한 무기다) */
  levels: number[];
  /** 빈 칸 대신 받은 야근 수당의 횟수와 그때 찬 체력 (강화를 모두 마친 뒤) */
  pay: number;
  heal: number;
}

/**
 * 서버가 보낸 보물상자 메시지를 그대로 믿지 않고 모양을 확인한다.
 * 번호는 1 이상의 정수, 강화 id 는 아는 것만, 개수는 1~5개 (빈 상자는 refill 로 온다), 단계는 그 강화가 오를 수 있는 만큼,
 * 수당은 빈 칸의 수까지, 회복량은 0 이상의 유한한 수. 하나라도 어긋나면 null (메시지를 버린다).
 */
export function parseChest(raw: unknown): ChestMsg | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o.t !== 'chest' || !Number.isInteger(o.no) || (o.no as number) < 1 || !Array.isArray(o.items) || o.items.length < 1 || o.items.length > CHEST_MAX_ITEMS) return null;
  if (!o.items.every(isUpgradeId)) return null;
  const items = o.items as UpgradeId[];
  const levels = o.levels;
  if (!Array.isArray(levels) || levels.length !== items.length || !levels.every((v, i) => Number.isInteger(v) && v >= 1 && v <= UPGRADES[items[i]!].max)) return null;
  const pay = o.pay;
  if (typeof pay !== 'number' || !Number.isInteger(pay) || pay < 0 || pay > CHEST_MAX_ITEMS - items.length) return null;
  if (typeof o.heal !== 'number' || !Number.isFinite(o.heal) || o.heal < 0) return null;
  return { t: 'chest', no: o.no as number, items: [...items], levels: [...(levels as number[])], pay, heal: o.heal };
}

/** 야근 수당 times 번이 올리는 모든 무기의 피해량 (%) */
export const payPercent = (times: number): number => Math.round(OVERTIME_PAY_MIGHT * 100 * times);

/** 띄어쓰기에서 줄이 바뀌지 않게 (좁은 화면에서 "듀얼 / 모니터 +1" 처럼 한 항목이 갈라지지 않도록) */
export const keep = (text: string): string => text.replace(/ /g, '\u00a0');

/**
 * 보물상자를 열었을 때의 알림 문구. 같은 것이 여러 번 오르면 묶는다 (러버덕 +2). 진화한 것은 앞에 따로 알린다.
 * 예: "🎁 보물상자: console.log() +1, 러버덕 +2" / 빈 칸이 있어 야근 수당을 받고 체력을 채웠으면 뒤에 "야근 수당 +4%, 체력 +120" /
 *     진화: "🎁 보물상자: ✨ 디버거 진화!, 러버덕 +1".
 * 항목 하나("듀얼 모니터 +1") 안에서는 줄을 바꾸지 않는다: 좁은 화면에서는 쉼표 뒤에서만 줄이 바뀐다.
 */
export function chestText(items: readonly UpgradeId[], pay: number, heal: number): string {
  const counts = new Map<UpgradeId, number>();
  for (const id of items) counts.set(id, (counts.get(id) ?? 0) + 1);
  const evolved = [...counts.keys()].filter((id) => evolutionOf(id));
  const parts = [
    ...evolved.map((id) => keep(`✨ ${UPGRADES[id].name} 진화!`)),
    ...[...counts].filter(([id]) => !evolutionOf(id)).map(([id, n]) => keep(`${UPGRADES[id].name} +${n}`)),
  ];
  if (pay > 0) parts.push(keep(`야근 수당 +${payPercent(pay)}%`));
  const hp = Math.round(heal);
  if (hp > 0) parts.push(keep(`체력 +${hp}`));
  const head = `${FIELD_ITEMS.chest.icon} 보물상자`;
  return parts.length > 0 ? `${head}: ${parts.join(', ')}` : `${head}: 더 올릴 것이 없어요`;
}
