/**
 * 진화 안내 문구: 레벨업 선택지 카드와 무기 칸에 짝을 알려 준다.
 * 진화할지는 서버가 정한다 (보물상자를 열 때). 여기는 이미 받은 내 강화 단계로 보여 주기만 한다.
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */
import { UPGRADES, evolutionsUsing, readyEvolutions, type Evolution, type UpgradeId } from '@friday-deploy/shared';

type Levels = Partial<Record<UpgradeId, number>>;

const label = (id: UpgradeId): string => `${UPGRADES[id].icon} ${UPGRADES[id].name}`;

/**
 * 선택지 카드와 메뉴의 진화 안내. 진화 하나에 한 줄이고, 재료로 쓰는 진화가 없거나 모두 이미 했으면 빈 배열.
 * - 무기: "✨ 진화: 최대 단계 + 🧪 테스트 커버리지 → 🐞 디버거"
 * - 합치기: "✨ 합치기: 🦉 야근 부엉이와 둘 다 최대 단계 → 🕐 24시간 모니터링"
 * - 패시브: "✨ 진화: 🖨️ console.log() 최대 단계와 함께 → 🐞 디버거"
 * 패시브 하나가 두 진화의 짝이면(1.1.0) 두 줄이고, 내가 가진 무기의 것이 위다. 하나를 이미 이뤘으면 남은 것만 나온다.
 * brief: 두 줄일 때 한 줄에 들어가게 짧게 쓴다 (레벨업 카드: 320px 화면에서도 카드 네 장이 스크롤 없이 보이게).
 *   "✨ 🦆 러버덕 → 🧐 코드 리뷰", "✨ 🏓 핑퐁 → 🔌 웹소켓". 최대 단계여야 한다는 것은 그 무기의 카드와 메뉴에 나온다
 */
export function evolveHints(id: UpgradeId, up: Levels, brief = false): string[] {
  const has = (x: UpgradeId): boolean => (up[x] ?? 0) > 0;
  const far = (e: Evolution): number => (e.from.some(has) ? 0 : 1);
  const left = evolutionsUsing(id)
    .filter((e) => !has(e.id))
    .sort((a, b) => far(a) - far(b));
  if (brief && left.length > 1) return left.map((e) => `✨ ${e.from.map(label).join(', ')} → ${label(e.id)}`);
  return left.map((e) => hintOf(e, id));
}

function hintOf(e: Evolution, id: UpgradeId): string {
  const to = label(e.id);
  if (e.with === null) return `✨ 합치기: ${e.from.filter((f) => f !== id).map(label).join(', ')}와 둘 다 최대 단계 → ${to}`;
  if (e.with === id) return `✨ 진화: ${e.from.map(label).join(', ')} 최대 단계와 함께 → ${to}`;
  return `✨ 진화: 최대 단계 + ${label(e.with)} → ${to}`;
}

/** 지금 조건이 맞아 보물상자를 열면 바뀔 재료 무기들 (무기 칸에 표시한다. 1개짜리 상자는 EVOLUTIONS 순서로 하나만 바꾼다) */
export function readyMaterials(up: Levels): Set<UpgradeId> {
  const out = new Set<UpgradeId>();
  for (const e of readyEvolutions(up)) for (const f of e.from) out.add(f);
  return out;
}

/** 이번 판에 처음으로 재료가 모두 갖춰진 진화들 ('다음 보물상자에서 …로 진화!' 를 진화마다 한 번만 알린다). told 에 적어 둔다 */
export function newlyReady(up: Levels, told: Set<UpgradeId>): UpgradeId[] {
  const out: UpgradeId[] = [];
  for (const e of readyEvolutions(up)) {
    if (told.has(e.id)) continue;
    told.add(e.id);
    out.push(e.id);
  }
  return out;
}

/** 준비가 끝났다는 알림. 이름의 받침에 따라 '로'·'으로' (한글이 아니면 '(으)로' 대신 띄어 쓴 '로') */
export function readyText(id: UpgradeId): string {
  const { icon, name } = UPGRADES[id];
  const tail = (name.charCodeAt(name.length - 1) - 0xac00) % 28;
  const hangul = /[가-힣]$/.test(name);
  return `${icon} 다음 보물상자에서 ${name}${hangul ? (tail === 0 || tail === 8 ? '로' : '으로') : ' 로'} 진화!`;
}

/**
 * 이 카드를 고르면 진화의 짝이 맞는지: 없던 재료나 짝을 처음 얻어 모두 모였거나, 마지막 단계를 올려 바로 진화할 수 있게 되거나.
 * 카드의 테두리를 금빛으로 한다. level: 고르면 되는 단계
 */
export function completesPair(id: UpgradeId, level: number, up: Levels): boolean {
  const after = { ...up, [id]: level };
  const has = (x: UpgradeId): boolean => (after[x] ?? 0) > 0;
  const was = new Set(readyEvolutions(up).map((e) => e.id));
  if (readyEvolutions(after).some((e) => !was.has(e.id))) return true;
  if ((up[id] ?? 0) > 0) return false;
  return evolutionsUsing(id).some((e) => !has(e.id) && e.from.every(has) && (e.with === null || has(e.with)));
}
