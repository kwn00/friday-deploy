import {
  ADRS,
  ADR_IDS,
  ENEMIES,
  ENEMY_IDS,
  EVOLUTIONS,
  PASSIVE_IDS,
  UPGRADES,
  UPGRADE_IDS,
  WEAPON_IDS,
  evolutionOf,
  isAdr,
  type AdrId,
  type EnemyId,
  type UpgradeId,
} from '@friday-deploy/shared';

/**
 * 도감 (0.6.0): 한 번이라도 가져 본 무기·진화·패시브와 마주친 버그를 모아 보는 곳.
 * 이 브라우저(localStorage)에만 남는다. 서버로 보내지 않고, 판과 순위표에는 아무 영향이 없다
 * (그래서 치트로 채워도 자기 화면만 바뀐다: docs/SECURITY.md).
 * 무엇을 가졌는지는 서버가 보낸 내 스냅샷(me.up, 1.2.0 부터 고른 결정 me.adr 도)에서, 어떤 버그를 봤는지는 스냅샷의 적 목록에서 읽는다.
 */

/** localStorage 의 열쇠. 값은 {"v":1,"u":[무기·패시브 id...],"e":[버그 id...],"a":[결정 id...]}. a 는 1.2.0 에 더했다: 예전에 저장한 것에는 없다 */
export const CODEX_KEY = 'codex';
const FORMAT = 1;

export interface Codex {
  /** 가져 본 무기·진화·패시브 */
  u: Set<UpgradeId>;
  /** 마주친 버그 */
  e: Set<EnemyId>;
  /** 골라 본 결정(ADR) */
  a: Set<AdrId>;
}

export const emptyCodex = (): Codex => ({ u: new Set(), e: new Set(), a: new Set() });

const isUpgrade = (v: unknown): v is UpgradeId => typeof v === 'string' && (UPGRADE_IDS as readonly string[]).includes(v);
const isEnemy = (v: unknown): v is EnemyId => typeof v === 'string' && (ENEMY_IDS as readonly string[]).includes(v);

/**
 * 저장된 문자열 → 도감. 망가졌거나 모르는 형식이면 빈 도감. 모르는 id(지운 아이템, 손으로 고친 값)는 버린다.
 * 다른 탭이나 손으로 고친 값도 들어올 수 있어 모양을 하나씩 확인한다
 */
export function parseCodex(raw: string | null): Codex {
  const codex = emptyCodex();
  if (!raw) return codex;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return codex;
  }
  if (typeof data !== 'object' || data === null) return codex;
  const { v, u, e, a } = data as { v?: unknown; u?: unknown; e?: unknown; a?: unknown };
  if (v !== FORMAT) return codex;
  if (Array.isArray(u)) for (const id of u.slice(0, UPGRADE_IDS.length * 2)) if (isUpgrade(id)) codex.u.add(id);
  if (Array.isArray(e)) for (const id of e.slice(0, ENEMY_IDS.length * 2)) if (isEnemy(id)) codex.e.add(id);
  if (Array.isArray(a)) for (const id of a.slice(0, ADR_IDS.length * 2)) if (isAdr(id)) codex.a.add(id);
  return codex;
}

/** 도감 → 저장할 문자열 (정의 순서로: 같은 도감이면 늘 같은 문자열) */
export function serializeCodex(codex: Codex): string {
  return JSON.stringify({
    v: FORMAT,
    u: UPGRADE_IDS.filter((id) => codex.u.has(id)),
    e: ENEMY_IDS.filter((id) => codex.e.has(id)),
    a: ADR_IDS.filter((id) => codex.a.has(id)),
  });
}

/**
 * from 에 있는 것을 into 에 더한다. 새로 더한 것이 있으면 true. 도감은 늘기만 하므로 합치면 어느 쪽도 잃지 않는다
 * (탭을 여러 개 열어 두었을 때 서로 덮어쓰지 않게, 저장하기 직전에 저장된 값을 다시 읽어 합친다: main.ts)
 */
export function mergeCodex(into: Codex, from: Codex): boolean {
  const before = into.u.size + into.e.size + into.a.size;
  for (const id of from.u) into.u.add(id);
  for (const id of from.e) into.e.add(id);
  for (const id of from.a) into.a.add(id);
  return into.u.size + into.e.size + into.a.size !== before;
}

/** 내 강화 단계(스냅샷의 me.up)에서 가진 것을 적는다. 새로 적은 것이 있으면 true */
export function recordUpgrades(codex: Codex, up: Partial<Record<UpgradeId, number>>): boolean {
  let changed = false;
  for (const id in up) {
    if (!isUpgrade(id) || codex.u.has(id) || !((up[id] ?? 0) > 0)) continue;
    codex.u.add(id);
    changed = true;
  }
  return changed;
}

/** 고른 결정(스냅샷의 me.adr)을 적는다 (1.2.0). 새로 적은 것이 있으면 true */
export function recordAdrs(codex: Codex, adr: readonly AdrId[]): boolean {
  const before = codex.a.size;
  for (const id of adr) if (isAdr(id)) codex.a.add(id);
  return codex.a.size !== before;
}

/** 스냅샷의 적 목록([id, 종류 번호, ...])에서 본 버그를 적는다. 새로 적은 것이 있으면 true */
export function recordEnemies(codex: Codex, list: readonly (readonly number[])[]): boolean {
  if (codex.e.size === ENEMY_IDS.length) return false;
  let changed = false;
  for (const row of list) {
    const id = ENEMY_IDS[row[1]!];
    if (id === undefined || codex.e.has(id)) continue;
    codex.e.add(id);
    changed = true;
  }
  return changed;
}

/** 도감 화면의 한 칸 */
export interface CodexEntry {
  id: string;
  found: boolean;
  /** 찾은 것은 아이콘, 아직이면 ❔ (버그는 아이콘이 없어 🐛) */
  icon: string;
  /** 찾은 것은 이름, 아직이면 ??? */
  name: string;
  /** 찾은 것은 설명. 아직이면 빈 문자열 (진화는 재료를 알려 준다) */
  text: string;
}

export interface CodexSection {
  title: string;
  found: number;
  total: number;
  entries: CodexEntry[];
}

const label = (id: UpgradeId): string => `${UPGRADES[id].icon} ${UPGRADES[id].name}`;

/** 진화의 재료: "✂️ Ctrl+X 최대 단계 + 📋 Stack Overflow", 합치기는 "🐤 카나리아 + 🦉 야근 부엉이 (둘 다 최대 단계)" */
export function recipeText(id: UpgradeId): string {
  const evo = evolutionOf(id);
  if (!evo) return '';
  if (evo.with === null) return `${evo.from.map(label).join(' + ')} (둘 다 최대 단계)`;
  return `${evo.from.map(label).join(' + ')} 최대 단계 + ${label(evo.with)}`;
}

function upgradeEntry(codex: Codex, id: UpgradeId): CodexEntry {
  const found = codex.u.has(id);
  const evolved = evolutionOf(id) !== undefined;
  if (found) {
    const def = UPGRADES[id];
    return { id, found, icon: def.icon, name: def.name, text: evolved ? `${def.desc} (재료: ${recipeText(id)})` : def.desc };
  }
  // 아직 만들지 못한 진화는 재료만 알려 준다 (레벨업 선택지에도 나오는 안내라 비밀이 아니다)
  return { id, found, icon: '❔', name: '???', text: evolved ? `재료: ${recipeText(id)}` : '' };
}

/** 버그의 설명: 걷기만 하지 않는 것(1.2.0)은 어떻게 하면 되는지도 알려 준다 */
const ENEMY_NOTES: Partial<Record<EnemyId, string>> = {
  stack_trace: '멀리서 멈춰 서서 한 발을 쏜다. 조준선이 보이면 옆으로 비켜서면 된다.',
  oom: '가까이 오면 부풀다가 터진다. 둘레의 버그도 함께 다친다. 부풀기 전에 잡으면 터지지 않는다.',
  outage: '금요일의 마지막 보스. 바닥에 떨어지는 🔍 원인을 주우면 크게 다치고 잠깐 멈춘다.',
};

function section(title: string, entries: CodexEntry[]): CodexSection {
  return { title, found: entries.filter((x) => x.found).length, total: entries.length, entries };
}

/** 도감 화면에 그릴 묶음: 무기, 진화, 패시브, 결정, 버그 (정의 순서) */
export function codexSections(codex: Codex): CodexSection[] {
  const evolvedIds = EVOLUTIONS.map((e) => e.id);
  const base = WEAPON_IDS.filter((id) => !evolutionOf(id));
  return [
    section('무기', base.map((id) => upgradeEntry(codex, id))),
    section('진화', evolvedIds.map((id) => upgradeEntry(codex, id))),
    section('패시브', PASSIVE_IDS.map((id) => upgradeEntry(codex, id))),
    section(
      '결정 (ADR)',
      ADR_IDS.map((id): CodexEntry => {
        const found = codex.a.has(id);
        const def = ADRS[id];
        return { id, found, icon: found ? def.icon : '❔', name: found ? def.name : '???', text: found ? `${def.good} / ${def.cost}` : '' };
      }),
    ),
    section(
      '버그',
      ENEMY_IDS.map((id): CodexEntry => {
        const found = codex.e.has(id);
        const def = ENEMIES[id];
        return { id, found, icon: found ? (def.boss ? '👾' : '🐛') : '❔', name: found ? def.name : '???', text: found ? [def.boss ? '보스' : '', ENEMY_NOTES[id] ?? ''].filter(Boolean).join('. ') : '' };
      }),
    ),
  ];
}

/** 전체 진행: 찾은 수 / 모두 */
export function codexProgress(codex: Codex): { found: number; total: number } {
  const all = codexSections(codex);
  return { found: all.reduce((s, x) => s + x.found, 0), total: all.reduce((s, x) => s + x.total, 0) };
}
