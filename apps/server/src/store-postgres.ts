import pg from 'pg';
import { STAGE_TIME, UPGRADE_IDS, ownedUpgrades, pickedAdrs, type BoardId, type UpgradeId } from '@friday-deploy/shared';
import { isBaseWeapon, isCharacter } from '@friday-deploy/shared';
import { addStatsInto, emptyStats, type LeaderboardStore, type RunRecord, type StatsByVersion, type StoredStats, type UpgradeCounts } from './leaderboard';

/** 게임 버전 x.y.z */
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** upgrade_stats 의 한 줄 (bigint 는 문자열로 온다) */
interface StatRow {
  upgrade_id: string;
  offered: string;
  picked: string;
  auto_picked: string;
  chest: string;
  final_owned: string;
  final_level_sum: string;
  started: string;
}

/**
 * PostgreSQL 저장소 (DATABASE_URL 이 설정됐을 때만 쓴다).
 *
 * - 만들 때 DB 에 접속하지 않는다. 테이블도 첫 사용 때 만들고, 실패하면 다음 사용 때 다시 시도한다
 *   (무료 호스팅 DB 는 한동안 쓰지 않으면 잠들었다가 느리게 깨어난다. 그동안에도 게임 서버는 떠 있어야 한다).
 * - load/save 는 실패하면 reject 한다. Leaderboard 가 그걸 보고 재시도한다.
 * - 쿼리는 전부 매개변수로 보낸다. 이름은 데이터로만 저장하고 SQL 문자열에 섞지 않는다.
 *
 * TLS: 연결 문자열에 sslmode=require 등이 있으면 pg 8.x 는 ssl 옵션을 켜고 인증서 검증도 그대로 켜 둔다
 * (rejectUnauthorized 기본값 true, 호스트 이름 검사 포함 — pg-connection-string 의 기본 분기).
 * 검증을 끄는 건 sslmode=no-verify 나 uselibpqcompat=true 를 직접 쓸 때뿐이라 여기서는 건드리지 않는다.
 * sslmode 가 없는 주소(로컬 테스트 DB, 호스팅의 내부 주소)는 TLS 없이 접속한다.
 *
 * 연결 풀러: 호스팅 DB 가 기본으로 보여주는 "풀링" 주소(Neon 의 -pooler 호스트 등)는 PgBouncer 를 거친다.
 * PgBouncer 는 접속할 때 보내는 매개변수 중 자기가 추적하는 것만 받고, statement_timeout 같은 것이 있으면
 * 접속 자체를 거부한다 ("unsupported startup parameter"). 또 트랜잭션 단위로 연결을 나눠 쓰므로
 * 세션에 걸어 둔 설정은 다음 쿼리에 이어지지 않는다. 그래서 여기서는
 *  - 접속 매개변수로 시간 제한을 보내지 않고,
 *  - 모든 작업을 트랜잭션으로 감싸 그 안에서만 SET LOCAL 로 시간 제한을 건다 (직접 주소·풀링 주소 모두에서 동작),
 *  - 세션 단위 기능(세션 잠금, SET, LISTEN 등)을 쓰지 않는다.
 */

/*
 * 리더보드 기록은 지우지 않는다 (CLAUDE.md). 예전에는 순위표·시즌마다 상위 1000개 밖의 기록을 자동으로 지웠는데,
 * 시즌을 합치면(시즌 0) 그 정리가 기록을 지울 수 있어서 없앴다. 기록 하나는 200바이트 남짓이라 쌓여도 작다.
 */

const POOL_MAX = 2;
const CONNECT_TIMEOUT_MS = 10_000;
const STATEMENT_TIMEOUT_MS = 10_000;
/** 클라이언트 쪽 상한: DB 가 응답 없이 멈춰도 약속(Promise)이 영원히 pending 으로 남지 않게 한다 */
const QUERY_TIMEOUT_MS = 15_000;
const IDLE_TIMEOUT_MS = 10_000;

/**
 * 순위 정렬은 compareRuns 와 같다: 클리어한 판(STAGE_TIME 이상)이 먼저, 그 안에서는 처치 수가 먼저.
 * id 는 로케일에 따라 순서가 달라지지 않게 "C" 정렬로 비교한다.
 * (0.5.0 에서 바뀌어 아래 leaderboard_runs_top 인덱스의 순서와는 다르다. 기록이 수천 건 정도면 정렬은 금방이라 인덱스를 새로 만들지 않았다:
 * 새 인덱스를 만들면 서버가 뜰 때 테이블 쓰기를 잠깐 막는다)
 */
const ORDER = `LEAST(time, ${STAGE_TIME}) DESC, (CASE WHEN time >= ${STAGE_TIME} THEN kills ELSE 0 END) DESC, time DESC, kills DESC, level DESC, ended_at ASC, id COLLATE "C" ASC`;
/** 같은 사람의 기록을 묶는 열쇠 (leaderboard.ts 의 playerKey 와 같다: 혼자 하기('solo', 'solo-스테이지')는 이름, 함께 하기는 이름 모음) */
const PLAYER_KEY = `CASE WHEN board LIKE 'solo%' THEN names[1:1] ELSE (SELECT array_agg(n ORDER BY n COLLATE "C") FROM unnest(names) AS n) END`;

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS leaderboard_runs (
    id             text    PRIMARY KEY,
    board          text    NOT NULL,
    season         integer NOT NULL,
    names          text[]  NOT NULL,
    time           integer NOT NULL,
    kills          integer NOT NULL,
    level          integer NOT NULL,
    paused_seconds integer NOT NULL,
    ended_at       bigint  NOT NULL
  )`;
/** 개인별 처치 수(기여도). names 와 같은 순서. 나중에 추가한 열이라 예전 기록에는 NULL 이다 (기존 행은 건드리지 않는다) */
const HAS_MEMBER_KILLS = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'member_kills' AND NOT attisdropped`;
const ADD_MEMBER_KILLS = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS member_kills integer[]`;
/** 개인별 아이템(무기·패시브와 단계). names 와 같은 순서의 배열의 배열을 JSON 으로 둔다. 나중에 추가한 열이라 예전 기록에는 NULL 이다 */
const HAS_MEMBER_ITEMS = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'member_items' AND NOT attisdropped`;
const ADD_MEMBER_ITEMS = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS member_items jsonb`;
/** 기록을 세운 게임 버전 (x.y.z). 나중에 추가한 열이라 예전 기록에는 NULL 이다 (기존 행은 건드리지 않는다) */
const HAS_APP_VERSION = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'app_version' AND NOT attisdropped`;
const ADD_APP_VERSION = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS app_version text`;
/**
 * 개인별 시작 무기 (진화하지 않은 무기 id). names 와 같은 순서. 나중에 추가한 열이라 예전 기록(0.4.0 전)에는 NULL 이다
 * (기존 행은 건드리지 않는다. 열 하나를 더할 뿐이라 예전 서버도 그대로 읽고 쓴다: 열 이름을 적어서 쓰므로 이 열을 모른 채 지나간다)
 */
const HAS_MEMBER_STARTS = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'member_starts' AND NOT attisdropped`;
const ADD_MEMBER_STARTS = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS member_starts text[]`;
/**
 * 개인별 캐릭터 id (0.9.0). names 와 같은 순서. 나중에 추가한 열이라 예전 기록에는 NULL 이다 (화면에는 신입으로 보인다).
 * 기존 행은 건드리지 않는다: NULL 기본값의 열 하나를 더할 뿐이라 테이블을 다시 쓰지 않고, 예전 서버도 그대로 읽고 쓴다
 */
const HAS_MEMBER_CHARS = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'member_chars' AND NOT attisdropped`;
const ADD_MEMBER_CHARS = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS member_chars text[]`;
/**
 * 개인별 결정(ADR)과, 전면 장애를 쓰러뜨리고 30분을 채운 판인지 (1.2.0). 규칙은 위와 같다: 열을 더하기만 하고 예전 기록은 NULL 이다
 * (화면에는 결정과 🚨 없이 보인다). 결정은 사람마다 수가 달라 배열의 배열을 JSON 으로 둔다. 둘 다 정렬에는 쓰지 않는다
 */
const HAS_MEMBER_ADRS = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'member_adrs' AND NOT attisdropped`;
const ADD_MEMBER_ADRS = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS member_adrs jsonb`;
const HAS_SEV1 = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'leaderboard_runs'::regclass AND attname = 'sev1' AND NOT attisdropped`;
const ADD_SEV1 = `ALTER TABLE leaderboard_runs ADD COLUMN IF NOT EXISTS sev1 boolean`;
/** 상위 N 조회가 그대로 이 인덱스를 따라 읽는다 */
const HAS_INDEX = `SELECT to_regclass('leaderboard_runs_top') IS NOT NULL AS present`;
const CREATE_INDEX = `CREATE INDEX IF NOT EXISTS leaderboard_runs_top
    ON leaderboard_runs (board, season, time DESC, kills DESC, level DESC, ended_at ASC, (id COLLATE "C") ASC)`;
/**
 * 서버가 어느 시즌으로 떠 본 적이 있는지 (뜰 때마다 지금 시즌을 남긴다). 아래 "시즌 0 으로 합치기"가
 * 새 규칙의 시즌(1 이상)이 생긴 뒤에는 절대 돌지 않게 하는 표시다.
 */
const CREATE_SEASON_MARKS = `CREATE TABLE IF NOT EXISTS season_marks (
    season     integer PRIMARY KEY,
    first_seen bigint  NOT NULL
  )`;
const MARK_SEASON = 'INSERT INTO season_marks (season, first_seen) VALUES ($1, $2) ON CONFLICT (season) DO NOTHING';
/**
 * 시즌 0 으로 합치기: 버전의 메이저(x)를 시즌으로 쓰기로 하면서(0.x = 시즌 0), 그 전 규칙으로 쌓인 기록
 * (시즌 1~3)의 시즌 번호를 0 으로 바꾼다. 기록은 지우지 않고 번호만 바꾼다.
 * 새 규칙의 시즌 1 이상으로 떠 본 서버가 아직 하나도 없을 때만 한다 (season_marks): 그때까지 0 이 아닌 시즌의 기록은
 * 모두 예전 규칙의 것이다. 그래서 서버가 뜰 때마다 해도 안전하고, 배포하는 동안 아직 내려가지 않은 예전 서버가
 * 예전 시즌 번호로 남긴 기록도 다음에 뜰 때 합쳐진다. 1.x 가 한 번이라도 뜬 뒤에는 0.x 로 되돌려 띄워도(롤백) 하지 않는다.
 */
const FOLD_INTO_SEASON_ZERO = `UPDATE leaderboard_runs SET season = 0
   WHERE season <> 0 AND NOT EXISTS (SELECT 1 FROM season_marks WHERE season > 0)`;
/** 아이템 통계: 시즌·아이템마다 누적 횟수 */
/**
 * 아이템 통계를 시즌·게임 버전·아이템마다 쌓는다 (밸런스 패치 전후를 나눠 볼 수 있게).
 * 버전 없이 쌓던 처음 표(upgrade_stats, stat_runs)는 그대로 두고 더 쓰지 않는다. 그 표를 쓴 서버는 0.2.2 뿐이었으므로
 * 읽을 때 0.2.2 의 몫으로 더한다 (LEGACY_STATS_VERSION). 옮기지 않으니 옮기다 잃을 일이 없고,
 * 배포하는 동안 아직 내려가지 않은 예전 서버가 그 표에 더한 몫도 0.2.2 로 함께 보인다.
 */
const CREATE_UPGRADE_STATS_BY_VERSION = `CREATE TABLE IF NOT EXISTS upgrade_stats_by_version (
    season          integer NOT NULL,
    version         text    NOT NULL,
    upgrade_id      text    NOT NULL,
    offered         bigint  NOT NULL DEFAULT 0,
    picked          bigint  NOT NULL DEFAULT 0,
    auto_picked     bigint  NOT NULL DEFAULT 0,
    chest           bigint  NOT NULL DEFAULT 0,
    final_owned     bigint  NOT NULL DEFAULT 0,
    final_level_sum bigint  NOT NULL DEFAULT 0,
    started         bigint  NOT NULL DEFAULT 0,
    PRIMARY KEY (season, version, upgrade_id)
  )`;
/**
 * 시작 무기로 고른 판 수. 나중에 추가한 열이라 이미 있던 표에는 더한다: 이미 있던 줄은 0 이다 (0.4.0 전에는 고를 수 없었다).
 * 기본값이 상수라 PostgreSQL 11 이상에서는 표를 다시 쓰지 않고 바로 끝난다
 */
const HAS_STATS_STARTED = `SELECT 1 FROM pg_attribute
   WHERE attrelid = 'upgrade_stats_by_version'::regclass AND attname = 'started' AND NOT attisdropped`;
const ADD_STATS_STARTED = `ALTER TABLE upgrade_stats_by_version ADD COLUMN IF NOT EXISTS started bigint NOT NULL DEFAULT 0`;
const CREATE_STAT_RUNS_BY_VERSION = `CREATE TABLE IF NOT EXISTS stat_runs_by_version (
    season  integer NOT NULL,
    version text    NOT NULL,
    runs    bigint  NOT NULL DEFAULT 0,
    since   bigint  NOT NULL,
    PRIMARY KEY (season, version)
  )`;
/** 버전 없이 쌓던 처음 표의 몫을 읽을 때 붙이는 버전 (그 표를 쓴 서버는 이 버전뿐이었다) */
export const LEGACY_STATS_VERSION = '0.2.2';
/** 처음 표 (버전 없음). 더 쓰지 않지만 읽는다 (없는 DB 에서도 읽기가 실패하지 않게 만들어 둔다) */
const CREATE_UPGRADE_STATS = `CREATE TABLE IF NOT EXISTS upgrade_stats (
    season          integer NOT NULL,
    upgrade_id      text    NOT NULL,
    offered         bigint  NOT NULL DEFAULT 0,
    picked          bigint  NOT NULL DEFAULT 0,
    auto_picked     bigint  NOT NULL DEFAULT 0,
    chest           bigint  NOT NULL DEFAULT 0,
    final_owned     bigint  NOT NULL DEFAULT 0,
    final_level_sum bigint  NOT NULL DEFAULT 0,
    PRIMARY KEY (season, upgrade_id)
  )`;
/**
 * 아이템 통계를 더한 묶음의 id. 더하기와 같은 트랜잭션에서 남긴다: 확인 응답만 잃은 묶음을 다시 보내도 두 번 더하지 않는다.
 * 다시 보내는 것은 길어야 몇십 분 안이므로, 오래된 id 는 서버가 뜰 때 지운다 (기록이 아니라 중복 확인용 표시다).
 */
const CREATE_STAT_BATCHES = `CREATE TABLE IF NOT EXISTS stat_batches (
    id     text   PRIMARY KEY,
    season integer NOT NULL,
    at     bigint NOT NULL
  )`;
const STAT_BATCH_KEEP_MS = 7 * 24 * 3600_000;
/** 처음 표 (버전 없음): 시즌마다 센 판 수와 세기 시작한 때 */
const CREATE_STAT_RUNS = `CREATE TABLE IF NOT EXISTS stat_runs (
    season integer PRIMARY KEY,
    runs   bigint  NOT NULL DEFAULT 0,
    since  bigint  NOT NULL
  )`;
/** 열을 더할 때 테이블 잠금을 기다리는 최대 시간. 못 잡으면 물러났다가 다음 기회에 다시 한다 (그동안 다른 쿼리를 줄 세우지 않게) */
const MIGRATE_LOCK_TIMEOUT_MS = 3_000;

interface Row {
  id: string;
  board: string;
  season: number;
  names: string[];
  member_kills: number[] | null;
  /** jsonb 는 풀어진 값으로 온다. DB 에 무엇이 들었든 모양을 다시 확인해서 쓴다 */
  member_items: unknown;
  member_starts: string[] | null;
  member_chars: string[] | null;
  /** member_items 처럼 풀어진 값으로 온다 */
  member_adrs: unknown;
  sev1: boolean | null;
  time: number;
  kills: number;
  level: number;
  paused_seconds: number;
  /** bigint 는 문자열로 온다 */
  ended_at: string;
  app_version: string | null;
}

/** PostgreSQL 의 text 는 NUL 문자를 담지 못한다. 이름은 위에서 정리되지만 저장 실패로 재시도만 반복하지 않게 방어한다 */
const clean = (s: string): string => s.replaceAll('\u0000', '');

/** DB 의 member_items 를 기록 모양으로. 이름 수와 맞는 배열의 배열일 때만 쓰고, 각 목록은 다시 걸러 낸다 */
function itemsOf(raw: unknown, members: number): Pick<RunRecord, 'itemsBy'> {
  if (!Array.isArray(raw) || raw.length !== members) return {};
  return { itemsBy: raw.map((list) => ownedUpgrades(list) ?? []) };
}

/**
 * DB 의 member_starts 를 기록 모양으로. 이름 수와 맞고 모두 "진화하지 않은 무기 id" 일 때만 쓴다.
 * 지금의 시작 무기 후보로 거르지 않는다: 나중에 후보에서 빠진 무기로 세운 기록도 그대로 보인다. 맞지 않으면 시작 무기만 빼고 기록은 그대로다
 */
function startsOf(raw: unknown, members: number): Pick<RunRecord, 'startsBy'> {
  if (!Array.isArray(raw) || raw.length !== members || !raw.every(isBaseWeapon)) return {};
  return { startsBy: raw };
}

/** DB 의 member_chars 를 기록 모양으로. 이름 수와 맞고 모두 있는 캐릭터일 때만 쓴다. 맞지 않으면 캐릭터만 빼고 기록은 그대로다 */
function charsOf(raw: unknown, members: number): Pick<RunRecord, 'charsBy'> {
  if (!Array.isArray(raw) || raw.length !== members || !raw.every(isCharacter)) return {};
  return { charsBy: raw };
}

/** DB 의 member_adrs 를 기록 모양으로. 이름 수와 맞는 배열의 배열일 때만 쓰고, 각 목록은 아는 결정만 남긴다 */
function adrsOf(raw: unknown, members: number): Pick<RunRecord, 'adrsBy'> {
  if (!Array.isArray(raw) || raw.length !== members) return {};
  return { adrsBy: raw.map((list) => pickedAdrs(list) ?? []) };
}

/** 기록을 읽을 때의 열 (rowToRun 이 이것을 기록 모양으로 바꾼다) */
const RUN_COLUMNS = 'id, board, season, names, member_kills, member_items, member_starts, member_chars, member_adrs, sev1, time, kills, level, paused_seconds, ended_at, app_version';

function rowToRun(r: Row): RunRecord {
  return {
    id: r.id,
    board: r.board as BoardId,
    season: r.season,
    names: r.names,
    // 이름과 개수가 맞을 때만 쓴다 (예전 기록은 NULL)
    ...(Array.isArray(r.member_kills) && r.member_kills.length === r.names.length ? { killsBy: r.member_kills } : {}),
    ...itemsOf(r.member_items, r.names.length),
    ...startsOf(r.member_starts, r.names.length),
    ...charsOf(r.member_chars, r.names.length),
    ...adrsOf(r.member_adrs, r.names.length),
    ...(r.sev1 === true ? { sev1: true as const } : {}),
    time: r.time,
    kills: r.kills,
    level: r.level,
    pausedSeconds: r.paused_seconds,
    endedAt: Number(r.ended_at),
    ...(typeof r.app_version === 'string' && VERSION_RE.test(r.app_version) ? { version: r.app_version } : {}),
  };
}

export interface PostgresStoreOptions {
  /** DB 쪽 문장 시간 제한(ms). 기본 10초. 테스트에서 짧게 잡을 때만 바꾼다 */
  statementTimeoutMs?: number;
  /**
   * 지금 시즌 (서버는 LEADERBOARD_SEASON 을 넘긴다). 0 이면 서버가 뜰 때 예전 시즌의 기록을 시즌 0 으로 합친다.
   * 넘기지 않으면 아무 시즌도 건드리지 않는다 (테스트는 시즌 번호로 서로의 데이터를 나누므로 넘기지 않는다)
   */
  currentSeason?: number;
}

export async function createPostgresStore(url: string, options: PostgresStoreOptions = {}): Promise<LeaderboardStore> {
  return new PostgresStore(url, options);
}

class PostgresStore implements LeaderboardStore {
  readonly persistent = true;
  private readonly pool: pg.Pool;
  private ready: Promise<void> | null = null;
  private closed = false;
  private inflight = new Set<Promise<unknown>>();
  /** 트랜잭션을 열면서 그 트랜잭션에만 시간 제한을 거는 문장 (숫자는 코드의 상수라 문자열에 넣어도 안전하다) */
  private readonly begin: string;
  private readonly currentSeason: number | undefined;

  constructor(url: string, options: PostgresStoreOptions) {
    this.currentSeason = Number.isInteger(options.currentSeason) && options.currentSeason! >= 0 ? options.currentSeason : undefined;
    const limit = Math.max(1, Math.floor(Number(options.statementTimeoutMs ?? STATEMENT_TIMEOUT_MS)) || STATEMENT_TIMEOUT_MS);
    this.begin = `BEGIN; SET LOCAL statement_timeout = ${limit}; SET LOCAL idle_in_transaction_session_timeout = ${limit}`;
    this.pool = new pg.Pool({
      connectionString: url,
      max: POOL_MAX,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      // statement_timeout 등을 여기(접속 매개변수)에 두면 연결 풀러가 접속을 거부한다. 시간 제한은 tx() 가 건다.
      query_timeout: QUERY_TIMEOUT_MS,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
      keepAlive: true,
    });
    // DB 와의 연결이 끊기면 'error' 가 올라온다. 리스너가 없으면 프로세스가 죽어 진행 중인 판이 모두 사라지므로 반드시 둔다.
    //  - 쉬고 있는 연결: 풀이 받아서 풀의 'error' 로 올려 준다.
    //  - 빌려준 연결: 풀은 빌려줄 때 자기 리스너를 뗀다. 그래서 새로 연결할 때마다 한 번, 연결이 살아 있는 내내 남는 리스너를 단다
    //    (tx() 가 빌릴 때마다 달면 풀이 뗀 뒤부터 달 때까지 빈틈이 생긴다).
    // 여기서는 로그만 남긴다. 하던 쿼리는 따로 reject 되어 부른 쪽이 다시 시도하고, 끊긴 연결은 풀이 버리고 다음 쿼리 때 새로 연결한다.
    const lost = new WeakSet<pg.PoolClient>();
    const onLost = (err: Error, client: pg.PoolClient): void => {
      // 쉬던 연결이 끊기면 같은 오류가 이 리스너와 풀로 두 번 온다. 로그는 연결마다 한 줄만 남긴다.
      if (lost.has(client)) return;
      lost.add(client);
      // 오류에는 풀이 연결 객체(주소·사용자 이름)를 붙이기도 하므로 메시지만 적는다
      console.error('[leaderboard] DB 연결 오류 (다음 요청 때 다시 연결합니다)', err.message);
    };
    this.pool.on('connect', (client) => client.on('error', (err) => onLost(err, client)));
    this.pool.on('error', onLost);
  }

  async load(board: BoardId, season: number, limit: number): Promise<RunRecord[]> {
    return this.track(async () => {
      await this.ensureSchema();
      const n = Math.max(0, Math.floor(limit));
      const res = await this.tx((client) =>
        client.query<Row>(
          // 같은 사람의 기록은 가장 좋은 것 하나만 (순위표에 보이는 것과 같게. 나머지 기록은 DB 에 그대로 있다)
          `SELECT ${RUN_COLUMNS}
             FROM (SELECT *, row_number() OVER (PARTITION BY ${PLAYER_KEY} ORDER BY ${ORDER}) AS nth
                     FROM leaderboard_runs WHERE board = $1 AND season = $2) AS ranked
            WHERE nth = 1
            ORDER BY ${ORDER} LIMIT $3`,
          [board, season, n],
        ),
      );
      return res.rows.map(rowToRun);
    });
  }

  /** ended_at 에는 인덱스가 없어 표를 훑는다: 기록이 수천 건 정도면 금방이고, 뜬 뒤 몇 분 동안 몇 번만 부른다 */
  async loadRecent(season: number, since: number, limit: number): Promise<RunRecord[]> {
    return this.track(async () => {
      await this.ensureSchema();
      const res = await this.tx((client) =>
        client.query<Row>(`SELECT ${RUN_COLUMNS} FROM leaderboard_runs WHERE season = $1 AND ended_at >= $2 ORDER BY ended_at DESC LIMIT $3`, [
          season,
          Math.floor(since),
          Math.max(0, Math.floor(limit)),
        ]),
      );
      return res.rows.map(rowToRun);
    });
  }

  async save(r: RunRecord): Promise<void> {
    await this.saveAll([r]);
  }

  /** 기록마다 한 줄씩, 한 문장으로 넣는다: 몇 개든 DB 를 오가는 횟수가 같다 */
  async saveAll(runs: readonly RunRecord[]): Promise<void> {
    if (runs.length === 0) return;
    await this.track(async () => {
      await this.ensureSchema();
      const cols = 16;
      const values = runs.map((_, i) => `(${Array.from({ length: cols }, (_, j) => `$${i * cols + j + 1}`).join(', ')})`).join(', ');
      await this.tx((client) =>
        client.query(
          `INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at, member_kills, member_items, app_version, member_starts, member_chars, member_adrs, sev1)
           VALUES ${values}
           ON CONFLICT (id) DO NOTHING`,
          runs.flatMap((r) => [
            r.id,
            r.board,
            r.season,
            r.names.map(clean),
            r.time,
            r.kills,
            r.level,
            r.pausedSeconds,
            r.endedAt,
            r.killsBy ?? null,
            r.itemsBy ? JSON.stringify(r.itemsBy) : null,
            r.version ?? null,
            r.startsBy ?? null,
            r.charsBy ?? null,
            r.adrsBy ? JSON.stringify(r.adrsBy) : null,
            r.sev1 ?? null,
          ]),
        ),
      );
    });
  }

  async seasons(): Promise<number[]> {
    return this.track(async () => {
      await this.ensureSchema();
      const res = await this.tx((client) =>
        client.query<{ season: number }>(
          'SELECT DISTINCT season FROM leaderboard_runs UNION SELECT season FROM stat_runs UNION SELECT season FROM stat_runs_by_version ORDER BY season',
        ),
      );
      return res.rows.map((r) => r.season);
    });
  }

  async loadStats(season: number): Promise<StatsByVersion> {
    return this.track(async () => {
      await this.ensureSchema();
      return this.tx(async (client) => {
        const out: StatsByVersion = {};
        const heads = await client.query<{ version: string; runs: string; since: string }>(
          `SELECT version, runs, since FROM stat_runs_by_version WHERE season = $1
           UNION ALL SELECT $2::text, runs, since FROM stat_runs WHERE season = $1`,
          [season, LEGACY_STATS_VERSION],
        );
        // 처음 표(0.2.2)에는 시작 무기가 없었다: 0 으로 맞춘다
        const rows = await client.query<StatRow & { version: string }>(
          `SELECT version, upgrade_id, offered, picked, auto_picked, chest, final_owned, final_level_sum, started FROM upgrade_stats_by_version WHERE season = $1
           UNION ALL SELECT $2::text, upgrade_id, offered, picked, auto_picked, chest, final_owned, final_level_sum, 0::bigint FROM upgrade_stats WHERE season = $1`,
          [season, LEGACY_STATS_VERSION],
        );
        // 같은 버전이 두 표에 있으면(0.2.2) 더한다
        for (const h of heads.rows) {
          if (!VERSION_RE.test(h.version)) continue;
          addStatsInto((out[h.version] ??= emptyStats()), { runs: Number(h.runs), since: Number(h.since), upgrades: {} });
        }
        for (const r of rows.rows) {
          // 지금 게임에 없는 아이템(이름이 바뀌었거나 빠진 것)과 이상한 버전은 건너뛴다
          if (!VERSION_RE.test(r.version) || !(UPGRADE_IDS as readonly string[]).includes(r.upgrade_id)) continue;
          addStatsInto((out[r.version] ??= emptyStats()), {
            runs: 0,
            since: null,
            upgrades: {
              [r.upgrade_id]: {
                offered: Number(r.offered),
                picked: Number(r.picked),
                autoPicked: Number(r.auto_picked),
                chest: Number(r.chest),
                finalOwned: Number(r.final_owned),
                finalLevelSum: Number(r.final_level_sum),
                started: Number(r.started),
              },
            },
          });
        }
        return out;
      }, true); // 표들을 한 시점에서 읽는다 (그 사이에 다른 서버가 더한 것이 반만 섞이지 않게)
    });
  }

  async addStats(season: number, version: string, d: StoredStats, batch: string): Promise<void> {
    if (!VERSION_RE.test(version)) throw new Error(`버전 형식이 아니다: ${version}`);
    await this.track(async () => {
      await this.ensureSchema();
      await this.tx(async (client) => {
        // 이미 더한 묶음이면(확인 응답만 잃고 다시 보낸 것) 아무것도 하지 않는다
        const fresh = await client.query('INSERT INTO stat_batches (id, season, at) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [batch, season, Date.now()]);
        if (fresh.rowCount === 0) return;
        await client.query(
          `INSERT INTO stat_runs_by_version (season, version, runs, since) VALUES ($1, $2, $3, $4)
           ON CONFLICT (season, version) DO UPDATE SET runs = stat_runs_by_version.runs + EXCLUDED.runs,
             since = LEAST(stat_runs_by_version.since, EXCLUDED.since)`,
          [season, version, d.runs, d.since ?? Date.now()],
        );
        const ids = Object.keys(d.upgrades) as UpgradeId[];
        if (ids.length === 0) return;
        const col = (f: (c: UpgradeCounts) => number): number[] => ids.map((id) => f(d.upgrades[id]!));
        // 아이템마다 한 줄씩 한 문장으로 더한다 (판 하나에 최대 38줄)
        await client.query(
          `INSERT INTO upgrade_stats_by_version (season, version, upgrade_id, offered, picked, auto_picked, chest, final_owned, final_level_sum, started)
           SELECT $1, $2, * FROM unnest($3::text[], $4::bigint[], $5::bigint[], $6::bigint[], $7::bigint[], $8::bigint[], $9::bigint[], $10::bigint[])
           ON CONFLICT (season, version, upgrade_id) DO UPDATE SET
             offered = upgrade_stats_by_version.offered + EXCLUDED.offered,
             picked = upgrade_stats_by_version.picked + EXCLUDED.picked,
             auto_picked = upgrade_stats_by_version.auto_picked + EXCLUDED.auto_picked,
             chest = upgrade_stats_by_version.chest + EXCLUDED.chest,
             final_owned = upgrade_stats_by_version.final_owned + EXCLUDED.final_owned,
             final_level_sum = upgrade_stats_by_version.final_level_sum + EXCLUDED.final_level_sum,
             started = upgrade_stats_by_version.started + EXCLUDED.started`,
          [
            season,
            version,
            ids,
            col((c) => c.offered),
            col((c) => c.picked),
            col((c) => c.autoPicked),
            col((c) => c.chest),
            col((c) => c.finalOwned),
            col((c) => c.finalLevelSum),
            col((c) => c.started ?? 0),
          ],
        );
      });
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await Promise.allSettled([...this.inflight]);
    try {
      await this.pool.end();
    } catch {
      /* 이미 끊긴 연결 때문에 종료가 실패해도 무시한다 */
    }
  }

  /** 테이블 준비. 한 번 성공하면 끝이고, 실패하면 기억하지 않아 다음 호출이 다시 시도한다 */
  private ensureSchema(): Promise<void> {
    if (!this.ready) {
      const attempt = this.createSchema();
      this.ready = attempt;
      attempt.catch(() => {
        if (this.ready === attempt) this.ready = null;
      });
    }
    return this.ready;
  }

  private async createSchema(): Promise<void> {
    await this.tx(async (client) => {
      // 서버 두 개가 동시에 처음 뜰 때 CREATE ... IF NOT EXISTS 끼리 부딪히지 않게 잠시 줄을 세운다.
      // 트랜잭션이 끝나면 풀리는 잠금이라 연결 풀러 뒤에서도 안전하다 (세션 잠금은 풀러에서 쓸 수 없다).
      await client.query('SELECT pg_advisory_xact_lock(7419003)');
      await client.query(CREATE_TABLE);
      // 나중에 더한 열과 인덱스는 "없을 때만" 만든다. ALTER TABLE 은 IF NOT EXISTS 가 붙어 있어도 테이블 전체를 막는
      // 잠금부터 잡고, CREATE INDEX 도 쓰기를 막는 잠금을 잡는다. 서버가 뜰 때마다 그러면, 마침 다른 연결이 테이블을
      // 쓰고 있을 때 서로를 기다리게 만든다. 평소(이미 다 있는 경우)에는 읽기 두 번으로 끝난다.
      const missing: string[] = [];
      if ((await client.query(HAS_MEMBER_KILLS)).rowCount === 0) missing.push(ADD_MEMBER_KILLS);
      if ((await client.query(HAS_MEMBER_ITEMS)).rowCount === 0) missing.push(ADD_MEMBER_ITEMS);
      if ((await client.query(HAS_APP_VERSION)).rowCount === 0) missing.push(ADD_APP_VERSION);
      if ((await client.query(HAS_MEMBER_STARTS)).rowCount === 0) missing.push(ADD_MEMBER_STARTS);
      if ((await client.query(HAS_MEMBER_CHARS)).rowCount === 0) missing.push(ADD_MEMBER_CHARS);
      if ((await client.query(HAS_MEMBER_ADRS)).rowCount === 0) missing.push(ADD_MEMBER_ADRS);
      if ((await client.query(HAS_SEV1)).rowCount === 0) missing.push(ADD_SEV1);
      if (missing.length > 0) {
        await client.query(`SET LOCAL lock_timeout = ${MIGRATE_LOCK_TIMEOUT_MS}`);
        for (const sql of missing) await client.query(sql);
      }
      const index = await client.query<{ present: boolean }>(HAS_INDEX);
      if (!index.rows[0]?.present) await client.query(CREATE_INDEX);
      await client.query(CREATE_UPGRADE_STATS);
      await client.query(CREATE_STAT_RUNS);
      await client.query(CREATE_UPGRADE_STATS_BY_VERSION);
      // 이미 있던 통계 표에는 시작 무기 열을 더한다 (없을 때만: 위의 기록 표 열과 같은 방식)
      if ((await client.query(HAS_STATS_STARTED)).rowCount === 0) {
        await client.query(`SET LOCAL lock_timeout = ${MIGRATE_LOCK_TIMEOUT_MS}`);
        await client.query(ADD_STATS_STARTED);
      }
      await client.query(CREATE_STAT_RUNS_BY_VERSION);
      await client.query(CREATE_STAT_BATCHES);
      await client.query(CREATE_SEASON_MARKS);
      await client.query('DELETE FROM stat_batches WHERE at < $1', [Date.now() - STAT_BATCH_KEEP_MS]);
      if (this.currentSeason !== undefined) {
        // 이 시즌으로 떠 본 적이 있다고 남긴다 (기록을 쓰기 전에: 1.x 가 남긴 표시가 있으면 아래 합치기는 돌지 않는다)
        await client.query(MARK_SEASON, [this.currentSeason, Date.now()]);
        // 기록을 불러오기 전에 합친다 (같은 트랜잭션: 합치지 못하면 준비도 실패하고, 다음 호출이 다시 한다)
        if (this.currentSeason === 0) {
          await client.query(`SET LOCAL lock_timeout = ${MIGRATE_LOCK_TIMEOUT_MS}`);
          const moved = await client.query(FOLD_INTO_SEASON_ZERO);
          if ((moved.rowCount ?? 0) > 0) console.log(`[leaderboard] 시즌 0: 예전 시즌의 기록 ${moved.rowCount}개를 시즌 0 으로 합쳤습니다 (지운 기록은 없습니다)`);
        }
      }
    });
  }

  /**
   * 작업 하나를 트랜잭션 하나로 실행한다. 시간 제한은 이 트랜잭션에만 건다 (SET LOCAL):
   * 직접 주소에서도, 트랜잭션 단위로 연결을 나눠 쓰는 풀러 뒤에서도 똑같이 적용된다.
   */
  private async tx<T>(work: (client: pg.PoolClient) => Promise<T>, snapshot = false): Promise<T> {
    const client = await this.pool.connect();
    try {
      // snapshot: 여러 문장이 한 시점의 데이터를 읽어야 할 때 (트랜잭션 단위라 연결 풀러 뒤에서도 된다)
      await client.query(snapshot ? this.begin.replace('BEGIN;', 'BEGIN ISOLATION LEVEL REPEATABLE READ;') : this.begin);
      const out = await work(client);
      await client.query('COMMIT');
      client.release();
      return out;
    } catch (err) {
      // 트랜잭션이 열린 채이거나 연결 자체가 망가졌을 수 있으니 풀에 돌려주지 않고 버린다 (끊기면 DB 가 알아서 되돌린다)
      client.release(err instanceof Error ? err : new Error(String(err)));
      throw err;
    }
  }

  /** 동기 예외가 새거나 close 가 진행 중인 작업을 놓치지 않도록 모든 작업을 같은 틀로 실행한다 */
  private track<T>(fn: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('저장소가 이미 닫혔습니다'));
    const p = Promise.resolve().then(fn);
    this.inflight.add(p);
    const done = () => void this.inflight.delete(p);
    p.then(done, done);
    return p;
  }
}
