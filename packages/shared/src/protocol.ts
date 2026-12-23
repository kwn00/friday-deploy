import { NAME_MAX_LEN, ROOM_CODE_ALPHABET, ROOM_CODE_LEN } from './constants';
import type { AdrId } from './adr';
import { CHARACTER_IDS, type CharacterId } from './characters';
import { DEFAULT_STAGE, STAGE_IDS, STARTER_WEAPONS, isStageId, type OwnedUpgrade, type StageId, type UpgradeId, type WeaponId } from './content';
import type { TicketKind } from './ticket';

/* ───────────── Client → Server ─────────────
 * 클라이언트는 "의도(intent)"만 보낸다. 좌표·체력·경험치·점수 같은 상태는 절대 받지 않는다. */

export type GameMode = 'solo' | 'coop';

export type ClientMsg =
  /**
   * mode 가 coop 일 때: room 이 없으면 새 방을 만들고, 있으면 그 코드의 방에 참가한다.
   * starter: 시작 무기의 번호 (STARTER_WEAPONS 의 순서). 없으면 0번(기본 무기). 무기 이름이나 단계를 보내는 것이 아니다:
   * 서버가 허용 목록에서 번호로 찾고, 단계는 늘 1이다.
   * stage: 스테이지의 번호 (STAGE_IDS 의 순서). 없으면 0번(첫 스테이지). 새 방을 만들 때만 쓴다:
   * 있는 방에 들어갈 때는 그 방의 스테이지를 따른다.
   * char: 캐릭터의 번호 (CHARACTER_IDS 의 순서, 0.9.0). 없으면 0번(신입 개발자). 능력치를 보내는 것이 아니다: 서버가 목록에서 번호로 찾는다
   */
  | { t: 'hello'; v: number; token: string; name: string; mode: GameMode; room?: string; starter?: number; stage?: number; char?: number }
  /**
   * 끊긴 연결을 이어받는다 (hello 대신 보내는 첫 메시지). key 는 서버가 welcome 에 실어 준 값 그대로다.
   * 서버가 그 자리를 아직 지키고 있으면 같은 캐릭터로 돌아간다. 상태를 실어 보내는 것이 아니다: 자리를 가리킬 뿐이다.
   */
  | { t: 'resume'; v: number; token: string; key: string }
  | { t: 'input'; seq: number; dx: number; dy: number }
  /** 지금 떠 있는 창(레벨업이나 결정)의 카드 하나를 고른다 (0 부터) */
  | { t: 'pick'; choice: number }
  /**
   * 지금 떠 있는 선택지를 새로 뽑아 달라는 요청. 남은 횟수와 새 선택지는 서버가 정한다.
   * level: 새로고침하려는 창의 열쇠 (서버가 levelup 의 level, adr 의 key 에 실어 준 값 그대로). 시간이 다 되어 서버가 대신 고르고 다음 레벨업으로
   * 넘어간 뒤에 늦게 도착한 새로고침이, 아직 보지도 못한 다음 선택지에 쓰이지 않게 한다 (서버는 자기 값과 같을 때만 받는다)
   */
  | { t: 'reroll'; level: number }
  /**
   * 보물상자 창을 다 봤다 (1.2.0, 혼자 하는 판): 멈춰 둔 월드를 바로 이어 달라는 뜻이다.
   * no: 그 상자의 번호 (서버가 chest 의 no 에 실어 준 값 그대로). 늦게 도착한 것이 그사이 열린 다음 상자의 창을 닫지 않게 한다 (서버는 자기 값과 같을 때만 받는다).
   * 보내지 않아도 CHEST_OPENING_SECONDS 뒤에 저절로 이어진다. 열린 상자가 없을 때 온 것은 서버가 조용히 무시한다 (늦게 왔거나 두 번 누른 것)
   */
  | { t: 'opened'; no: number }
  /** 페어 방의 호스트가 대기실에서 게임을 시작한다. */
  | { t: 'start' }
  /**
   * 대기실에서 내 시작 무기를 바꾼다 (choice: STARTER_WEAPONS 의 번호). 판이 시작된 뒤에는 서버가 무시한다.
   * 게임 시작 메시지(start)와 다른 것이다
   */
  | { t: 'starter'; choice: number }
  /** 대기실에서 내 캐릭터를 바꾼다 (choice: CHARACTER_IDS 의 번호). 판이 시작된 뒤에는 서버가 무시한다 */
  | { t: 'char'; choice: number }
  /**
   * 페어 방의 방장이 대기실에서 스테이지를 바꾼다 (choice: STAGE_IDS 의 번호). 방장이 아니거나 판이 시작된 뒤에는 서버가 무시한다
   */
  | { t: 'stage'; choice: number }
  /** 일시정지 요청. 서버는 솔로 방에서만 받아들인다 (페어에서는 다른 사람의 게임을 멈출 수 없다). */
  | { t: 'pause'; on: boolean }
  /** 방을 나간다: 자리를 바로 비운다. 이 메시지 없이 연결만 끊기면 서버는 자리를 잠시 지켜 둔다. */
  | { t: 'leave' }
  | { t: 'ping'; ts: number };

/* ───────────── Server → Client ───────────── */

export interface Offer {
  id: UpgradeId;
  /** 선택 시 도달하는 레벨 */
  level: number;
}

export interface RunResult {
  sid: string;
  /** 같은 연결에서 몇 번째 판인지 (페어 방은 방을 유지한 채 여러 판을 한다). (sid, run) 이 결과 하나를 가리킨다. */
  run: number;
  name: string;
  time: number;
  kills: number;
  level: number;
  endedAt: number;
}

/** 순위표 갈래: 혼자 한 판 / 둘 이상이 함께 한 판 */
export type BoardKind = 'solo' | 'coop';

/**
 * 순위표 종류: 스테이지마다 혼자·함께가 따로 있다.
 * 첫 스테이지(office)는 예전 이름('solo', 'coop')을 그대로 쓴다: 0.8.0 전 기록이 그대로 첫 스테이지의 기록으로 남는다
 * (저장 형식·DB 는 바뀌지 않는다). 다른 스테이지는 '갈래-스테이지' ('solo-basement').
 */
export type BoardId = BoardKind | `${BoardKind}-${Exclude<StageId, 'office'>}`;

/** 스테이지와 갈래 → 순위표 */
export function boardFor(kind: BoardKind, stage: StageId): BoardId {
  return stage === DEFAULT_STAGE ? kind : (`${kind}-${stage}` as BoardId);
}

/** 모든 순위표 (스테이지 순서, 스테이지마다 혼자 → 함께) */
export const BOARD_IDS: readonly BoardId[] = STAGE_IDS.flatMap((s) => [boardFor('solo', s), boardFor('coop', s)]);

export const isBoardId = (v: unknown): v is BoardId => typeof v === 'string' && (BOARD_IDS as readonly string[]).includes(v);

/** 순위표의 갈래 (혼자 / 함께) */
export const boardKind = (board: BoardId): BoardKind => (board.startsWith('coop') ? 'coop' : 'solo');

/** 순위표의 스테이지 */
export function boardStage(board: BoardId): StageId {
  const at = board.indexOf('-');
  const stage = at < 0 ? DEFAULT_STAGE : board.slice(at + 1);
  return isStageId(stage) ? stage : DEFAULT_STAGE;
}

/** 순위표에 남는 아이템 하나: 무기나 패시브와 그 단계 (1 부터) */
export type LeaderboardItem = OwnedUpgrade;

/** 순위표의 한 줄. 서버가 판이 끝날 때 직접 기록한 것만 있다 (클라이언트가 점수를 올리는 통로는 없다). */
export interface LeaderboardEntry {
  rank: number;
  /** 함께 한 사람들의 닉네임 (솔로는 1명). 기여도(개인 처치 수)가 큰 사람부터 */
  names: string[];
  /** names 와 같은 순서의 개인별 처치 수 (기여도). 이 값을 남기기 전의 기록에는 없다 */
  killsBy?: number[];
  /** names 와 같은 순서의 개인별 아이템(무기·패시브와 그 단계). 판이 끝났을 때(쓰러졌으면 쓰러질 때) 가지고 있던 것. 이 값을 남기기 전의 기록에는 없다 */
  itemsBy?: LeaderboardItem[][];
  /** names 와 같은 순서의 개인별 시작 무기 (진화하지 않은 무기). 이 값을 남기기 전(0.4.0 전)의 기록에는 없다 */
  startsBy?: WeaponId[];
  /** names 와 같은 순서의 개인별 캐릭터. 이 값을 남기기 전(0.9.0 전)의 기록에는 없다 (그때는 모두 신입) */
  charsBy?: CharacterId[];
  /** 생존 시간(초) */
  time: number;
  kills: number;
  level: number;
  /** 판이 끝난 시각 (epoch ms) */
  at: number;
  /** 기록을 세운 게임 버전 (x.y.z). 이 값을 남기기 전의 기록에는 없다 */
  version?: string;
  /** names 와 같은 순서의 개인별 결정(ADR). 이 값을 남기기 전(1.2.0 전)의 기록에는 없다 */
  adrsBy?: AdrId[][];
  /** 전면 장애를 쓰러뜨리고 30분을 채운 판. 아니거나 1.2.0 전의 기록이면 없다 */
  sev1?: true;
}

/** GET /api/leaderboard?board=<BoardId>&season=N 의 응답 (season 을 빼면 지금 시즌) */
export interface LeaderboardResponse {
  board: BoardId;
  /** 보고 있는 시즌 */
  season: number;
  /** 지금 시즌 (새 기록이 쌓이는 곳). 지난 시즌은 읽기만 한다 */
  current: number;
  /** 기록이나 통계가 있는 시즌들 (오름차순, 지금 시즌은 늘 들어 있다) */
  seasons: number[];
  /** false 면 기록이 서버 메모리에만 있어서 서버가 다시 시작되면 사라진다 */
  persistent: boolean;
  /** true 면 저장된 기록을 아직 불러오지 못했다 (DB 가 깨어나는 중이거나 잠깐 안 됨). 지금 목록은 일부일 수 있다 */
  loading: boolean;
  entries: LeaderboardEntry[];
}

/** 아이템 통계의 아이템 하나 (GET /api/stats/upgrades) */
export interface UpgradeStat {
  id: UpgradeId;
  name: string;
  icon: string;
  kind: 'weapon' | 'passive';
  /** 레벨업 선택지에 나온 횟수 */
  offered: number;
  /** 직접 고른 횟수 */
  picked: number;
  /** 시간이 지나 자동으로 골라진 횟수 */
  autoPicked: number;
  /** (picked + autoPicked) / offered. 나온 적이 없으면 0 (0~1, 소수 셋째 자리) */
  pickRate: number;
  /** 보물상자로 오른 횟수 (진화한 무기는 진화한 횟수: 보물상자로만 얻는다) */
  chest: number;
  /**
   * 시작 무기로 고른 판 수 (offered·picked 에는 들어가지 않는다). 시작 무기를 고르기 전(0.4.0 전)의 판은 모두 console.log() 로
   * 시작했지만 여기에는 세지 않았다 (0)
   */
  started: number;
  /** 판이 끝날 때 가지고 있던 판의 비율 (0~1) */
  finalOwnedRate: number;
  /** 가지고 있던 판에서의 평균 단계 (없으면 0) */
  avgFinalLevel: number;
  /** 진화한 무기만: 최대 단계여야 하는 재료 무기(둘이면 합치기)와 함께 가져야 하는 패시브 (합치기는 null) */
  evolve?: { from: UpgradeId[]; with: UpgradeId | null };
}

/** 순위 기록(끝날 때 가진 아이템)에서 계산한 아이템 하나 */
export interface TopRunUpgrade {
  id: UpgradeId;
  /** 그 아이템을 가진 사람의 비율 (0~1) */
  rate: number;
  /** 가진 사람의 평균 단계 */
  avgLevel: number;
}

/** GET /api/stats/upgrades?season=N&version=x.y.z&kind=weapon|passive 의 응답 (누구나 볼 수 있다. 이름·IP 같은 개인 정보는 없다) */
export interface UpgradeStatsResponse {
  season: number;
  current: number;
  seasons: number[];
  /** 보고 있는 게임 버전 (x.y.z). null 이면 시즌 전체 (모든 버전의 합) */
  version: string | null;
  /** 지금 서버의 게임 버전 (새로 세는 판이 붙는 버전) */
  currentVersion: string;
  /** 이 시즌에 통계가 있는 버전들 (최신 버전부터). 지금 시즌에는 지금 버전이 판이 없어도 들어 있다 */
  versions: { version: string; runs: number; since: string | null }[];
  /** 이 시즌에 세기 시작한 날 (YYYY-MM-DD, UTC). 아직 센 판이 없으면 null */
  since: string | null;
  /** 센 판 수: 30초 이상 버틴 판에서 처음부터 함께 한 사람마다 하나 */
  runs: number;
  /** false 면 통계가 서버 메모리에만 있어서 서버가 다시 시작되면 사라진다 */
  persistent: boolean;
  /**
   * true 면 지금 시즌의 저장된 통계 합계나 순위 기록(topRuns 의 바탕)을 아직 다 불러오지 못했다 (DB 가 깨어나는 중 등).
   * runs·upgrades 나 topRuns 가 일부일 수 있다. 서버는 이 응답을 캐시하지 말라고 보낸다
   */
  loading: boolean;
  /** 선택률 높은 순 (같으면 많이 나온 순) */
  upgrades: UpgradeStat[];
  /** 그 시즌의 순위표 기록(혼자·함께)에서 계산: 끝날 때 가진 아이템. 아이템을 남기기 전의 기록은 빠지고, 버전을 고르면 그 버전의 기록만 */
  topRuns: { runs: number; owned: TopRunUpgrade[] };
}

/**
 * 끝난 판에 순위가 없는 이유.
 * watched: 캐릭터 없이 관전만 한 사람 / short: 너무 짧은 판 / late: 도중에 합류한 사람 / outside: 순위표 밖 /
 * pending: 저장된 기록을 아직 불러오지 못해 순위를 말할 수 없다 (기록 자체는 남는다) /
 * notBest: 같은 이름(함께 한 판은 같은 사람들)의 더 좋은 기록이 이미 순위표에 있다 (이번 기록도 남는다. 0.5.0 부터)
 */
export type UnrankedReason = 'watched' | 'short' | 'late' | 'outside' | 'pending' | 'notBest';

export interface Snapshot {
  t: 'snap';
  /** 시뮬레이션 틱. 월드가 멈춰 있는 동안에는 증가하지 않는다 (클라이언트 보간의 시간축). */
  tick: number;
  time: number;
  /** 월드 정지 여부 (레벨업 선택 대기 또는 솔로 일시정지) */
  paused: boolean;
  /**
   * 이 스냅샷이 보여주는 영역의 중심 [x, y]: 살아 있으면 내 캐릭터 위치, 관전 중이면 서버가 계산한 관전 시점.
   * 화면(카메라)과 미니맵은 이 값을 중심으로 그린다.
   */
  view: [number, number];
  /**
   * ack: 서버가 마지막으로 받아들인 내 입력의 번호 (아직 없으면 0).
   * ackTicks: 그 입력으로 내 캐릭터를 움직인 틱 수 (0~255).
   * ackPhase: 그 입력이 틱과 틱 사이의 어디쯤에서 도착했는지 (0~255, 256 이 한 틱).
   * 클라이언트는 이 값으로 "서버가 내 입력을 어디까지 반영했는지"를 알고, 아직 반영되지 않은 만큼만 내 캐릭터를 앞서 그린다.
   * 화면을 위한 값이다: 위치는 여전히 서버만 계산하고, 클라이언트가 그린 위치는 서버로 보내지 않는다.
   */
  ack: number;
  ackTicks: number;
  ackPhase: number;
  me: {
    id: number;
    hp: number;
    maxHp: number;
    xp: number;
    xpNext: number;
    level: number;
    kills: number;
    alive: boolean;
    /** 가지고 있는 부활(백업) 수 */
    revives: number;
    /** 야근 수당을 받은 횟수 (강화를 모두 마친 뒤의 레벨업. 모든 무기의 피해량이 오른다) */
    overtimePay: number;
    up: Partial<Record<UpgradeId, number>>;
    /** 이번 판에 고른 결정 (고른 순서. 1.2.0) */
    adr: readonly AdrId[];
  };
  /**
   * 같은 방의 플레이어. 거리와 상관없이 전부 포함 (아군 위치는 비밀이 아니다).
   * [id, x, y, face, alive(0|1), hp 비율(0..100), 돌고 있는 러버덕 수, 되살아난 직후 무적(0|1),
   *  러버덕(코드 리뷰) 반경(px), 각속도(×10 rad/s), 방화벽(방해 금지 모드) 반경(px, 없으면 0), 2단계 인증 방패 수(0~3, 보안 키는 0~5),
   *  맞은 직후 무적(0|1: 깜빡여 그린다), 쓰러진 동료를 살리는 게이지(0~7. raise.ts)].
   * alive 가 0 이면 그 자리에 묘비가 있다. 관전으로 합류해 몸이 없는 사람은 들어 있지 않다 (나 자신이라도).
   * 러버덕은 서버가 위치를 보내지 않는다: 클라이언트가 같은 반경·각속도·시간으로 같은 자리를 계산해 매끄럽게 그린다.
   */
  p: [number, number, number, number, number, number, number, number, number, number, number, number, number, number][];
  /**
   * [id, enemyTypeIndex, x, y, 이번 틱에 맞았는지(0|1), 얼어 있는지(0|1), 이번 틱에 입은 피해(정수, 맞지 않았으면 0), 치명타가 있었는지(0|1)].
   * 피해는 화면의 피해 숫자에만 쓴다 (체력은 보내지 않는다)
   */
  e: [number, number, number, number, number, number, number, number][];
  /** 방금 쓰러진 적 [적 id, 마지막 틱에 입은 피해(정수), 치명타(0|1)]. 한 번씩만 보낸다. 자리는 앞 스냅샷의 e 에서 찾는다 (화면의 피해 숫자용) */
  k: [number, number, number][];
  /** 보스의 남은 체력 [적 id, 남은 비율(1~100, 올림)]. e 에 있는 보스만 (월요일 아침처럼 쓰러뜨릴 수 없는 것은 빠진다). 화면의 체력바용 */
  b: [number, number][];
  /** 투사체·소환물 [id, 종류 번호(SHOT_KINDS 의 순서), x, y, 진화한 무기의 것인지(0|1: 화면에서 다르게 그린다)] */
  s: [number, number, number, number, number][];
  /**
   * 이번 틱에 새로 생긴 공격 영역 [id, 종류 번호(ZONE_KINDS 의 순서), x, y, 크기(px), 추가 값(0~255), 남는 틱 수, 진화한 무기의 것인지(0|1)].
   * 추가 값: 베기·광선은 방향(256 = 한 바퀴. 베기의 맨 아래 비트가 1 이면 해커톤), 세로 띠는 높이/4. 나머지는 0.
   * 영역은 생길 때 한 번만 보낸다 (전송량을 아끼려고). 클라이언트가 남는 틱 수만큼 그린다.
   */
  z: [number, number, number, number, number, number, number, number][];
  /** 수명보다 일찍 없어진 영역의 id (멈췄을 때 날아간 커밋 히스토리). 클라이언트는 그리던 것을 지운다 */
  zr: number[];
  /**
   * 적의 예고 공격 [id, 종류 번호(HAZARD_KINDS 의 순서), x, y, r, 방향 a(0~255), 길이 len, 추가 값 ex(-128~127), 예고 틱 수, 때리는 틱 수,
   * 시전한 적의 id (없으면 -1), 나이(틱: 이 스냅샷의 틱 - 생긴 틱)] (1.2.0). 뜻은 hazards.ts 의 HazardShape, 푸는 것은 hazardOf.
   * 구역은 생긴 뒤 바뀌지 않으므로 한 사람에게 한 번만 보낸다: 새로 생겼거나, 걸어 들어와 가까워졌거나, 다시 붙은 연결이면.
   * 일찍 없어지면(시전자가 쓰러졌다) zr 에 id 가 온다
   */
  d: [number, number, number, number, number, number, number, number, number, number, number, number][];
  /** 경험치 [id, x, y, 색 단계(0 파랑: 2 이하, 1 초록: 9 이하, 2 금빛)] */
  g: [number, number, number, number][];
  /** 회복 아이템 [id, x, y] */
  h: [number, number, number][];
  /**
   * 필드 아이템 [id, 종류 번호(FIELD_ITEM_KINDS 의 순서), x, y, 곧 사라지는지(0|1)].
   * 다른 것들과 달리 거리와 상관없이 전부 들어 있다 (미니맵에서 찾아가라고 알려주는 정보다).
   */
  i: [number, number, number, number, number][];
}

export interface RosterPlayer {
  id: number;
  name: string;
  /** 연결이 끊겨 자리만 지키고 있다 (캐릭터는 그 자리에 서 있다). 돌아오면 이어서 한다 */
  away?: boolean;
  /** 연결은 있지만 한동안 입력이 없다 (화면을 떠났거나 통신이 막혔다) */
  idle?: boolean;
  /** 이 사람의 시작 무기 (대기실에서 각자 고른다) */
  start?: WeaponId;
  /** 이 사람의 캐릭터 (대기실에서 각자 고른다. 0.9.0) */
  char?: CharacterId;
}

/** 결정(ADR) 창 (1.2.0). 새로고침한 뒤에도 같은 메시지로 새 카드를 보낸다 */
export interface AdrMsg {
  t: 'adr';
  /** 이번 판의 몇 번째 결정인지 (1~4) */
  n: number;
  choices: AdrId[];
  /** 남은 선택 시간(초). 지나면 서버가 첫 장을 고른다 */
  timeout: number;
  /** 이 창의 열쇠: 새로고침할 때 그대로 돌려보낸다 (ADR_KEY + n) */
  key: number;
  /** 이번 판에 남은 새로고침 수 (레벨업과 같이 쓴다)와, 지금 새로고침할 수 있는지 */
  rerolls: number;
  rerollable: boolean;
}

/**
 * 장애 티켓 (1.2.0). 방의 모두에게 간다. 화면을 위한 것이다: 판정은 서버가 사람의 자리로 한다.
 * state: new 새로 생겼다 / step 조금 찼다 (모르던 티켓이면 이어서 그린다: 이어받기, 도중 합류) / done 해냈다 / fail 시간이 다 됐다 /
 * off 결전이 시작돼서 치웠다 (못 한 것이 아니다: 화면은 알리지 않고 지우기만 한다)
 */
export interface TicketMsg {
  t: 'ticket';
  state: 'new' | 'step' | 'done' | 'fail' | 'off';
  kind: TicketKind;
  /** 가야 할 자리들 [x, y] (정수)과 자리 하나의 반경(px) */
  points: [number, number][];
  r: number;
  /** 남은 시간(초) */
  left: number;
  /** 진행 (0~16). guard 는 찬 칸 수(TICKET_STEPS 가 가득), deliver 는 들른 수, collect 는 들른 자리의 비트 (어느 것이 남았는지 그리려고) */
  got: number;
}

/**
 * 장애 회고 (1.2.0): 결과 화면에 보여 줄 것. 세는 것은 report.ts. 순위·서명·DB 에는 쓰지 않는다. 모두 0 이상의 정수다.
 * 화면은 번호의 범위와 길이를 확인하고, 어긋난 칸만 빼고 쓴다
 */
export interface Postmortem {
  /** 준 피해 [번호(DEALT_IDS 의 순서), 피해], 많은 것부터 */
  dealt: [number, number][];
  /** 나를 쓰러뜨린 것 [적 번호(ENEMY_IDS 의 순서. 주인이 없는 장애 알림이면 -1), 공격(0 닿음, 그 밖에는 HAZARD_KINDS 의 번호 + 1)]. 쓰러지지 않았으면 없다 */
  killer?: [number, number];
  /** 받은 피해의 합과 그 가운데 마지막 10초의 몫 */
  taken: number;
  lastTen: number;
  /** 분마다 처치 수 (최대 30칸: 30분 뒤의 것은 마지막 칸에 더한다) */
  pace: number[];
  /** 진화 [무기 번호(WEAPON_IDS 의 순서), 초]와 결정 [번호(ADR_IDS 의 순서), 초], 일어난 순서 */
  evo: [number, number][];
  adr: [number, number][];
  /** 전면 장애 [나타난 초, 쓰러뜨린 초(못 쓰러뜨렸으면 0)]. 만나지 않았으면 없다 */
  outage?: [number, number];
  /** 이번 판에 닫은 티켓 수 */
  tickets: number;
}

export type ServerMsg =
  /**
   * code: 페어 방 코드 (솔로는 빈 문자열).
   * key: 이 자리를 이어받는 열쇠. 연결이 끊겼을 때 resume 에 실어 보낸다 (남에게 보이면 안 되는 값이다).
   * resumed: 끊겼던 자리를 이어받은 것이면 true
   */
  | { t: 'welcome'; id: number; mode: GameMode; code: string; tickRate: number; key: string; resumed?: boolean }
  /**
   * host: 지금 시작할 수 있는 사람의 플레이어 id (방장. 방장의 연결이 끊겨 있는 동안에는 접속해 있는 사람 중 가장 먼저 들어온 사람),
   * started: 게임이 시작됐는지 (false 면 대기실), stage: 이 방의 스테이지 (대기실에서 방장이 바꾸면 다시 온다)
   */
  | { t: 'roster'; players: RosterPlayer[]; host: number; started: boolean; stage: StageId }
  | Snapshot
  /** 솔로 일시정지 상태가 바뀔 때마다 서버가 알려준다. max: 자동 재개까지 남은 최대 시간(초) */
  | { t: 'pause'; on: boolean; max: number }
  /**
   * 레벨업 선택지. 새로고침한 뒤에도 같은 메시지로 새 선택지를 보낸다 (timeout 은 다시 처음부터).
   * level: 이 선택지로 오르는 레벨 (새로고침할 때 돌려보낸다). rerolls: 이번 판에 남은 새로고침 수. rerollable: 지금 새로고침하면 다른 카드가 나올 수 있는지
   * (false 면 올릴 수 있는 것이 이미 다 나와 있다: 새로고침해도 횟수만 줄어서 서버가 받지 않는다)
   */
  | { t: 'levelup'; offers: Offer[]; timeout: number; level: number; rerolls: number; rerollable: boolean }
  | AdrMsg
  | TicketMsg
  /**
   * 보물상자를 열었다 (강화가 하나라도 든 것. 빈 상자는 refill 로 알린다). no: 이번 판에 연 몇 번째 상자인지 (다 봤다고 알릴 때 돌려보낸다). 한 단계씩 오른 것들 (같은 것이 여러 번 있을 수 있다)과 저마다 오른 뒤의 단계 (items 와 같은 차례. 진화는 1),
   * 올릴 것이 모자라 빈 칸 대신 받은 야근 수당의 횟수(pay)와 그때 찬 체력 (가득 채운 양)
   */
  | { t: 'chest'; no: number; items: UpgradeId[]; levels: number[]; pay: number; heal: number }
  /** 동료가 보물상자에서 무기를 진화시켰다 (1.2.0, 함께 하기. 화면의 축하용): 누가(플레이어 id), 무엇으로. 나 자신의 것은 chest 로만 온다 */
  | { t: 'evolved'; by: number; id: WeaponId }
  /**
   * 누군가 자석을 주웠다 (방의 모두에게 간다). by: 주운 사람의 플레이어 id, gems: 그때 끌어당기기 시작한 경험치의 수.
   * 화면의 알림용이다: 끌어당기는 것은 서버가 한다
   */
  | { t: 'magnet'; by: number; gems: number }
  /**
   * 강화를 모두 마친 뒤 레벨업했거나 보물상자를 열었다: 체력을 가득 채운 양(hp)과, 이번에 야근 수당을 받았으면 지금까지 받은 횟수(overtimePay).
   * chest: 보물상자면 이번에 받은 수당의 횟수 (수당을 다 받은 뒤면 0). 레벨업이면 없다 (한 번에 하나다).
   * 화면의 알림용이다 (체력과 수당 횟수는 스냅샷이 보낸다)
   */
  | { t: 'refill'; hp: number; overtimePay?: number; chest?: number }
  /**
   * stage: 이 판의 스테이지. 자리를 비운 사이 끝난 판의 결과는 사람 목록(roster)보다 먼저 가고, 그 목록에는 이미 다음 판의 스테이지가 있을 수 있다.
   * place: 이번 판이 순위표에 올랐을 때의 순위 (오르지 못했으면 없음).
   * restart: 판이 스스로 끝난 것이 아니라, 서버가 다시 시작돼서(배포 등) 이 순간까지로 끝났다. 곧이어 서버가 연결을 닫고(CLOSE_RESTART)
   * 방도 사라진다. 기록이 서버 메모리에만 있는 서버면(다시 시작하면 사라진다) 순위 이야기(place, unranked)를 넣지 않는다.
   * 관전만 했다는 것(unranked: 'watched')은 언제나 알려 준다.
   * cleared: 이 판이 30분(STAGE_TIME)을 버텼다. 도중에 들어온 사람의 result.time 은 본인이 함께 한 시간이라 그것만으로는 알 수 없다.
   * 결과 화면의 제목에만 쓴다 (순위와 공유하는 글은 result 로 정한다). 모르는 화면은 무시하면 되므로 통신 버전을 올리지 않았다
   * won: 전면 장애를 쓰러뜨리고 30:00 을 맞아 이긴 채로 끝났다 (1.2.0. 그때 살아 있던 판의 모두에게).
   * report: 받는 사람의 장애 회고 (1.2.0. 관전만 한 사람에게는 없다)
   */
  | { t: 'over'; result: RunResult; sig: string; stage: StageId; place?: { board: BoardId; rank: number }; unranked?: UnrankedReason; restart?: true; cleared?: true; won?: true; report?: Postmortem }
  | { t: 'pong'; ts: number }
  | { t: 'error'; code: string };

/**
 * 서버가 다시 시작돼서(배포 등) 닫는 연결의 닫힘 코드와 이유. 1012 는 WebSocket 표준의 "Service Restart" 다.
 * 이것으로 닫힌 자리는 서버와 함께 사라졌으므로 이어받을 수 없다
 */
export const CLOSE_RESTART = 1012;
export const RESTART_REASON = 'restart';

/* ───────────── 검증 ───────────── */

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/**
 * 글자(\p{L})로 분류되지만 화면에 보이지 않는 것들. 한글 채움 문자(U+115F, U+1160, U+3164, U+FFA0)가 그렇다:
 * 이것만으로 된 이름은 화면에 빈칸으로 보인다. 유니코드가 "보통은 보이지 않게 그린다"고 정한 글자(Default_Ignorable_Code_Point)를 모두 뺀다.
 */
const INVISIBLE_RE = /\p{Default_Ignorable_Code_Point}/u;

/** 닉네임 정제: 한글/영문/숫자/일부 기호만 허용 (보이지 않는 글자는 뺀다). 결과가 비면 기본 이름. */
export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'anonymous';
  // NFKC 뒤에 거른다: U+3164·U+FFA0 은 NFKC 로 U+1160 이 된다
  const cleaned = Array.from(raw.normalize('NFKC'))
    .filter((ch) => /[\p{L}\p{N}_\-. ]/u.test(ch) && !INVISIBLE_RE.test(ch))
    .join('')
    .trim()
    .slice(0, NAME_MAX_LEN);
  return cleaned.length > 0 ? cleaned : 'anonymous';
}

const ROOM_CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LEN}}$`);
/** 이어받기 키: 방 id(16진 8자) . 비밀 값(24바이트의 base64url = 32자) */
const RESUME_KEY_RE = /^[0-9a-f]{8}\.[A-Za-z0-9_-]{32}$/;

const isToken = (v: unknown): v is string => typeof v === 'string' && v.length >= 16 && v.length <= 256;

/** 사람이 입력한 방 코드 정리: 공백·하이픈 제거, 대문자화. 형식이 맞지 않으면 null. */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 32) return null;
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : null;
}

/**
 * 인증 전 메시지(hello·resume)의 프로토콜 버전만 읽는다. 다른 메시지이거나 버전이 정수가 아니면 null.
 * 서버는 parseClientMsg 보다 먼저 이것으로 버전을 본다: 다른 버전의 클라이언트는 그 버전의 규칙으로 쓴 hello 를 보내서
 * (예: 시작 무기 후보가 늘어난 다음 버전의 번호) 이 버전의 규칙으로는 틀린 메시지일 수 있다.
 * 그래도 위반으로 세지 않고 "새 버전이 배포됐어요" 안내(version_mismatch)를 받아야 한다
 */
export function greetingVersion(raw: string): number | null {
  if (raw.length > 512) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  if (o.t !== 'hello' && o.t !== 'resume') return null;
  return isInt(o.v, 0, 1_000_000) ? o.v : null;
}

/**
 * 클라이언트 메시지를 엄격하게 파싱한다.
 * 알 수 없는 타입, 누락/초과 필드 타입, 범위를 벗어난 값은 전부 null (= 위반) 처리.
 */
export function parseClientMsg(raw: string): ClientMsg | null {
  if (raw.length > 512) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'hello': {
      if (!isInt(o.v, 0, 1_000_000)) return null;
      if (!isToken(o.token)) return null;
      if (typeof o.name !== 'string' || o.name.length > 64) return null;
      if (o.mode !== 'solo' && o.mode !== 'coop') return null;
      const hello: ClientMsg = { t: 'hello', v: o.v, token: o.token, name: sanitizeName(o.name), mode: o.mode };
      if (o.room !== undefined) {
        // 방 코드는 페어 모드에서만, 정확한 형식일 때만 받는다 (서버는 정규화하지 않는다: 클라이언트가 정리해서 보낸다)
        if (o.mode !== 'coop' || typeof o.room !== 'string' || !ROOM_CODE_RE.test(o.room)) return null;
        hello.room = o.room;
      }
      if (o.starter !== undefined) {
        // 시작 무기는 허용 목록의 번호만 (무기 이름·단계·진화한 무기는 보낼 방법이 없다). 범위 밖이면 위반
        if (!isInt(o.starter, 0, STARTER_WEAPONS.length - 1)) return null;
        hello.starter = o.starter;
      }
      if (o.stage !== undefined) {
        // 스테이지도 목록의 번호만 받는다. 범위 밖이면 위반
        if (!isInt(o.stage, 0, STAGE_IDS.length - 1)) return null;
        hello.stage = o.stage;
      }
      if (o.char !== undefined) {
        // 캐릭터도 목록의 번호만 받는다. 범위 밖이면 위반
        if (!isInt(o.char, 0, CHARACTER_IDS.length - 1)) return null;
        hello.char = o.char;
      }
      return hello;
    }
    case 'resume': {
      if (!isInt(o.v, 0, 1_000_000)) return null;
      if (!isToken(o.token)) return null;
      if (typeof o.key !== 'string' || !RESUME_KEY_RE.test(o.key)) return null;
      return { t: 'resume', v: o.v, token: o.token, key: o.key };
    }
    case 'leave':
      return { t: 'leave' };
    case 'input': {
      if (!isInt(o.seq, 0, 0x7fffffff)) return null;
      if (!isFiniteNum(o.dx) || !isFiniteNum(o.dy)) return null;
      if (Math.abs(o.dx) > 1.001 || Math.abs(o.dy) > 1.001) return null;
      return { t: 'input', seq: o.seq, dx: o.dx, dy: o.dy };
    }
    case 'pick': {
      if (!isInt(o.choice, 0, 7)) return null;
      return { t: 'pick', choice: o.choice };
    }
    case 'reroll': {
      if (!isInt(o.level, 0, 1_000_000)) return null;
      return { t: 'reroll', level: o.level };
    }
    case 'opened':
      if (!isInt(o.no, 0, 1_000_000)) return null;
      return { t: 'opened', no: o.no };
    case 'start':
      return { t: 'start' };
    case 'starter': {
      if (!isInt(o.choice, 0, STARTER_WEAPONS.length - 1)) return null;
      return { t: 'starter', choice: o.choice };
    }
    case 'char': {
      if (!isInt(o.choice, 0, CHARACTER_IDS.length - 1)) return null;
      return { t: 'char', choice: o.choice };
    }
    case 'stage': {
      if (!isInt(o.choice, 0, STAGE_IDS.length - 1)) return null;
      return { t: 'stage', choice: o.choice };
    }
    case 'pause': {
      if (typeof o.on !== 'boolean') return null;
      return { t: 'pause', on: o.on };
    }
    case 'ping': {
      if (!isFiniteNum(o.ts)) return null;
      return { t: 'ping', ts: o.ts };
    }
    default:
      return null;
  }
}
