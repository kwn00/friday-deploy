/** 개발자 컨셉 콘텐츠 정의: 적(버그들), 무기(도구들), 패시브(개발자 버프) */

/**
 * 적 종류. 순서가 곧 통신에서 쓰는 번호다 (6비트, 64종까지). 새 것은 맨 뒤에 추가할 것.
 * 수치는 뱀서 위키의 같은 역할 적의 값을 그대로 옮겼다 (체력·공격력·넉백·빙결 저항·경험치). 예외: 월요일 아침의 빙결 저항 (아래 보스 주석).
 * 속도: 위키에 단위가 없어서, 뱀서 플레이어의 기본 속도를 적 속도 단위 200 으로 보고 우리 플레이어 기본 속도(70 px/s)에 맞췄다
 * (뱀서 값 × 70/200). 해골·좀비(100)는 플레이어의 절반, 박쥐(140)는 0.7배, 유령(200)은 플레이어와 같다.
 */
export const ENEMY_IDS = [
  'bug',
  'null_ptr',
  'merge_conflict',
  'mem_leak',
  'legacy_code',
  'bug_red',
  'off_by_one',
  'typo',
  'merge_hell',
  'tech_debt',
  'flaky_test',
  'bug_swarm',
  'boss_bug',
  'spaghetti',
  'god_class',
  'monolith',
  'monday',
  // 0.8.0 레거시 지하실
  'dead_code',
  'goto',
  'commented_out',
  'magic_number',
  'deprecated',
  'cobol',
  'todo_swarm',
  'mainframe',
  'y2k',
  // 1.2.0. 웨이브 표에는 넣지 않는다: 앞의 둘은 따로 센 시간에 (hazards.ts 의 spawnThreats), 전면 장애는 28분에 온다 (finale.ts)
  'stack_trace',
  'oom',
  'outage',
] as const;
export type EnemyId = (typeof ENEMY_IDS)[number];

export interface EnemyDef {
  name: string;
  /** 체력. lvHp 이면 나오는 순간 가까운 플레이어의 레벨을 곱한다 (뱀서의 HP x Level) */
  hp: number;
  lvHp?: boolean;
  /** 한 대 칠 때의 피해 (뱀서의 Power). 맞은 플레이어는 잠깐 무적이 된다 */
  power: number;
  /** 이동 속도 (px/s) */
  speed: number;
  /** 넉백을 받는 배율과 그 상한 (방화벽에 맞으면 상한까지 오른다). 음수면 맞을 때 오히려 끌려온다 */
  kb: number;
  kbMax: number;
  /**
   * 빙결 저항: 코드 프리즈의 빙결 확률(1)보다 크면 얼지 않는다 (디버거의 중단점도 같다. 디버거는 보스를 아예 멈추지 않는다).
   * 방화벽에 맞을 때마다 0.1 씩 줄어서 1.1 인 보스도 한 번 맞으면 언다. 월요일 아침은 방화벽의 약화를 받지 않아(debuffRes) 끝까지 얼지 않는다
   */
  resFreeze: number;
  xp: number;
  /** 크기(px) */
  r: number;
  boss?: boolean;
  /** git clean 에 지워지지 않는다 (뱀서의 instant kill resistance: 사신과 전면 장애) */
  killRes?: boolean;
  /** 방화벽의 약화(넉백·빙결 저항 깎기)를 받지 않는다 */
  debuffRes?: boolean;
  /** 플레이어를 쫓지 않고 처음 방향으로만 간다 (버그 떼) */
  fixed?: boolean;
}

const V = 70 / 200; // 뱀서 속도 → px/s

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  // 일반 (뱀서의 Pipeestrello, Zombie, Skeleton, Ghost, Mudman, Werewolf, Big Mummy, Flower Wall, Bat Swarm 과 같은 수치)
  bug: { name: '버그', hp: 1, power: 5, speed: 140 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 1, r: 5 },
  bug_red: { name: '빨간 버그', hp: 5, power: 5, speed: 140 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 1, r: 5 },
  null_ptr: { name: 'NullPointerException', hp: 10, power: 10, speed: 100 * V, kb: 0.8, kbMax: 3, resFreeze: 0, xp: 1, r: 6 },
  off_by_one: { name: 'Off-by-one', hp: 15, power: 10, speed: 100 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 2, r: 6 },
  typo: { name: '오타', hp: 10, power: 5, speed: 200 * V, kb: 0, kbMax: 3, resFreeze: 0, xp: 1.5, r: 5 },
  merge_conflict: { name: 'Merge Conflict', hp: 70, power: 10, speed: 100 * V, kb: 0.3, kbMax: 3, resFreeze: 0, xp: 2.5, r: 7 },
  merge_hell: { name: '머지 지옥', hp: 150, power: 10, speed: 100 * V, kb: 0.3, kbMax: 3, resFreeze: 0, xp: 2.5, r: 8 },
  mem_leak: { name: 'Memory Leak', hp: 180, power: 14, speed: 130 * V, kb: 0.8, kbMax: 3, resFreeze: 0, xp: 2, r: 7 },
  tech_debt: { name: '기술 부채', hp: 500, power: 20, speed: 80 * V, kb: 0, kbMax: 3, resFreeze: 0, xp: 3, r: 10 },
  flaky_test: { name: '깨지는 테스트', hp: 30, lvHp: true, power: 1, speed: 20 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 2, r: 6 },
  bug_swarm: { name: '버그 떼', hp: 1, power: 1, speed: 700 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 1, r: 4, fixed: true },
  // 보스 (뱀서의 Glowing Bat, Giant Werewolf, Giant Mummy, Mantichana 보스, Giant Bat 보스, The Reaper 와 같은 수치).
  // 닿는 피해는 1.2.0 에 절반쯤으로 낮췄다: 이제 예고하고 때리는 공격(hazards.ts)이 보스의 힘이다. 까닭 모르고 스쳐서 쓰러지지 않게.
  // 다만 월요일 아침(사신)의 빙결 저항은 위키에서 옮긴 1 이 아니라 1.1 이다: 30분 뒤에는 판 길이에 상한이 없고
  // 순위는 버틴 시간이 먼저라, 사신을 얼려 몇 분씩 더 버티지 못하게 한다. 사신은 멈추거나 밀어낼 수 없는 끝이다
  // (넉백은 음수라 밀려나지 않고 걷는 것보다 느려지지도 않으며(sim.ts 의 적 이동), 방화벽의 약화를 받지 않고,
  // 디버거는 보스를 멈추지 않는다)
  boss_bug: { name: '왕버그', hp: 50, lvHp: true, power: 8, speed: 140 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 30, r: 8, boss: true },
  legacy_code: { name: '레거시 코드', hp: 200, lvHp: true, power: 10, speed: 130 * V, kb: 0.1, kbMax: 1, resFreeze: 0, xp: 2, r: 12, boss: true },
  spaghetti: { name: '스파게티 코드', hp: 250, lvHp: true, power: 10, speed: 80 * V, kb: 0, kbMax: 1, resFreeze: 1.1, xp: 25, r: 13, boss: true },
  god_class: { name: 'God Class', hp: 150, lvHp: true, power: 10, speed: 160 * V, kb: 0, kbMax: 1, resFreeze: 1.1, xp: 50, r: 12, boss: true },
  monolith: { name: '모놀리스', hp: 500, lvHp: true, power: 10, speed: 140 * V, kb: 0, kbMax: 1, resFreeze: 1, xp: 25, r: 14, boss: true },
  monday: {
    name: '월요일 아침', hp: 655350, lvHp: true, power: 65535, speed: 1200 * V, kb: -0.5, kbMax: 0, resFreeze: 1.1, xp: 0, r: 10,
    boss: true, killRes: true, debuffRes: true,
  },
  // 0.8.0 레거시 지하실의 적. 같은 역할의 1스테이지 적(또는 뱀서의 적)에서 시작해 조금씩 세게 했다
  dead_code: { name: '죽은 코드', hp: 8, power: 8, speed: 100 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 1, r: 6 },
  goto: { name: 'goto', hp: 6, power: 6, speed: 170 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 1, r: 5 },
  commented_out: { name: '주석 처리된 코드', hp: 20, power: 10, speed: 200 * V, kb: 0.6, kbMax: 3, resFreeze: 0, xp: 1.5, r: 5 },
  magic_number: { name: '매직 넘버', hp: 45, power: 10, speed: 110 * V, kb: 0.5, kbMax: 3, resFreeze: 0, xp: 2, r: 6 },
  deprecated: { name: '@Deprecated', hp: 140, power: 12, speed: 95 * V, kb: 0.3, kbMax: 3, resFreeze: 0, xp: 2.5, r: 8 },
  cobol: { name: 'COBOL', hp: 450, power: 20, speed: 75 * V, kb: 0, kbMax: 3, resFreeze: 0, xp: 3, r: 11 },
  todo_swarm: { name: 'TODO 떼', hp: 1, power: 1, speed: 700 * V, kb: 1, kbMax: 3, resFreeze: 0, xp: 1, r: 4, fixed: true },
  mainframe: { name: '메인프레임', hp: 270, lvHp: true, power: 12, speed: 120 * V, kb: 0, kbMax: 1, resFreeze: 1, xp: 30, r: 15, boss: true },
  y2k: { name: 'Y2K 버그', hp: 180, lvHp: true, power: 10, speed: 170 * V, kb: 0, kbMax: 1, resFreeze: 1.1, xp: 50, r: 12, boss: true },
  // 1.2.0. 예고하고 때리는 적 (뱀서에는 없는 우리 규칙이라 속도도 px/s 로 바로 적는다). 무엇을 하는지는 hazards.ts 의 think
  /** 멀찍이 멈춰서 느린 탄을 하나씩 쏜다 */
  stack_trace: { name: '스택 트레이스', hp: 40, power: 8, speed: 25, kb: 0.8, kbMax: 3, resFreeze: 0, xp: 2.5, r: 6 },
  /** 닿아도 아프지 않다. 다가와 부풀다가 터진다 (먼저 잡으면 터지지 않는다) */
  oom: { name: 'OOM', hp: 90, power: 0, speed: 63, kb: 0, kbMax: 3, resFreeze: 0, xp: 2, r: 8 },
  /** 28분의 최종 보스 (finale.ts). 밀리지도 얼지도 않고(방화벽의 약화도 받지 않는다) git clean 에 지워지지 않는다. 체력바는 보인다 */
  outage: { name: '전면 장애', hp: 500, lvHp: true, power: 25, speed: 38, kb: 0, kbMax: 0, resFreeze: 1.1, xp: 100, r: 18, boss: true, killRes: true, debuffRes: true },
};

/* ───────────── 스테이지 (1분에 웨이브 하나) ─────────────
 * 규칙은 뱀서와 같다: 간격마다 화면의 적이 최소보다 적으면 최소까지 한꺼번에 채우고, 아니면 종류마다 한 마리씩 더 나온다.
 * 일반 적이 300 이상이면 더 나오지 않는다 (보스·이벤트는 500 까지). 표 자체는 우리 스테이지로 새로 짰다. */

/** 상자: [기본 단계(1~3), 5개 확률, 3개 확률, 1개 확률] (확률은 %, 운이 곱해진다) */
export type ChestOdds = readonly [base: 1 | 2 | 3, p5: number, p3: number, p1: number];

export interface WaveEvent {
  /** swarm: 버그 떼가 한쪽에서 화면을 가로지른다 / ring: 깨지는 테스트가 둘레를 에워싸고 좁혀 온다 */
  kind: 'swarm' | 'ring';
  /** 그 분이 시작되고 몇 초 뒤에 */
  at: number;
  /** 일어날 확률. 반복마다 따로 굴리고 운으로 나눈다 (뱀서: 운이 좋으면 덜 일어난다) */
  chance: number;
  /** 몇 번, 몇 초 간격으로 */
  repeat: number;
  delay: number;
  /** 한 번에 나오는 수 */
  count: number;
  /** 나온 적이 남아 있는 시간(초) (버그 떼 6초, 포위 30~60초) */
  life: number;
}

export interface Wave {
  types: readonly EnemyId[];
  min: number;
  /** 스폰을 시도하는 간격(초) */
  interval: number;
  boss?: { type: EnemyId; chest: ChestOdds };
  events?: readonly WaveEvent[];
}

const swarm = (chance: number, repeat = 1, delay = 5, count = 30, at = 5): WaveEvent => ({ kind: 'swarm', at, chance, repeat, delay, count, life: 6 });
const ring = (chance: number, count = 24, life = 30, at = 1): WaveEvent => ({ kind: 'ring', at, chance, repeat: 1, delay: 0, count, life });

/**
 * 0분부터 29분까지의 웨이브. 28분부터는 표의 보스 대신 전면 장애가 온다 (finale.ts). 못 이기고 30분이 되면 화면의 적이 모두 사라지고 '월요일 아침'이 온다.
 * 1.2.0 에 봇으로 다시 맞췄다. 3~9분은 처음 온 사람이 버틸 만큼 성기게 했고(머지 지옥은 9분에서 뺐다), 11~15분과 19·23분은 졸개가 7분부터 질겨지고
 * (StageDef.growth) 보스가 예고하고 때리면서 새 벽이 된 자리라 수를 줄였다 (15분은 포위도: 에워싸인 채 레거시 코드의 웅덩이를 만났다)
 */
export const STAGE: readonly Wave[] = [
  { types: ['bug'], min: 12, interval: 1.0 },
  { types: ['bug', 'bug_red'], min: 25, interval: 1.0, boss: { type: 'boss_bug', chest: [1, 0, 0, 30] } },
  { types: ['bug_red', 'null_ptr'], min: 40, interval: 0.5, events: [swarm(1, 2, 6)] },
  { types: ['off_by_one'], min: 30, interval: 0.3 },
  { types: ['off_by_one', 'null_ptr', 'typo'], min: 28, interval: 1.2, boss: { type: 'boss_bug', chest: [1, 0, 5, 40] }, events: [swarm(0.15)] },
  { types: ['typo', 'merge_conflict'], min: 20, interval: 1.0, events: [ring(1, 24)] },
  { types: ['merge_conflict', 'null_ptr'], min: 26, interval: 0.7, boss: { type: 'god_class', chest: [1, 1, 5, 100] } },
  { types: ['bug_red', 'merge_conflict', 'off_by_one'], min: 70, interval: 0.5, events: [swarm(0.7, 3, 8)] },
  { types: ['merge_hell'], min: 25, interval: 1.0, boss: { type: 'boss_bug', chest: [2, 3, 10, 50] } },
  { types: ['merge_conflict', 'null_ptr', 'typo'], min: 36, interval: 1.0, boss: { type: 'monolith', chest: [1, 3, 10, 50] }, events: [swarm(0.6, 2, 12)] },
  { types: ['mem_leak'], min: 15, interval: 1.0, events: [ring(1, 32, 60)] },
  { types: ['off_by_one'], min: 180, interval: 0.15, boss: { type: 'boss_bug', chest: [1, 1, 5, 50] } },
  { types: ['mem_leak', 'typo', 'merge_conflict'], min: 40, interval: 0.35, events: [swarm(0.2)] },
  { types: ['mem_leak', 'typo', 'merge_conflict'], min: 90, interval: 0.7, boss: { type: 'boss_bug', chest: [1, 3, 10, 100] }, events: [swarm(0.7, 10, 2)] },
  { types: ['merge_hell', 'mem_leak'], min: 30, interval: 0.3 },
  { types: ['mem_leak', 'merge_hell', 'merge_conflict'], min: 75, interval: 0.3, boss: { type: 'legacy_code', chest: [1, 3, 10, 100] }, events: [ring(0.5, 24, 30)] },
  { types: ['tech_debt'], min: 30, interval: 0.8 },
  { types: ['tech_debt', 'merge_hell'], min: 72, interval: 0.5, boss: { type: 'boss_bug', chest: [1, 3, 10, 100] } },
  { types: ['tech_debt', 'merge_conflict'], min: 110, interval: 0.5, events: [swarm(0.5, 5, 4)] },
  { types: ['tech_debt', 'mem_leak', 'merge_hell'], min: 100, interval: 0.35, boss: { type: 'spaghetti', chest: [1, 3, 10, 100] } },
  { types: ['flaky_test'], min: 280, interval: 0.1, events: [swarm(0.7, 10, 2)] },
  { types: ['flaky_test', 'tech_debt'], min: 220, interval: 0.1, boss: { type: 'boss_bug', chest: [1, 3, 10, 100] } },
  { types: ['tech_debt', 'merge_hell'], min: 300, interval: 0.1 },
  { types: ['tech_debt', 'mem_leak'], min: 150, interval: 0.15, boss: { type: 'monolith', chest: [1, 3, 10, 100] }, events: [ring(1, 40)] },
  { types: ['flaky_test', 'merge_hell'], min: 300, interval: 0.1 },
  { types: ['tech_debt'], min: 150, interval: 0.1, boss: { type: 'god_class', chest: [1, 3, 10, 100] }, events: [swarm(0.7, 10, 2)] },
  { types: ['tech_debt', 'flaky_test'], min: 160, interval: 0.1, boss: { type: 'boss_bug', chest: [1, 3, 10, 100] } },
  { types: ['tech_debt', 'merge_hell', 'merge_conflict'], min: 300, interval: 0.1, events: [swarm(1, 15, 3)] },
  { types: ['mem_leak', 'tech_debt'], min: 300, interval: 0.1, boss: { type: 'legacy_code', chest: [1, 3, 10, 100] } },
  { types: ['tech_debt', 'mem_leak', 'merge_hell'], min: 300, interval: 0.1, boss: { type: 'spaghetti', chest: [1, 3, 10, 100] }, events: [ring(1, 40)] },
];

/**
 * 레거시 지하실(0.8.0)의 웨이브. 1스테이지보다 적이 많고 빨리 세진다 (체력도 STAGES 의 hpMul 만큼 더).
 * 2~4분은 1.0.1 에 낮췄다. 플레이어와 같은 속도라 떼어 놓을 수 없는 '주석 처리된 코드'가 2분부터 스무 마리 넘게 깔려서,
 * 사람처럼 0.2초 늦게 움직이는 봇은 2분을 맞은 판의 열에 여덟이 그 1분에 쓰러졌고, 그것만 빼면 3분의 '매직 넘버'(1초에 4마리)가 다음 벽이었다.
 * 이제 빠른 적은 4분에 셋 중 하나로 처음 나오고, 3분은 죽은 코드가 반이다. 벽이 다시 생기지 않는지는 stage.test.ts 가 본다.
 * 1.2.0 에는 11~15분과 19·23분의 수를 줄이고(벽), 13분의 goto 를 죽은 코드로, 17·26분의 레거시 코드를 왕버그로 바꿨다 (예고 공격이 너무 많이 겹쳤다)
 */
const BASEMENT: readonly Wave[] = [
  { types: ['dead_code'], min: 15, interval: 1.0 },
  { types: ['dead_code', 'goto'], min: 30, interval: 1.0, boss: { type: 'boss_bug', chest: [1, 0, 0, 30] } },
  { types: ['goto', 'dead_code'], min: 45, interval: 0.5, events: [swarm(1, 2, 6)] },
  { types: ['dead_code', 'magic_number'], min: 40, interval: 0.5 },
  { types: ['magic_number', 'dead_code', 'commented_out'], min: 36, interval: 1.0, boss: { type: 'boss_bug', chest: [1, 0, 5, 40] }, events: [swarm(0.15)] },
  { types: ['commented_out', 'deprecated'], min: 25, interval: 1.0, events: [ring(1, 24)] },
  { types: ['deprecated', 'goto'], min: 50, interval: 0.5, boss: { type: 'y2k', chest: [1, 1, 5, 100] } },
  { types: ['dead_code', 'deprecated', 'magic_number'], min: 100, interval: 0.5, events: [swarm(0.7, 3, 8)] },
  { types: ['deprecated'], min: 35, interval: 1.0, boss: { type: 'legacy_code', chest: [2, 3, 10, 50] } },
  { types: ['deprecated', 'commented_out'], min: 60, interval: 0.5, boss: { type: 'mainframe', chest: [1, 3, 10, 50] }, events: [swarm(0.6, 2, 12)] },
  { types: ['cobol'], min: 15, interval: 1.0, events: [ring(1, 32, 60)] },
  { types: ['magic_number'], min: 180, interval: 0.2, boss: { type: 'boss_bug', chest: [1, 1, 5, 50] } },
  { types: ['cobol', 'commented_out', 'deprecated'], min: 45, interval: 0.6, events: [swarm(0.2)] },
  { types: ['cobol', 'dead_code'], min: 110, interval: 0.8, boss: { type: 'legacy_code', chest: [1, 3, 10, 100] }, events: [swarm(0.7, 10, 2)] },
  { types: ['deprecated', 'cobol'], min: 36, interval: 0.3 },
  { types: ['cobol', 'deprecated', 'magic_number'], min: 112, interval: 0.28, boss: { type: 'spaghetti', chest: [1, 3, 10, 100] }, events: [ring(0.8, 32, 60)] },
  { types: ['tech_debt', 'cobol'], min: 38, interval: 0.9 },
  { types: ['cobol', 'deprecated'], min: 88, interval: 0.42, boss: { type: 'boss_bug', chest: [1, 3, 10, 100] } },
  { types: ['cobol', 'magic_number'], min: 120, interval: 0.5, events: [swarm(0.5, 5, 4)] },
  { types: ['cobol', 'tech_debt', 'deprecated'], min: 100, interval: 0.45, boss: { type: 'y2k', chest: [1, 3, 10, 100] } },
  { types: ['flaky_test'], min: 290, interval: 0.1, events: [swarm(0.7, 10, 2)] },
  { types: ['flaky_test', 'cobol'], min: 230, interval: 0.1, boss: { type: 'legacy_code', chest: [1, 3, 10, 100] } },
  { types: ['cobol', 'deprecated'], min: 300, interval: 0.1 },
  { types: ['cobol', 'tech_debt'], min: 150, interval: 0.25, boss: { type: 'mainframe', chest: [1, 3, 10, 100] }, events: [ring(1, 40)] },
  { types: ['flaky_test', 'deprecated'], min: 300, interval: 0.1 },
  { types: ['cobol'], min: 150, interval: 0.1, boss: { type: 'god_class', chest: [1, 3, 10, 100] }, events: [swarm(0.7, 10, 2)] },
  { types: ['cobol', 'flaky_test'], min: 180, interval: 0.1, boss: { type: 'boss_bug', chest: [1, 3, 10, 100] } },
  { types: ['cobol', 'deprecated', 'magic_number'], min: 300, interval: 0.1, events: [swarm(1, 15, 3)] },
  { types: ['tech_debt', 'cobol'], min: 300, interval: 0.1, boss: { type: 'mainframe', chest: [1, 3, 10, 100] } },
  { types: ['cobol', 'tech_debt', 'deprecated'], min: 300, interval: 0.1, boss: { type: 'y2k', chest: [1, 3, 10, 100] }, events: [ring(1, 40)] },
];

/**
 * 스테이지 (0.8.0). 순서가 곧 통신에서 쓰는 번호다 (hello 의 stage, 대기실의 stage 메시지): 새 것은 맨 뒤에 추가할 것.
 * 첫 스테이지(office)의 순위표는 예전 이름('solo', 'coop')을 그대로 써서, 0.8.0 전 기록이 그 스테이지의 기록으로 남는다.
 */
export const STAGE_IDS = ['office', 'basement'] as const;
export type StageId = (typeof STAGE_IDS)[number];
export const DEFAULT_STAGE: StageId = 'office';

/**
 * 후반의 웨이브 보스는 from 분부터 체력이 hp 배다 (이미 체력이 큰 모놀리스와 메인프레임은 big 배) (1.2.0. sim.ts 의 spawnEnemies).
 * 그 전에는 나오자마자 쓰러져서 무엇을 하는 보스인지 볼 틈이 없었다
 */
export const LATE_BOSS = { from: 16, hp: 2.2, big: 1.7 };

/** 웨이브 표와 따로 더 오는 보스 (1.2.0): 그 분이 시작될 때 하나 더 */
export interface ExtraBoss {
  minute: number;
  type: EnemyId;
  chest: ChestOdds;
  /** 보통 체력에 곱하는 값 */
  hpMul: number;
}

/** 두 스테이지에 똑같이 더 오는 보스: 웨이브 표에 보스가 드문 16분 뒤를 채운다. 상자는 가장 작은 것 */
const EXTRA_BOSSES: readonly ExtraBoss[] = (
  [
    [16, 'legacy_code'],
    [18, 'spaghetti'],
    [20, 'monolith'],
    [22, 'god_class'],
    [24, 'y2k'],
    [26, 'mainframe'],
  ] as const
).map(([minute, type]) => ({ minute, type, chest: [1, 0, 0, 0], hpMul: 0.96 }));

export interface StageDef {
  name: string;
  /** 고르는 화면의 한 줄 소개 */
  blurb: string;
  icon: string;
  /** 0분부터 29분까지의 웨이브 */
  waves: readonly Wave[];
  /** 모든 적의 체력에 곱한다 (보스 포함, 월요일 아침 제외) */
  hpMul: number;
  /** 버그 떼 이벤트(swarm)에 나오는 적 */
  swarm: EnemyId;
  /** 졸개의 체력이 7분부터 1분마다 늘어나는 몫 (1.2.0. sim.ts 의 spawnEnemy). 0 이면 늘지 않는다 */
  growth: number;
  /** 웨이브 표의 보스와 따로 더 오는 보스 (1.2.0) */
  extraBosses: readonly ExtraBoss[];
}

export const STAGES: Record<StageId, StageDef> = {
  office: { name: '금요일 사무실', blurb: '익숙한 사무실. 처음이라면 여기서', icon: '🏢', waves: STAGE, hpMul: 1, swarm: 'bug_swarm', growth: 0.34, extraBosses: EXTRA_BOSSES },
  basement: { name: '레거시 지하실', blurb: '더 많고 더 질긴 옛날 버그들', icon: '🕯️', waves: BASEMENT, hpMul: 1.2, swarm: 'todo_swarm', growth: 0.18, extraBosses: EXTRA_BOSSES },
};

export const isStageId = (v: unknown): v is StageId => typeof v === 'string' && (STAGE_IDS as readonly string[]).includes(v);
/** 통신 번호 → 스테이지 (범위 밖이면 undefined) */
export const stageAt = (i: number): StageId | undefined => STAGE_IDS[i];

/** 판의 제한 시간(초). 전면 장애를 이긴 판은 이때 끝나고, 못 이긴 판은 화면의 적이 모두 사라진 뒤 6초 뒤부터 1분마다 '월요일 아침'(사신)이 하나씩 온다 */
export const STAGE_TIME = 30 * 60;

/**
 * 투사체·소환물 종류. 순서가 곧 통신에서 쓰는 번호다 (중간에 끼워 넣지 말고 뒤에 추가할 것).
 * 소환물(카나리아, 부엉이, 고양이, 24시간 모니터링의 감시 새 watch)도 위치가 움직이는 것이라 투사체 목록으로 보낸다.
 */
export const SHOT_KINDS = ['log', 'regex', 'ai', 'book', 'rollback', 'ping', 'packet', 'bomb', 'canary', 'owl', 'cat', 'drill', 'breakpoint', 'socket', 'watch'] as const;
export type ShotKind = (typeof SHOT_KINDS)[number];

/**
 * 바닥에 생기는 공격 영역 종류 (통신 번호 = 순서). 그리는 모양:
 * slash: 각도 a 방향으로 길이 r 인 베기 (aux 의 맨 아래 비트가 1 이면 해커톤) / pool: 반경 r 웅덩이 / bolt: 반경 r 번개 / wipe: 반경 r 전체 지우기 /
 * blast: 반경 r 폭발 / band: 폭 r 의 세로 띠 / trail: 반경 r 발자국 (진화한 것은 잔디) / beam: 각도 a 방향 길이 r 광선 / fire: 반경 r 불바다(금요일 배포) /
 * wave: 생긴 자리에서 반경 r 까지 남는 시간 동안 고르게 퍼지는 고리(패킷 플러딩. aux 는 그려 줄 고리 수).
 * wipe 의 aux 는 0 이면 git clean, 1 이면 rm -rf node_modules (색만 다르다). blast 의 aux 는 0 이면 주황, 1 이면 24시간 모니터링(청록)
 */
export const ZONE_KINDS = ['slash', 'pool', 'bolt', 'wipe', 'blast', 'band', 'trail', 'beam', 'fire', 'wave'] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

/* ───────────── 강화 (무기 · 패시브) ─────────────
 * 순서가 곧 통신에서 쓰는 번호다 (스냅샷에 내 강화 단계를 UPGRADE_IDS 의 번호로 싣는다). 새 것은 각 목록의 맨 뒤에 추가할 것. */

export const WEAPON_IDS = [
  'console_log',
  'rubber_duck',
  'regex',
  'ai_agent',
  'ctrl_x',
  'brick_book',
  'rollback',
  'firewall',
  'hotfix',
  'ping_pong',
  'hot_reload',
  'git_clean',
  'canary',
  'night_owl',
  'broadcast',
  'multicast',
  'keyboard_cat',
  'infinite_scroll',
  'commit_history',
  'code_freeze',
  'two_factor',
  'sprint',
  'logic_bomb',
  // 진화한 무기 (레벨업 선택지에는 나오지 않는다. 보물상자로만 바뀐다: EVOLUTIONS)
  'debugger',
  'websocket',
  'friday_deploy',
  'rm_rf',
  'monitoring',
  'flooding',
  // 0.4.0 에 더한 진화 (뒤에만 붙인다: 스냅샷의 내 강화 단계가 이 순서다)
  'git_reset',
  'grep_r',
  'agi',
  // 0.6.0 에 더한 진화 (뒤에만 붙인다)
  'copy_paste',
  'taocp',
  'hmr',
  'wfh',
  'doomscroll',
  'absolute_zero',
  'fork_bomb',
  // 1.1.0 에 더한 진화 (뒤에만 붙인다)
  'code_review',
  'do_not_disturb',
  'grass',
  'security_key',
  'hackathon',
] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export const PASSIVE_IDS = [
  'coffee',
  'mech_keyboard',
  'stack_overflow',
  'npm_install',
  'dark_mode',
  'dual_monitor',
  'test_coverage',
  'work_life',
  'cdn',
  'keep_alive',
  'git_fork',
  'deploy_prayer',
  'side_project',
  'prod_hotfix',
  'snapshot',
] as const;
export type PassiveId = (typeof PASSIVE_IDS)[number];

export const UPGRADE_IDS = [...WEAPON_IDS, ...PASSIVE_IDS] as const;
export type UpgradeId = WeaponId | PassiveId;

/**
 * 생존·편의 패시브 7종 (무기를 세게 하지 않는 것): 고르면 모든 무기의 피해가 조금 오른다 (우리 규칙. 뱀서에는 없다. stats.ts 의 mightOf).
 * 고르는 결정은 1단계에서 나므로 1단계에 몰았다: 1단계 +5%, 2~5단계는 +1%씩 (하나에 최대 +9%, 6칸을 모두 채우면 +54% 로
 * Stack Overflow 5단계 +50% 와 비슷하다). 스냅샷(다 쓰면 칸에서 빠진다)과 저주(운영 서버 직접 수정)는 넣지 않는다
 */
export const SUPPORT_PASSIVES = ['coffee', 'npm_install', 'dark_mode', 'test_coverage', 'work_life', 'side_project', 'deploy_prayer'] as const satisfies readonly PassiveId[];
/** 생존·편의 패시브 하나가 그 단계까지 더하는 피해 배율 (단계 0 이면 0) */
export const supportMight = (level: number): number => (level > 0 ? 0.04 + 0.01 * Math.min(level, 5) : 0);

/**
 * 한 번 가지면 더 오르지 않는 것: 가진 뒤에는 레벨업 선택지와 보물상자에 나오지 않는다 (sim.ts 의 offerPool, openChest).
 * 운영 서버 직접 수정(저주): 금요일 배포의 짝으로 1단계만 노려도, 가진 것을 먼저 넣는 굴림과 보물상자로 원하지 않는 단계가 붙었다.
 * 최대 단계(max)는 낮추지 않는다: 예전 기록의 2~5단계가 ownedUpgrades 에서 버려져 순위표에서 사라지지 않게
 */
export const PICK_ONCE: readonly UpgradeId[] = ['prod_hotfix'];

/** 한 판에 가질 수 있는 무기 / 패시브 수 (처음 갖고 시작하는 무기 포함) */
export const WEAPON_SLOTS = 6;
export const PASSIVE_SLOTS = 6;

/**
 * 무기의 능력치. 단계가 오르면 levels 의 값이 더해진다. 수치는 뱀서 위키의 같은 무기 값(피해·쿨다운·개수·지속·관통·최대 단계)에서
 * 시작해 우리 밸런스로 고친다 (0.4.0 부터. 고친 값과 까닭은 docs/releases 와 upgrades.test.ts 의 수치 표에 있다).
 * 최대 단계는 바꾸지 않는다 (예전 기록의 단계가 ownedUpgrades 에서 버려지지 않게).
 * 크기와 속도는 우리 화면 단위(px)라 기본값은 우리 것이고, 단계 증가분만 비율로 옮겼다.
 * - dmg: 한 번 맞힐 때의 피해 (Stack Overflow 로 늘어난다)
 * - cd: 쿨다운(초). 다시 쓰기까지의 시간 (기계식 키보드로 줄어든다)
 * - amount: 한 번에 나가는 개수 (git fork 로 늘어난다)
 * - area: 크기(px). 반경·길이 등 무기마다 뜻이 다르다. 단계 증가분은 기본값에 대한 비율이다 (0.2 = +20%). 듀얼 모니터로 커진다
 * - speed: 빠르기(px/s 또는 rad/s). 단계 증가분은 비율이다. CDN 으로 빨라진다
 * - dur: 지속 시간(초) (keep-alive 로 늘어난다)
 * - pierce: 한 개가 더 맞힐 수 있는 적 수 (뱀서의 pierce 1 = 우리 0)
 * - chance: 무기마다 따로 쓰는 확률 (git clean: 아이템을 남길 확률). 운으로 커진다
 */
export interface WeaponStats {
  dmg: number;
  cd: number;
  amount: number;
  area: number;
  speed: number;
  dur: number;
  pierce: number;
  chance: number;
}

/** 무기가 받지 않는 패시브 (뱀서 위키의 "Ignores ..." 를 옮긴 것) */
export type StatKind = 'might' | 'cd' | 'amount' | 'area' | 'speed' | 'dur';

export interface WeaponDef {
  kind: 'weapon';
  name: string;
  icon: string;
  desc: string;
  max: number;
  base: WeaponStats;
  /** levels[i] = (i + 2) 단계에서 더해지는 값 */
  levels: Partial<WeaponStats>[];
  /** 레벨업 선택지에 나오는 무게 (뱀서의 rarity) */
  rarity: number;
  /** 맞힌 적을 밀어내는 세기 (뱀서의 knockback). 0 이면 밀지 않는다 */
  kb: number;
  /** 치명타: 확률(운이 곱해진다)과 배율 */
  crit?: { chance: number; mult: number };
  /** 남아 있는 공격이 같은 적을 다시 다치게 하는 간격(초) (뱀서의 hitbox delay) */
  rehit?: number;
  ignores?: StatKind[];
  /** 선택지 문구에서 능력치 이름을 바꿔 부를 때 (예: 2단계 인증의 개수 = 방패) */
  labels?: Partial<Record<keyof WeaponStats, string>>;
}

export interface PassiveDef {
  kind: 'passive';
  name: string;
  icon: string;
  desc: string;
  max: number;
  /** 단계마다 붙는 효과 (선택지에 보여준다). 배열이면 단계마다 다르다: per[단계 - 1] */
  per: string | string[];
  /** 레벨업 선택지에 나오는 무게 (뱀서의 rarity) */
  rarity: number;
}

export type UpgradeDef = WeaponDef | PassiveDef;

type Extra = Pick<WeaponDef, 'rarity' | 'kb'> & Partial<Pick<WeaponDef, 'crit' | 'rehit' | 'ignores' | 'labels'>>;
type Base = Omit<WeaponStats, 'chance'> & { chance?: number };

const W = (name: string, icon: string, desc: string, base: Base, levels: Partial<WeaponStats>[], extra: Extra): WeaponDef => ({
  kind: 'weapon',
  name,
  icon,
  desc,
  max: levels.length + 1,
  base: { chance: 0, ...base },
  levels,
  ...extra,
});
const P = (name: string, icon: string, desc: string, per: string | string[], rarity: number, max = 5): PassiveDef => ({
  kind: 'passive',
  name,
  icon,
  desc,
  max,
  per,
  rarity,
});
/** 생존·편의 패시브의 단계별 문구: 본래 효과 뒤에 그 단계에서 오르는 피해량(supportMight)을 붙인다 */
const withMight = (per: string | string[], max = 5): string[] =>
  Array.from({ length: max }, (_, i) => `${Array.isArray(per) ? per[i] : per}, 피해량 +${Math.round((supportMight(i + 1) - supportMight(i)) * 100)}%`);

/** 카나리아·야근 부엉이 (뱀서의 Peachone·Ebony Wings 에서 시작. 0.4.0: 1단계 피해 10 → 15, 3단계 증가분 10 → 5 로 8단계 30 은 그대로) */
const BIRD: [Base, Partial<WeaponStats>[]] = [
  { dmg: 15, cd: 1.0, amount: 4, area: 18, speed: 1.4, dur: 4.0, pierce: 0 },
  [
    { amount: 1, area: 0.4 },
    { amount: 1, dmg: 5 },
    { amount: 1, cd: -0.25 },
    { amount: 1, area: 0.4 },
    { amount: 1, dmg: 10 },
    { amount: 1, cd: -0.25 },
    { amount: 1, area: 0.4 },
  ],
];
/**
 * 브로드캐스트·멀티캐스트 (뱀서의 Phiera Der Tuphello·Eight The Sparrow 에서 시작).
 * 0.4.0: 7단계 속도 +50% → +25% (한 틱에 19.5px 를 가서 작은 적을 건너뛰었다. 16px 면 판정 폭 안이다)
 */
const CAST: [Base, Partial<WeaponStats>[]] = [
  { dmg: 5, cd: 1.4, amount: 1, area: 5, speed: 260, dur: 0.9, pierce: 0 },
  [{ amount: 1 }, { pierce: 2 }, { amount: 1 }, { dmg: 5 }, { pierce: 2 }, { dmg: 5, speed: 0.25 }, { pierce: 2 }],
];

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  /* ── 무기 (뱀서의 같은 무기: Magic Wand, King Bible, Knife, Fire Wand, Whip, Axe, Cross, Garlic, Santa Water, Runetracer,
   *    Lightning Ring, Pentagram, Peachone, Ebony Wings, Phiera Der Tuphello, Eight The Sparrow, Gatti Amari, Song of Mana,
   *    Shadow Pinion, Clock Lancet, Laurel, Vento Sacro, Bracelet 순서) ── */
  console_log: W('console.log()', '🖨️', '가장 가까운 버그에게 로그를 찍는다. 디버거는 사치.',
    { dmg: 10, cd: 1.2, amount: 1, area: 4, speed: 220, dur: 1.0, pierce: 0 },
    [{ amount: 1 }, { cd: -0.2 }, { amount: 1 }, { dmg: 10 }, { amount: 1 }, { pierce: 1 }, { dmg: 10 }],
    { rarity: 100, kb: 1, ignores: ['dur'] }),
  rubber_duck: W('러버덕', '🦆', '잠깐씩 주위를 도는 오리. 설명하다 보면 버그가 죽는다.',
    { dmg: 10, cd: 2.5, amount: 1, area: 36, speed: 2.6, dur: 3.0, pierce: 0 },
    [{ amount: 1 }, { area: 0.25, speed: 0.3 }, { dur: 0.5, dmg: 10 }, { amount: 1 }, { area: 0.25, speed: 0.3 }, { dur: 0.5, dmg: 10 }, { amount: 1 }],
    { rarity: 80, kb: 1, rehit: 1.7 }),
  regex: W('정규표현식', '🔣', '가장 가까운 버그 쪽으로 나란히 날린다. 쓴 사람도 못 읽는다.',
    { dmg: 10, cd: 1.0, amount: 1, area: 5, speed: 320, dur: 0.75, pierce: 0 },
    [{ amount: 1 }, { amount: 1, dmg: 5 }, { amount: 1 }, { pierce: 1 }, { amount: 1 }, { amount: 1, dmg: 5 }, { pierce: 1 }],
    { rarity: 100, kb: 0.5, ignores: ['dur'] }),
  // AI 에이전트 (0.4.0): 쿨 3 → 2, 6단계 +1발, 8단계 관통 +1. 한 버그만 맞히는 탓에 8단계도 22분에 console.log 8단계보다 약해서
  // (최종 수치 재측정: 22분 DPS 171 대 229) 마지막 단계에 한 마리를 더 꿰뚫게 했다
  ai_agent: W('AI 에이전트', '🤖', '아무 버그 하나를 골라 여러 발을 세게 쏜다.',
    { dmg: 20, cd: 2.0, amount: 3, area: 6, speed: 180, dur: 1.4, pierce: 0 },
    [{ dmg: 10 }, { dmg: 10, speed: 0.2 / 0.75 }, { dmg: 10 }, { dmg: 10, speed: 0.2 / 0.75 }, { dmg: 10, amount: 1 }, { dmg: 10, speed: 0.2 / 0.75 }, { dmg: 10, pierce: 1 }],
    { rarity: 80, kb: 1, ignores: ['dur'] }),
  ctrl_x: W('Ctrl+X', '✂️', '바라보는 쪽을 옆으로 크게 잘라낸다. 개수가 늘면 반대쪽도.',
    { dmg: 15, cd: 1.1, amount: 1, area: 64, speed: 0, dur: 0.15, pierce: 0 },
    [{ amount: 1 }, { dmg: 5 }, { dmg: 5, area: 0.1 }, { dmg: 5 }, { dmg: 5, area: 0.1 }, { dmg: 5 }, { dmg: 5 }],
    { rarity: 100, kb: 1, ignores: ['speed', 'dur'] }),
  brick_book: W('벽돌책', '🧱', '두꺼운 기술서를 던진다. 위로 날아갔다 떨어지며 버그를 짓누른다.',
    { dmg: 20, cd: 3.0, amount: 1, area: 8, speed: 260, dur: 3.0, pierce: 2 },
    [{ amount: 1 }, { dmg: 20 }, { pierce: 2 }, { amount: 1 }, { dmg: 20 }, { pierce: 2 }, { dmg: 20 }],
    { rarity: 100, kb: 1, ignores: ['dur'] }),
  rollback: W('롤백', '↩️', '부메랑처럼 날아갔다 돌아온다. 오가며 두 번 벤다.',
    { dmg: 5, cd: 2.0, amount: 1, area: 9, speed: 300, dur: 1.8, pierce: 999 },
    [{ dmg: 10 }, { area: 0.1, speed: 0.25 }, { amount: 1 }, { dmg: 10 }, { area: 0.1, speed: 0.25 }, { amount: 1 }, { dmg: 10 }],
    { rarity: 80, kb: 1, ignores: ['dur'] }),
  firewall: W('방화벽', '🔥', '내 주위의 버그를 계속 태운다. 맞을수록 잘 밀리고 잘 언다.',
    { dmg: 8, cd: 1.3, amount: 1, area: 30, speed: 0, dur: 0, pierce: 0 },
    [{ area: 0.4 }, { cd: -0.1 }, { area: 0.2, dmg: 1 }, { cd: -0.1, dmg: 2 }, { area: 0.2, dmg: 1 }, { cd: -0.1, dmg: 1 }, { area: 0.2, dmg: 2 }],
    { rarity: 70, kb: 0, ignores: ['speed', 'amount', 'dur'] }),
  hotfix: W('핫픽스', '💧', '급하게 뿌린 패치가 바닥에 고인다. 밟은 버그가 녹는다.',
    { dmg: 10, cd: 4.5, amount: 1, area: 22, speed: 0, dur: 2.0, pierce: 0 },
    [{ amount: 1, area: 0.2 }, { dur: 0.5, dmg: 10 }, { amount: 1, area: 0.2 }, { dur: 0.25, dmg: 10 }, { amount: 1, area: 0.2 }, { dur: 0.25, dmg: 5 }, { area: 0.2, dmg: 5 }],
    { rarity: 100, kb: 0, rehit: 0.5, ignores: ['speed'] }),
  ping_pong: W('핑퐁', '🏓', '아무 방향으로 날아가 화면 끝쯤에서 튕긴다. 계속 오가며 맞힌다.',
    { dmg: 15, cd: 3.0, amount: 1, area: 6, speed: 200, dur: 2.25, pierce: 999 },
    [{ speed: 0.2 }, { dur: 0.25, dmg: 5 }, { amount: 1 }, { dmg: 5, speed: 0.2 }, { dur: 0.25, dmg: 5 }, { amount: 1 }, { dur: 0.5 }],
    { rarity: 80, kb: 1, rehit: 0.5 }),
  hot_reload: W('핫 리로드', '⚡', '갑자기 번쩍. 주변의 아무 버그에게나 내리친다.',
    { dmg: 15, cd: 4.5, amount: 2, area: 14, speed: 0, dur: 0.25, pierce: 0 },
    [{ amount: 1 }, { area: 1.0, dmg: 10 }, { amount: 1 }, { area: 1.0, dmg: 20 }, { amount: 1 }, { area: 1.0, dmg: 20 }, { amount: 1 }],
    { rarity: 80, kb: 1, ignores: ['speed', 'dur'] }),
  // 0.5.0: 남길 확률 0.25 → 0.4 (경험치까지 지워 버리는 게 싫어서 거의 고르지 않았다. 0.4.0 통계로 고른 비율 14%)
  git_clean: W('git clean -fd', '🧹', '가끔 화면의 버그를 보스까지 통째로 지운다. 경험치는 가끔 같이 지워지지만 보물상자는 남는다.',
    { dmg: 0, cd: 90, amount: 1, area: 0, speed: 0, dur: 1.0, pierce: 0, chance: 0.4 },
    [{ cd: -10 }, { chance: 0.15 }, { cd: -10 }, { chance: 0.2 }, { cd: -5 }, { chance: 0.2 }, { cd: -5 }],
    { rarity: 60, kb: 0, ignores: ['might', 'amount', 'area', 'speed', 'dur'], labels: { chance: '아이템과 경험치를 남길 확률' } }),
  canary: W('카나리아', '🐤', '내 주위를 시계 방향으로 돌며 4초 동안 폭탄을 퍼붓는다. 배포 전에 먼저 날려 보낸다.', ...BIRD,
    { rarity: 50, kb: 2 }),
  night_owl: W('야근 부엉이', '🦉', '카나리아와 반대 방향으로 돌며 4초 동안 폭탄을 퍼붓는다. 야근이 체질이다.', ...BIRD,
    { rarity: 50, kb: 2 }),
  broadcast: W('브로드캐스트', '📡', '위아래 왼쪽 오른쪽 네 방향으로 패킷을 쏜다.', ...CAST,
    { rarity: 50, kb: 0.1, ignores: ['dur'] }),
  multicast: W('멀티캐스트', '📨', '대각선 네 방향으로 패킷을 쏜다.', ...CAST,
    { rarity: 50, kb: 0.1, ignores: ['dur'] }),
  keyboard_cat: W('키보드 고양이', '🐈', '고양이를 풀어 둔다. 제멋대로 돌아다니며 닿는 버그를 할퀸다.',
    { dmg: 15, cd: 5.0, amount: 1, area: 8, speed: 60, dur: 5.0, pierce: 999 },
    [{ speed: 0.2 / 0.4, dmg: 5 }, { dur: 1.5 }, { speed: 0.2 / 0.4, dmg: 5 }, { amount: 1 }, { dur: 1.5 }, { speed: 0.2 / 0.4, dmg: 10 }, { amount: 1 }],
    { rarity: 50, kb: 0.1, rehit: 1.0 }),
  infinite_scroll: W('무한 스크롤', '🖱️', '내 자리를 위아래로 길게 쓸어내린다. 단계가 오르면 더 오래 남는다.',
    { dmg: 10, cd: 2.0, amount: 1, area: 22, speed: 0, dur: 0.5, pierce: 0 },
    [{ area: 1.0 }, { dur: 0.5, cd: 0.75 }, { area: 0.25, dmg: 5 }, { dur: 0.5, cd: 0.75 }, { area: 0.25, dmg: 5 }, { dur: 0.5, cd: 0.75 }, { area: 0.25, dmg: 5 }],
    { rarity: 50, kb: 1, rehit: 0.5, ignores: ['amount', 'speed'] }),
  // 0.5.0: 피해 10 → 15, 발자국이 남는 시간 1.0 → 1.5, 같은 버그를 다시 다치게 하는 간격 2.0 → 1.0
  // (0.4.0 통계로 39번 나와 한 번도 고르지 않았다)
  commit_history: W('커밋 히스토리', '👣', '걸으면 발자국이 남고, 밟은 버그가 다친다. 멈추면 발자국을 앞으로 날린다.',
    { dmg: 15, cd: 6.0, amount: 1, area: 10, speed: 0, dur: 1.5, pierce: 0 },
    [{ amount: 1 }, { dmg: 5 }, { dur: 0.25 }, { dmg: 5 }, { dur: 0.25 }, { dmg: 5 }, { dur: 0.25 }],
    { rarity: 50, kb: 1, rehit: 1.0 }),
  code_freeze: W('코드 프리즈', '🧊', '시곗바늘처럼 돌아가며 광선을 쏜다. 맞은 버그는 잠깐 얼어붙고, 언 동안 다른 무기에 더 크게 다친다.',
    { dmg: 5, cd: 1.5, amount: 1, area: 110, speed: 0, dur: 2.0, pierce: 999 },
    [{ dur: 1 }, { cd: -0.5 }, { dur: 1 }, { dur: 1 }, { cd: -0.5 }, { dur: 1 }],
    { rarity: 70, kb: 0, ignores: ['amount', 'speed', 'area'], labels: { dur: '얼리는 시간' } }),
  two_factor: W('2단계 인증', '🔐', '방패가 대신 맞아 주고 둘레의 버그를 밀쳐 낸다. 다 쓰면 다시 찬다.',
    { dmg: 10, cd: 8, amount: 1, area: 48, speed: 0, dur: 0.24, pierce: 0 },
    [{ cd: -0.5, dur: 0.2 }, { cd: -0.5, dur: 0.2 }, { amount: 1 }, { cd: -0.5, dur: 0.2 }, { cd: -0.5, dur: 0.2 }, { amount: 1 }],
    { rarity: 60, kb: 2, ignores: ['amount', 'area', 'speed', 'dur'], labels: { dmg: '반격 피해', amount: '방패', dur: '무적' } }),
  sprint: W('스프린트', '🌪️', '양옆을 번갈아 여러 번 벤다. 쉬지 않고 걸을수록 세진다.',
    { dmg: 5, cd: 2.0, amount: 4, area: 56, speed: 0, dur: 0.4, pierce: 0 },
    [{ dmg: 2 }, { amount: 1, area: 0.2 / 1.4 }, { dmg: 2 }, { amount: 1, area: 0.2 / 1.4 }, { dmg: 2 }, { amount: 1, area: 0.2 / 1.4 }, { dmg: 2 }],
    { rarity: 50, kb: 0.1, crit: { chance: 0.05, mult: 2 }, ignores: ['dur'] }),
  // 0.5.0: 피해 10 → 15, 쿨다운 1.4 → 1.2 (0.4.0 통계로 고른 비율 5.5%. 사거리는 그대로)
  logic_bomb: W('멀티스레드', '🧵', '무작위 버그 하나에게 스레드 여러 개를 한꺼번에 보낸다.',
    { dmg: 15, cd: 1.2, amount: 3, area: 22, speed: 350, dur: 0.6, pierce: 0 },
    [{ dmg: 10 }, { pierce: 1 }, { amount: 1, area: 0.1 / 0.9 }, { pierce: 1 }, { dmg: 10 }],
    { rarity: 60, kb: 1 }),

  /* ── 진화한 무기 (EVOLUTIONS). 단계가 하나뿐이고 레벨업 선택지에는 나오지 않는다 (rarity 0).
   *    수치는 우리 게임의 것이다 (뱀서의 진화를 옮긴 것이 아니다). 재료 무기의 최대 단계보다 1.5~3배쯤 세다.
   *    합치기는 칸 하나가 비는 몫이 있어 1.5~2배쯤으로 잡았다 ── */
  debugger: W('디버거', '🐞', '로그 대신 중단점. 꿰뚫고 날아가, 맞은 버그를 잠깐 멈춰 세운다.',
    { dmg: 40, cd: 0.7, amount: 5, area: 5, speed: 260, dur: 1.0, pierce: 1 }, [],
    { rarity: 0, kb: 1, ignores: ['dur'] }),
  websocket: W('웹소켓', '🔌', '연결이 끊기지 않는다. 공이 쉬지 않고 튕기며 계속 맞힌다.',
    { dmg: 50, cd: 4.0, amount: 4, area: 8, speed: 260, dur: 4.0, pierce: 999 }, [],
    { rarity: 0, kb: 1, rehit: 0.5 }),
  friday_deploy: W('금요일 배포', '🌋', '내 발밑과 버그들 자리에 불이 붙는다. 오늘 퇴근은 없다.',
    { dmg: 40, cd: 3.5, amount: 5, area: 48, speed: 0, dur: 3.5, pierce: 0 }, [],
    { rarity: 0, kb: 0, rehit: 0.5, ignores: ['speed'] }),
  // 1.2.0: 쿨 45 → 32 (여느 진화보다 드물게 일해서 얻어도 달라진 것을 느끼기 어려웠다)
  rm_rf: W('rm -rf node_modules', '♻️', '화면을 지우고 새로 받는다. 경험치는 모두 남아 내 쪽으로 끌려온다.',
    { dmg: 0, cd: 32, amount: 1, area: 0, speed: 0, dur: 1.0, pierce: 0, chance: 1 }, [],
    { rarity: 0, kb: 0, ignores: ['might', 'amount', 'area', 'speed', 'dur'] }),
  // 24시간 모니터링 (0.4.0): 카나리아와 부엉이가 센 감시 새 한 마리가 됐다. 내 둘레(궤도 56)를 시계 방향으로 쉬지 않고 돌며
  // 쿨다운마다 자기 자리에 큰 폭탄 하나(반경 72)를 떨군다. 궤도가 폭발 반경보다 작아 몸에 붙은 버그도 늘 맞는다.
  // 개수(git fork)는 지나온 자리에 폭탄을 더 떨구고, 범위는 폭탄 크기, 속도(CDN)는 도는 빠르기다 (combat.ts 의 runMonitoring)
  monitoring: W('24시간 모니터링', '🕐', '아주 센 감시 새 한 마리가 쉬지 않고 돌며 큰 폭탄을 떨군다.',
    { dmg: 240, cd: 0.25, amount: 1, area: 72, speed: 2.0, dur: 0, pierce: 0 }, [],
    { rarity: 0, kb: 2, ignores: ['dur'] }),
  // 패킷 플러딩 (0.4.0): 쿨다운마다 내 자리에서 물결이 반경 speed × dur (234) 까지 퍼지며, 닿는 버그를 모두 한 번씩 맞히고 밀어낸다.
  // 반경은 CDN·keep-alive 로 늘지 않는다 (넓이가 제곱으로 커져 너무 세다). 개수(git fork)는 물결의 겹 수라 피해에 곱해지고
  // (판정은 하나로 합친다), 범위(듀얼 모니터)는 고리 두께(반쪽 6px)다 (combat.ts 의 sweepWave)
  flooding: W('패킷 플러딩', '🌊', '내 자리에서 패킷 물결이 퍼져, 닿는 버그를 모두 맞히고 밀어낸다.',
    { dmg: 10, cd: 1.2, amount: 3, area: 6, speed: 260, dur: 0.9, pierce: 999 }, [],
    { rarity: 0, kb: 1, ignores: ['dur', 'speed'] }),
  // 0.4.0 에 더한 진화 셋: 재료 무기의 동작 갈래와 그림을 그대로 쓴다 (새 투사체 종류도, 새 판정 규칙도 없다).
  // 짝은 무기를 세게 하지 않아 잘 고르지 않던 패시브다 (배포 기도·CDN·사이드 프로젝트에 고를 까닭을 준다)
  // git reset --hard (롤백 + 배포 기도): 롤백처럼 던지는 부메랑이 넷이고 더 크고 세다 (움직임은 롤백 갈래 그대로). 관통 제한이 없고,
  // 같은 적을 0.5초에 한 번 (롤백과 같다). 치명타 확률에는 운(배포 기도)이 곱해진다 (hit)
  git_reset: W('git reset --hard', '⏪', '전부 되돌린다. 롤백 여럿이 부채꼴로 날아가 다 꿰뚫고, 운이 좋으면 두 배로 벤다.',
    { dmg: 45, cd: 2.0, amount: 4, area: 14, speed: 450, dur: 1.8, pierce: 999 }, [],
    { rarity: 0, kb: 1, rehit: 0.5, crit: { chance: 0.25, mult: 2 }, ignores: ['dur'] }),
  // grep -r (정규표현식 + CDN): 정규표현식처럼 가장 가까운 버그 쪽으로(없으면 바라보는 쪽으로) 나란히 쏘되, 더 자주·더 많이·더 멀리.
  // 1.2.0: 피해 18 → 32, 줄 4 → 5, 크기 5 → 6, 관통 3 → 5 (진화 가운데 가장 약했다: 재료를 잃고 얻는 것이 거의 없었다)
  grep_r: W('grep -r', '🔎', '찾을 때까지 멈추지 않는다. 가장 가까운 버그 쪽으로 쉴 새 없이 쏟아낸다.',
    { dmg: 32, cd: 0.4, amount: 5, area: 6, speed: 380, dur: 0.65, pierce: 5 }, [],
    { rarity: 0, kb: 0.5, ignores: ['dur'] }),
  // AGI (AI 에이전트 + 사이드 프로젝트): AI 에이전트처럼 아무 버그 하나에게 부채꼴로 쏘되, 크고 느린 답이 여섯까지 더 꿰뚫는다.
  // 관통 무한은 너무 세서(22분에 금요일 배포 가까이) 수를 정해 둔다.
  // 1.2.0: 쿨 2.0 → 1.6, 수 3 → 4, 크기 8 → 10, 관통 4 → 6 (진화 가운데 약한 편이었다)
  // 재료가 한두 버그만 맞혀서 후반에는 재료보다 훨씬 세다 (22분 3배쯤. 그래도 디버거의 2배쯤으로 진화 무기 가운데 약한 편)
  agi: W('AGI', '🧠', '스스로 생각하기 시작했다. 크고 느린 답이 버그를 여럿 꿰뚫는다.',
    { dmg: 150, cd: 1.6, amount: 4, area: 10, speed: 160, dur: 2.0, pierce: 6 }, [],
    { rarity: 0, kb: 1, ignores: ['dur'] }),
  // 0.6.0 에 더한 진화 일곱: 진화가 없던 무기 가운데 동작이 단순한 것들. 0.4.0 처럼 재료 무기의 동작 갈래와 그림을 그대로 쓴다.
  // 짝은 아직 어느 진화에도 쓰이지 않던 패시브다 (스냅샷만 남는다). 세기는 재료 최대 단계의 2.5~3배쯤
  // (버그 100마리를 둘레에 세워 둔 30초 측정. 0.4.0 의 진화는 같은 측정으로 1.6~3.1배다). 절대 영도는 피해보다 얼리는 것이 몫이다
  // 복붙 코딩 (Ctrl+X + Stack Overflow): Ctrl+X 처럼 양옆을 자르되 네 줄로, 더 넓게, 더 자주
  copy_paste: W('복붙 코딩', '📑', '잘라 낸 것을 그대로 붙여 넣는다. 양옆을 여러 줄로 크게 벤다.',
    { dmg: 45, cd: 1.0, amount: 4, area: 96, speed: 0, dur: 0.15, pierce: 0 }, [],
    { rarity: 0, kb: 1, ignores: ['speed', 'dur'] }),
  // TAOCP (벽돌책 + 다크 모드): 벽돌책처럼 위로 던졌다 떨어지는 책이 네 권이고, 관통 제한이 없다
  taocp: W('TAOCP', '📕', '밤새 읽어도 끝나지 않는 전집. 네 권이 쏟아져 버그를 모두 짓누른다.',
    { dmg: 70, cd: 2.5, amount: 4, area: 10, speed: 280, dur: 3.0, pierce: 999 }, [],
    { rarity: 0, kb: 1, ignores: ['dur'] }),
  // HMR (핫 리로드 + 기계식 키보드): 핫 리로드처럼 주변 버그에게 내리치되, 더 많이·더 넓게·더 자주
  hmr: W('HMR', '🌩️', '저장할 때마다 번쩍. 더 많은 버그에게 더 넓게 내리친다.',
    { dmg: 70, cd: 3.0, amount: 8, area: 64, speed: 0, dur: 0.25, pierce: 0 }, [],
    { rarity: 0, kb: 1, ignores: ['speed', 'dur'] }),
  // 재택근무 (키보드 고양이 + 워라밸): 고양이가 넷이고, 더 오래 더 빨리 돌아다닌다
  wfh: W('재택근무', '🏡', '집에 사람이 있으니 고양이들이 신났다. 여럿이 오래 돌아다니며 할퀸다.',
    { dmg: 50, cd: 4.0, amount: 4, area: 10, speed: 160, dur: 10, pierce: 999 }, [],
    { rarity: 0, kb: 0.1, rehit: 1.0 }),
  // 둠스크롤링 (무한 스크롤 + 듀얼 모니터): 무한 스크롤의 띠가 더 길고(DOOMSCROLL_HEIGHT) 넓고 오래 남는다
  doomscroll: W('둠스크롤링', '📱', '멈출 수가 없다. 더 길고 넓은 띠가 쉬지 않고 쓸어내린다.',
    { dmg: 30, cd: 3.0, amount: 1, area: 66, speed: 0, dur: 2.5, pierce: 0 }, [],
    { rarity: 0, kb: 1, rehit: 0.5, ignores: ['amount', 'speed'] }),
  // 절대 영도 (코드 프리즈 + 아이스 아메리카노): 광선 셋이 120도씩 벌어져 함께 돈다. 더 멀리 닿는다.
  // 1.2.0: 피해 10 → 30, 길이 130 → 150, 얼리는 시간 6 → 3초, 언 버그가 다른 무기에 1.6배로 다친다 (combat.ts 의 SHATTER. 코드 프리즈는 1.3배).
  // 얼리기만 하고 잡지를 못해서, 둘레에 언 버그가 쌓이는데 경험치는 줄었다
  absolute_zero: W('절대 영도', '❄️', '아이스 아메리카노를 쏟았다. 광선 셋이 버그를 꽁꽁 얼리고, 언 버그는 다른 무기에 훨씬 크게 다친다.',
    { dmg: 30, cd: 0.5, amount: 1, area: 150, speed: 0, dur: 3, pierce: 999 }, [],
    { rarity: 0, kb: 0, ignores: ['amount', 'speed', 'area'], labels: { dur: '얼리는 시간' } }),
  // 포크 폭탄 (멀티스레드 + git fork): 스레드마다 무작위 버그를 따로 골라 쏜다 (멀티스레드는 한 버그에게 모두).
  // 1.2.0: 스레드가 버그를 잡으면 둘로 갈라진다 (두 세대까지. combat.ts 의 fork)
  fork_bomb: W('포크 폭탄', '💣', '여러 버그에게 한꺼번에 쏟아낸다. 버그를 잡은 스레드는 둘로 갈라진다.',
    { dmg: 45, cd: 1.0, amount: 6, area: 26, speed: 380, dur: 0.6, pierce: 3 }, [],
    { rarity: 0, kb: 1 }),
  // 1.1.0 에 더한 진화 다섯: 상태를 따로 들고 있어 미뤄 두었던 무기들. 이제 모든 무기에 진화나 합치기가 있다.
  // 재료 무기의 동작 갈래를 함께 쓰고, 재료가 들고 있던 상태(방패, 걸은 시간)를 이어받는다. 짝 패시브는 이미 다른 진화의 짝인 것을 함께 쓴다.
  // 세기는 위와 같은 측정(걸으면서 버그 100마리)으로 재료 최대 단계의 3~4배쯤이고, 해커톤만 6.8배다 (재료인 스프린트가 가장 약한 무기라서.
  // 초당 피해로는 HMR 과 비슷하다). 같은 씨앗의 봇으로 진화한 판과 그 진화만 없앤 판을 견주며 정했다
  // 코드 리뷰 (러버덕 + keep-alive): 러버덕은 셋 중 하나쯤은 쉬는데, 쉬지 않고 도는 것이 몫이다. 한 번의 피해는 조금만 올렸다 (30 → 35).
  // 오리는 7마리로 정해져 있다 (스냅샷이 3비트라 더 늘릴 수 없다: git fork 를 받지 않는다). 쿨다운은 오리 하나가 같은 버그를 다시 때리는 간격이다
  code_review: W('코드 리뷰', '🧐', '오리들이 쉬지 않고 둘레를 돌며 지적한다. 고칠 때까지 놓아 주지 않는다.',
    { dmg: 35, cd: 1.7, amount: 7, area: 56, speed: 4.4, dur: 0, pierce: 0 }, [],
    { rarity: 0, kb: 1, ignores: ['amount', 'dur'], labels: { amount: '오리', cd: '같은 버그를 다시' } }),
  // 방해 금지 모드 (방화벽 + 워라밸): 반경 60 → 92 (넓이 2.3배)와 태운 만큼의 회복(DND_HEAL_PER_BURN)이 몫이다. 방화벽이 이미 보스를 잘 밀치게
  // 만들어서, 넉백·빙결 저항을 깎는 양과 간격(1초)은 방화벽 8단계 그대로 둔다 (combat.ts 의 hit). 반경은 듀얼 모니터를 다 모은 방화벽(90)보다 넓어야
  // 화면이 동료의 것도 구분한다 (client 의 evolved-look.ts)
  do_not_disturb: W('방해 금지 모드', '🔕', '퇴근했으니 아무도 가까이 못 온다. 더 넓게 태우고, 태울 때마다 체력이 조금 찬다.',
    { dmg: 24, cd: 1.0, amount: 1, area: 92, speed: 0, dur: 0, pierce: 0 }, [],
    { rarity: 0, kb: 0, ignores: ['speed', 'amount', 'dur'] }),
  // 잔디 심기 (커밋 히스토리 + 사이드 프로젝트): 날리는 대신 심은 자리에서 자란다 (GRASS_GROWTH: 다 자라면 1.9배). 칸에 맞춰 세 줄로 심고 3.5초 남는다.
  // 쿨다운은 심는 간격이다 (발자국의 간격과 같은 0.3초). 한 사람의 칸 수는 combat.ts 의 GRASS_MAX 가 묶는다
  grass: W('잔디 심기', '🌱', '걸은 자리마다 잔디가 자라 버그를 다치게 한다. 오래 자랄수록 진하고 세다.',
    { dmg: 38, cd: 0.3, amount: 3, area: 14, speed: 0, dur: 3.5, pierce: 0 }, [],
    { rarity: 0, kb: 1, rehit: 1.0, ignores: ['speed'], labels: { cd: '심는 간격' } }),
  // 보안 키 (2단계 인증 + 기계식 키보드): 방패 3 → 5, 쿨다운 6 → 4초, 반격 반경 48 → 72. 방패 하나의 무적은 길게 하지 않는다 (1.04 → 1초):
  // 방패를 다 쓴 뒤의 쿨다운(가장 짧게 해도 2.2초: 기계식 키보드 5단계·스타트업)이 그보다 길어야 무적이 이어지지 않는다.
  // 버그에 계속 붙어 있을 때 받는 피해가 2단계 인증의 60% 쯤이다 (측정). 처음의 4.5초·0.9초·반격 45 로는 진화한 판이 뚜렷이 낫지 않았다
  security_key: W('보안 키', '🔑', '방패가 더 많이, 더 빨리 찬다. 막을 때마다 둘레의 버그를 멀리 쳐낸다.',
    { dmg: 70, cd: 4.0, amount: 5, area: 72, speed: 0, dur: 1.0, pierce: 0 }, [],
    { rarity: 0, kb: 3, ignores: ['amount', 'area', 'speed', 'dur'], labels: { dmg: '반격 피해', amount: '방패', dur: '무적' } }),
  // 해커톤 (스프린트 + 아이스 아메리카노): 쿨다운 2 → 1초, 길이 80 → 110, 걸어서 더해지는 피해의 상한 40 → 60 (두 배로 빨리 오른다: HACKATHON_BONUS_RATE)
  hackathon: W('해커톤', '🌃', '밤새 달리며 양옆을 크게, 자주 벤다. 쉬지 않고 걸을수록 더 세진다.',
    { dmg: 30, cd: 1.0, amount: 8, area: 110, speed: 0, dur: 0.3, pierce: 0 }, [],
    { rarity: 0, kb: 0.1, crit: { chance: 0.1, mult: 2 }, ignores: ['speed', 'dur'] }),

  /* ── 패시브 (뱀서의 Wings, Empty Tome, Spinach, Attractorb, Hollow Heart, Candelabrador, Armor, Pummarola, Bracer,
   *    Spellbinder, Duplicator, Clover, Crown, Skull O'Maniac, Tiragisu 순서) ── */
  coffee: P('아이스 아메리카노', '☕', '이동 속도가 빨라진다.', withMight('이동 속도 +10%'), 50),
  mech_keyboard: P('기계식 키보드', '⌨️', '모든 무기를 더 자주 쓴다.', '쿨다운 -8%', 50),
  stack_overflow: P('Stack Overflow', '📋', '복붙의 힘. 모든 공격이 세진다.', '피해량 +10%', 100),
  npm_install: P('npm install', '📦', '일단 다 끌어온다. 경험치와 아이템을 멀리서 끌어당긴다.', withMight(['끌어당기는 범위 +50%', '끌어당기는 범위 +33%', '끌어당기는 범위 +25%', '끌어당기는 범위 +20%', '끌어당기는 범위 +33%']), 100),
  dark_mode: P('다크 모드', '🌙', '최대 체력이 늘고, 늘어난 만큼 바로 찬다.', withMight('최대 체력 ×1.2'), 90),
  dual_monitor: P('듀얼 모니터', '🖥️', '화면이 넓어지니 공격이 더 커진다.', '공격 범위 +10%', 100),
  test_coverage: P('테스트 커버리지', '🧪', '버그에게 덜 아프게 맞는다.', withMight('한 대 맞을 때 피해 -1'), 100),
  work_life: P('워라밸', '🧘', '가만히 있어도 체력이 차고, 회복 아이템도 더 잘 듣는다.', withMight('1초에 체력 +0.5'), 90),
  cdn: P('CDN', '🚀', '날아가거나 도는 것이 빨라지고, 더 멀리서 겨눈다.', '속도 +10%', 100),
  keep_alive: P('keep-alive', '⏳', '남는 공격이 더 오래 남는다.', '지속 시간 +10%', 100),
  git_fork: P('git fork', '🍴', '쏘거나 던지거나 부르는 것이 하나씩 늘어난다.', '개수 +1', 50, 2),
  deploy_prayer: P('배포 기도', '🙏', '운이 좋아지고, 레벨업 새로고침이 늘어난다.', withMight('운 +15%, 새로고침 +1'), 100),
  side_project: P('사이드 프로젝트', '📚', '같은 일을 해도 더 많이 배운다.', withMight('얻는 경험치 +15%'), 70),
  prod_hotfix: P('운영 서버 직접 수정', '☠️', '버그가 더 많이, 더 세게, 더 빨리 몰려온다. 한 번만 고른다.', '버그 체력·속도·수·빈도 +10%', 40),
  snapshot: P('스냅샷', '📸', '쓰러져도 그 자리에서 되살아난다. 다 쓰면 칸이 비어 다시 얻을 수 있다.', '부활 +1', 40, 2),
};

/* ───────────── 진화 ─────────────
 * 최대 단계인 무기(합치기는 두 무기 모두)와 짝 패시브(단계는 상관없다)를 함께 가지고 있으면, 다음에 여는 보물상자에서 바뀐다.
 * 진화한 무기는 재료 무기의 칸을 쓰고(합치기는 칸 하나가 빈다) 더 오르지 않는다. 짝 패시브는 그대로 남는다.
 * 재료였던 무기는 그 판에서 다시 나오지 않는다. 판정은 서버의 시뮬레이션이 한다 (sim.ts openChest):
 * 클라이언트는 레벨업 선택지와 칸에 짝을 알려 주기만 한다.
 * 짝은 우리 게임의 농담으로 정했다 (핑퐁 + keep-alive = 웹소켓처럼 이름만 보고 짐작할 수 있게).
 */
export interface Evolution {
  /** 진화한 무기 */
  id: WeaponId;
  /** 최대 단계여야 하는 무기. 둘이면 합치기 */
  from: readonly WeaponId[];
  /** 함께 가지고 있어야 하는 패시브 (합치기는 없다) */
  with: PassiveId | null;
}

/** 진화 목록. 한 상자에서 여러 개가 가능하면 이 순서대로 바뀐다 */
export const EVOLUTIONS: readonly Evolution[] = [
  { id: 'debugger', from: ['console_log'], with: 'test_coverage' },
  { id: 'websocket', from: ['ping_pong'], with: 'keep_alive' },
  { id: 'friday_deploy', from: ['hotfix'], with: 'prod_hotfix' },
  { id: 'rm_rf', from: ['git_clean'], with: 'npm_install' },
  { id: 'monitoring', from: ['canary', 'night_owl'], with: null },
  { id: 'flooding', from: ['broadcast', 'multicast'], with: null },
  // 0.4.0
  { id: 'git_reset', from: ['rollback'], with: 'deploy_prayer' },
  { id: 'grep_r', from: ['regex'], with: 'cdn' },
  { id: 'agi', from: ['ai_agent'], with: 'side_project' },
  // 0.6.0
  { id: 'copy_paste', from: ['ctrl_x'], with: 'stack_overflow' },
  { id: 'taocp', from: ['brick_book'], with: 'dark_mode' },
  { id: 'hmr', from: ['hot_reload'], with: 'mech_keyboard' },
  { id: 'wfh', from: ['keyboard_cat'], with: 'work_life' },
  { id: 'doomscroll', from: ['infinite_scroll'], with: 'dual_monitor' },
  { id: 'absolute_zero', from: ['code_freeze'], with: 'coffee' },
  { id: 'fork_bomb', from: ['logic_bomb'], with: 'git_fork' },
  // 1.1.0: 짝으로 쓰지 않은 패시브가 스냅샷(다 쓰면 칸에서 빠진다)뿐이라, 이미 다른 진화의 짝인 패시브를 함께 쓴다
  { id: 'code_review', from: ['rubber_duck'], with: 'keep_alive' },
  { id: 'do_not_disturb', from: ['firewall'], with: 'work_life' },
  { id: 'grass', from: ['commit_history'], with: 'side_project' },
  { id: 'security_key', from: ['two_factor'], with: 'mech_keyboard' },
  { id: 'hackathon', from: ['sprint'], with: 'coffee' },
];

const EVOLVED = new Map<UpgradeId, Evolution>(EVOLUTIONS.map((e) => [e.id, e]));

/** 진화한 무기라면 그 진화 (아니면 undefined) */
export const evolutionOf = (id: UpgradeId): Evolution | undefined => EVOLVED.get(id);

/** 이 무기·패시브를 재료로 쓰는 진화들 (선택지와 칸에 짝을 알려 줄 때) */
export const evolutionsUsing = (id: UpgradeId): Evolution[] => EVOLUTIONS.filter((e) => e.with === id || (e.from as readonly UpgradeId[]).includes(id));

type Levels = Partial<Record<UpgradeId, number>>;
const has = (up: Levels, id: UpgradeId): boolean => (up[id] ?? 0) > 0;
const maxed = (up: Levels, id: UpgradeId): boolean => (up[id] ?? 0) >= UPGRADES[id].max;

/** 지금 진화할 수 있는 것들 (EVOLUTIONS 순서): 재료 무기가 모두 최대 단계이고, 짝 패시브가 있고, 아직 진화하지 않았다 */
export function readyEvolutions(up: Levels): Evolution[] {
  return EVOLUTIONS.filter((e) => !has(up, e.id) && e.from.every((f) => maxed(up, f)) && (e.with === null || has(up, e.with)));
}

/** 진화해서 없어진 재료 무기인지 (그 판에서 다시 선택지에 나오지 않는다) */
export const evolvedAway = (up: Levels, id: UpgradeId): boolean =>
  EVOLUTIONS.some((e) => has(up, e.id) && (e.from as readonly UpgradeId[]).includes(id));

export function isWeapon(id: UpgradeId): id is WeaponId {
  return UPGRADES[id].kind === 'weapon';
}

export function isUpgradeId(v: unknown): v is UpgradeId {
  return typeof v === 'string' && (UPGRADE_IDS as readonly string[]).includes(v);
}

/** 이 단계(2 이상)에 오를 때 더해지는 능력치 */
export function weaponLevelBonus(id: WeaponId, level: number): Partial<WeaponStats> {
  const def = UPGRADES[id] as WeaponDef;
  return def.levels[level - 2] ?? {};
}

/** 무기의 능력치 (패시브를 적용하기 전) */
export function weaponStats(id: WeaponId, level: number): WeaponStats {
  const def = UPGRADES[id] as WeaponDef;
  const s = { ...def.base };
  let area = 0;
  let speed = 0;
  for (let i = 0; i < Math.min(level, def.max) - 1; i++) {
    const d = def.levels[i]!;
    s.dmg += d.dmg ?? 0;
    s.cd += d.cd ?? 0;
    s.amount += d.amount ?? 0;
    s.dur += d.dur ?? 0;
    s.pierce += d.pierce ?? 0;
    s.chance += d.chance ?? 0;
    area += d.area ?? 0;
    speed += d.speed ?? 0;
  }
  s.area *= 1 + area;
  s.speed *= 1 + speed;
  return s;
}

const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * 레벨업 선택지에 보여줄 한 줄. 새로 얻는 것이면 설명, 이미 가진 것이면 이번 단계에서 무엇이 좋아지는지.
 */
export function upgradeText(id: UpgradeId, level: number): string {
  const def = UPGRADES[id];
  if (def.kind === 'passive') {
    const per = Array.isArray(def.per) ? (def.per[Math.max(0, Math.min(def.per.length, level) - 1)] ?? '') : def.per;
    // 처음 얻을 때는 무엇인지와 이번 단계의 효과를 함께
    return level <= 1 ? `${def.desc} (${per})` : per;
  }
  if (level <= 1) return def.desc;
  const d = weaponLevelBonus(id as WeaponId, level);
  const name = (k: keyof WeaponStats, fallback: string): string => def.labels?.[k] ?? fallback;
  const signed = (n: number): string => (n > 0 ? `+${fmt(n)}` : fmt(n));
  const parts: string[] = [];
  if (d.dmg) parts.push(`${name('dmg', '피해')} ${signed(d.dmg)}`);
  if (d.amount) parts.push(`${name('amount', '개수')} ${signed(d.amount)}`);
  if (d.cd) parts.push(`${name('cd', '쿨다운')} ${signed(d.cd)}초`);
  if (d.area) parts.push(`${name('area', '범위')} +${Math.round(d.area * 100)}%`);
  if (d.speed) parts.push(`${name('speed', '속도')} +${Math.round(d.speed * 100)}%`);
  if (d.dur) parts.push(`${name('dur', '지속')} ${signed(d.dur)}초`);
  if (d.pierce) parts.push(`${name('pierce', '관통')} ${signed(d.pierce)}`);
  if (d.chance) parts.push(`${name('chance', '확률')} +${Math.round(d.chance * 100)}%`);
  return parts.join(', ');
}

/* ───────────── 가진 것 (순위표에 남기는 모양) ───────────── */

/** 순위표에 남기는 아이템 하나 (protocol.ts 의 LeaderboardItem 과 같은 모양) */
export interface OwnedUpgrade {
  id: UpgradeId;
  level: number;
}

/**
 * 가진 무기·패시브 목록을 정리한다. 게임 화면의 칸과 같은 순서(UPGRADE_IDS 순: 무기 먼저, 그다음 패시브)로 둔다.
 * 모르는 id, 범위 밖 단계, 중복, 칸 수를 넘는 것은 버린다. 배열이 아니면 null.
 * 서버가 기록할 때, DB 에서 읽을 때, 클라이언트가 응답을 받을 때 같은 규칙으로 걸러 낸다.
 */
export function ownedUpgrades(raw: unknown): OwnedUpgrade[] | null {
  if (!Array.isArray(raw)) return null;
  const weapons: OwnedUpgrade[] = [];
  const passives: OwnedUpgrade[] = [];
  const seen = new Set<string>();
  for (const it of raw.slice(0, 64)) {
    if (typeof it !== 'object' || it === null) continue;
    const { id, level } = it as { id?: unknown; level?: unknown };
    if (!isUpgradeId(id) || seen.has(id)) continue;
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > UPGRADES[id].max) continue;
    const list = isWeapon(id) ? weapons : passives;
    if (list.length >= (isWeapon(id) ? WEAPON_SLOTS : PASSIVE_SLOTS)) continue;
    seen.add(id);
    list.push({ id, level });
  }
  const order = (u: OwnedUpgrade): number => (UPGRADE_IDS as readonly string[]).indexOf(u.id);
  return [...weapons, ...passives].sort((a, b) => order(a) - order(b));
}

/** 플레이어가 지금 가진 무기·패시브 (단계 1 이상) */
export function upgradesOf(up: Partial<Record<UpgradeId, number>>): OwnedUpgrade[] {
  return ownedUpgrades(Object.entries(up).map(([id, level]) => ({ id, level })))!;
}

/* ───────────── 필드 아이템 ───────────── */

/** 순서가 곧 통신에서 쓰는 번호다. 중간에 끼워 넣지 말고 뒤에 추가할 것 */
export const FIELD_ITEM_KINDS = ['heal', 'levelup', 'revive', 'chest', 'magnet', 'cause'] as const;
export type FieldItemKind = (typeof FIELD_ITEM_KINDS)[number];

export interface FieldItemDef {
  name: string;
  icon: string;
  desc: string;
  /** 놓일 때 이 종류가 뽑힐 비중 (0 이면 이 굴림으로는 나오지 않는다: 보물상자는 보스가, 자석은 따로 센 시간이, 원인은 결전이 놓는다) */
  weight: number;
}

export const FIELD_ITEMS: Record<FieldItemKind, FieldItemDef> = {
  heal: { name: '야근 피자', icon: '🍕', desc: '체력 30 회복', weight: 65 },
  levelup: { name: 'LGTM', icon: '✅', desc: '즉시 1레벨 업', weight: 34 },
  revive: { name: '백업', icon: '💾', desc: '쓰러져도 한 번 되살아난다', weight: 1 },
  // 보스가 떨어뜨린다 (저절로 놓이지 않는다). 열면 가진 무기·패시브가 1, 3 또는 5번 오른다
  chest: { name: '보물상자', icon: '🎁', desc: '가진 것이 1~5번 강화된다', weight: 0 },
  // 다른 필드 아이템과 따로, 평균 MAGNET_INTERVAL 초에 하나 놓인다 (sim.ts). 주우면 맵의 경험치가 모두 끌려온다
  magnet: { name: '자석', icon: '🧲', desc: '맵의 경험치를 모두 끌어당긴다', weight: 0 },
  // 1.2.0. 전면 장애와 싸우는 동안에만 하나씩 놓인다 (finale.ts). 보물상자처럼 직접 닿아야 줍는다
  cause: { name: '원인', icon: '🔍', desc: '전면 장애의 체력을 크게 깎고 잠깐 멈춘다', weight: 0 },
};

/* ───────────── 시작 무기 ─────────────
 * 판을 시작할 때 고르는 무기 (1단계로 시작한다). 순서가 곧 통신 번호다 (hello.starter, 대기실의 starter 메시지):
 * 중간에 끼워 넣거나 순서를 바꾸지 말고 뒤에 추가할 것. 0번이 기본값이다 (고르지 않았을 때).
 * 진화한 무기와 패시브는 넣지 않는다. 서버는 이 목록의 번호만 받고(밖이면 위반), 단계는 늘 1이다.
 * 고른 무기는 무기 칸 하나를 쓴다 (WEAPON_SLOTS 에 들어간다). 선택지에서 고른 것으로 세지 않는다 (통계는 따로 started).
 */
export const STARTER_WEAPONS = ['console_log', 'rollback', 'ai_agent', 'firewall'] as const satisfies readonly WeaponId[];
export type StarterId = (typeof STARTER_WEAPONS)[number];
export const DEFAULT_STARTER: StarterId = STARTER_WEAPONS[0];

/** 지금 고를 수 있는 시작 무기인지 */
export const isStarter = (v: unknown): v is StarterId => typeof v === 'string' && (STARTER_WEAPONS as readonly string[]).includes(v);

/** 통신 번호 → 시작 무기. 정수가 아니거나 범위 밖이면 undefined */
export const starterAt = (i: unknown): StarterId | undefined =>
  typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < STARTER_WEAPONS.length ? STARTER_WEAPONS[i] : undefined;

/** 시작 무기 → 통신 번호 */
export const starterIndex = (id: StarterId): number => STARTER_WEAPONS.indexOf(id);

/**
 * 진화하지 않은 무기 id 인지. 저장된 기록의 시작 무기를 읽을 때 쓴다: 지금 후보(STARTER_WEAPONS)로 거르지 않는다.
 * 나중에 후보에서 빠진 무기로 세운 기록도 그대로 보이게 (리더보드 기록은 지우지 않는다)
 */
export const isBaseWeapon = (v: unknown): v is WeaponId => isUpgradeId(v) && isWeapon(v) && evolutionOf(v) === undefined;
