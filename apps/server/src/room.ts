import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { RunPlacement, RunReport } from './leaderboard';
import { newWorld } from './world';
import type { WebSocket } from 'ws';
import {
  CLOSE_RESTART,
  DT,
  LEADERBOARD_MIN_SECONDS,
  MAX_PAUSE_SECONDS,
  MAX_PLAYERS_PER_ROOM,
  OFFER_TIMEOUT,
  RESTART_REASON,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LEN,
  SEAT_HOLD_SECONDS,
  STAGE_TIME,
  TICK_RATE,
  addPlayer,
  SnapshotEncoder,
  buildSnapshot,
  canReroll,
  closeChest,
  evolutionOf,
  isWeapon,
  offerKey,
  offersOf,
  pickOffer,
  postmortemOf,
  rerollOffers,
  removePlayer,
  setInput,
  snapshotRows,
  step,
  ticketNow,
  upgradesOf,
  boardFor,
  stageAt,
  type BoardId,
  type GameMode,
  type StageId,
  type RosterPlayer,
  type RunResult,
  type ServerMsg,
  type SnapshotRows,
  type Player,
  type World,
} from '@friday-deploy/shared';
import { DEFAULT_STARTER, isStarter, setStarter, starterAt, type StarterId } from '@friday-deploy/shared';
import { DEFAULT_CHARACTER, characterAt, isCharacter, setCharacter, type CharacterId } from '@friday-deploy/shared';
import { safeEqual, sign } from './security';

type OverMsg = Extract<ServerMsg, { t: 'over' }>;

export interface Conn {
  ws: WebSocket;
  sid: string;
  name: string;
  pid: number;
  lastSeq: number;
  /** 마지막 입력이 틱과 틱 사이의 어디쯤에서 도착했는지 (0~255, 256 이 한 틱) */
  seqPhase: number;
  /** 이 판에 합류했을 때의 게임 시간(초). 결과에는 "함께 한 시간"만 적는다. */
  joinedAt: number;
  /**
   * 이 자리를 이어받는 열쇠 (방 id . 비밀 값). 자리 주인의 브라우저만 안다.
   * 연결이 끊겼을 때 이것을 내면 같은 캐릭터로 돌아온다. 자리가 비워지면 쓸모가 없어진다.
   */
  key: string;
  /** 연결이 끊겨 자리만 지키고 있는 중 (캐릭터는 월드에 그대로 서 있다) */
  away: boolean;
  /** 돌아오지 않으면 자리를 비울 시각 (ms). away 일 때만 의미가 있다 */
  awayUntil: number;
  /** 연결은 있는데 한동안 입력이 오지 않는다 (화면을 떠났거나, 화면이 멈췄거나, 통신이 막힌 상태) */
  stalled: boolean;
  /** 마지막으로 입력(이동·선택)을 받은 시각 (ms) */
  lastInput: number;
  /**
   * 이 방에서 마지막으로 끝난 판의 결과. 결과를 보낸 순간에 통신이 막혀 있었을 수 있으므로(서버는 아직 모른다)
   * 끊긴 사람이 돌아오면 한 번 더 전해 준다. 다음 판이 시작되면 지운다.
   */
  lastOver?: OverMsg;
  /**
   * 이 연결에 바닥 영역을 어느 틱까지 보냈는지. 영역은 생길 때 한 번만 보내므로, 이 틱 뒤에 생긴 것만 싣는다
   * (월드가 멈춰 같은 틱의 스냅샷을 여러 번 보낼 때 같은 영역을 거듭 보내지 않게, 건너뛴 스냅샷의 영역은 다음에 보내게).
   */
  zoneTick: number;
  /**
   * 이 연결에 이미 보낸 적의 예고 공격의 id (1.2.0). 바닥 영역처럼 틱으로 거르지 않는다: 멀리 있다가 걸어 들어온 사람도 그때 받아야 한다.
   * 월드에서 없어진 것은 여기서도 지워서 늘 MAX_HAZARDS 개를 넘지 않는다. 장부(enc)를 비울 때 함께 비운다 (freshView)
   */
  hazSeen: Set<number>;
  /**
   * 이 연결에 보낸 스냅샷의 장부 (앞 장과 달라진 것만 보낸다. codec.ts). 실제로 보내는 스냅샷만 여기를 지난다.
   * 이어지지 않는 때(새 연결, 새 판, 일시정지·재개)에는 reset 해서 처음부터 다시 보낸다.
   * 크기는 화면 안의 적·투사체·경험치 수만큼이라 월드의 상한(MAX_ENEMIES_ALL, MAX_SHOTS, MAX_GEMS)을 넘지 않는다
   */
  enc: SnapshotEncoder;
  /** 월드가 멈춘 장면을 보낸 뒤 몇 틱이 지났는지. 마지막으로 보낸 것이 멈춘 장면이 아니면 -1 */
  still: number;
  /**
   * 지금 선택지를 보낸 뒤, 받지 않은 새로고침에 이미 한 번 답했다 (지금 선택지를 다시 보냈다).
   * 같은 선택지에 대해 거듭 오는 것에는 답하지 않는다: 일시정지 중에도 요청과 답이 오가며 전송량이 늘지 않게
   */
  rerollAnswered: boolean;
  /** 지키던 자리가 풀릴 때(이어받음·시간 초과·방 닫힘) 한 번 부른다 */
  onFree?: () => void;
  /** 이 사람이 고른 시작 무기 (허용 목록 안). 같은 방의 다음 판(대기실로 돌아간 뒤)에도 이것으로 시작한다 */
  start: StarterId;
  /** 이 사람이 고른 캐릭터 (0.9.0). 다음 판에도 이것으로 시작한다 */
  char: CharacterId;
}

const MAX_ROOMS = 200;
/** 아무 입력 없이 방치된 방을 정리하는 시간 */
const ROOM_IDLE_MS = 3 * 60 * 1000;
/** 시작하지 않은 대기실을 정리하는 시간 */
const LOBBY_IDLE_MS = 10 * 60 * 1000;
const MAX_PAUSE_MS = MAX_PAUSE_SECONDS * 1000;
/** 한 판에서 일시정지로 쓸 수 있는 시간의 합. 껐다 켜기를 반복해 방을 끝없이 붙잡아 두지 못하게 한다. */
const PAUSE_BUDGET_MS = 30 * 60 * 1000;
/**
 * 한 번 멈출 때마다 예산에서 적어도 이만큼은 뺀다 (예산이 이보다 적게 남았으면 남은 만큼만).
 * 멈춘 동안 온 틱은 시뮬레이션을 건너뛰므로, 아주 짧게 껐다 켜기를 되풀이하면(예: 50ms 마다) 월드가 절반 속도로 돈다.
 * 실제로 멈춘 시간만 빼면 그렇게 해도 예산이 거의 줄지 않아 판 내내 느린 화면으로 할 수 있었다.
 * 3초씩 빼면 30분 예산으로 600번까지다: 50ms 마다 켜고 끄기를 번갈아 하면 1분 만에 예산이 바닥나고
 * (그동안 느리게 흐른 게임 시간은 30초 남짓), 그 뒤로는 멈추기를 거절해 월드가 제 속도로 돈다.
 * 생각할 시간을 갖는 보통의 일시정지(몇 초 이상)는 예전과 똑같이 멈춘 시간만큼만 쓴다.
 */
const PAUSE_MIN_CHARGE_MS = 3000;
/** 판이 시작되고 이 시간(게임 시간, 초) 안에 들어온 사람까지를 "처음부터 함께 한 사람"으로 본다 */
const CREW_GRACE_SECONDS = 5;
/**
 * 느린 클라이언트 보호: 송신 버퍼가 이 이상 쌓이면 스냅샷을 건너뛴다 (후반의 스냅샷으로 4~5초 분량).
 * 1.1.0 에서 스냅샷이 작아진 만큼 64KB 에서 줄였다: 그대로 두면 30초 넘게 밀린 화면을 쌓아 두게 된다
 */
const MAX_BUFFERED = 16 * 1024;
/**
 * 월드가 멈춘 동안(모두 레벨업을 고르는 중) 같은 장면을 다시 보내는 간격 (틱). 아주 끊지는 않는다:
 * 화면은 서버가 1.5초 조용하면 통신이 막힌 것으로 보고 입력을 보내지 않고(net.ts 의 QUIET_MS), 4초면 연결을 버린다
 */
const STILL_TICKS = TICK_RATE;
/** 연결이 끊긴 사람의 자리를 지켜 두는 시간 */
const SEAT_HOLD_MS = SEAT_HOLD_SECONDS * 1000;
/**
 * 판이 진행되는 동안 이 시간 넘게 입력이 없는 연결은 멈춘 것으로 본다. 화면을 보고 있는 클라이언트는 가만히 있어도
 * 1초에 한 번은 입력을 보내므로, 이만큼 조용하면 화면을 떠났거나 통신이 막힌 것이다.
 * 죽은 연결을 하트비트가 알아채는 데는 15~30초가 걸린다. 그동안 캐릭터가 마지막 입력대로 달리게 두지 않는다.
 */
const STALL_MS = 4000;
/** 틱이 이만큼 늦게 돌았으면 서버가 밀린 것이다. 그 틱에서는 "입력이 없었다"고 판단하지 않는다 */
const LATE_TICK_MS = 1000;

export class Room {
  world: World;
  /** 이 방에서 끝난 판 수. 페어 방은 같은 연결로 여러 판을 하므로 결과를 구분하는 데 쓴다. */
  private runs = 0;
  private conns = new Map<number, Conn>();
  private timer: NodeJS.Timeout;
  private lastActivity = Date.now();
  /** 솔로는 만들자마자 시작, 페어는 방장이 시작할 때까지 대기실 */
  private started: boolean;
  private hostPid = -1;
  /** 솔로 전용 일시정지. 페어 방에서는 절대 true 가 되지 않는다. */
  private userPaused = false;
  private lastTick = Date.now();
  private pausedAt = 0;
  /** 지금의 일시정지가 자동으로 풀리기까지의 시간 (ms) */
  private pauseLimit = 0;
  /** 이번 판에서 이미 쓴 일시정지 예산 (ms). 한 번에 적어도 PAUSE_MIN_CHARGE_MS 씩 쓴다 */
  private pauseUsed = 0;
  /** 이번 판에서 실제로 멈춰 있던 시간의 합 (ms). 기록(pausedSeconds)에 남는 것은 이것이다 */
  private pausedTotal = 0;
  /**
   * 이번 판에서 누군가 쓰러졌거나 나간 적이 있는지. 있으면 이후에 들어오는 사람은 다음 판까지 관전한다.
   * 계정이 없어서 "아까 그 사람"인지 서버가 확인할 방법이 없다. 그래서 사람을 가리지 않고 막는다:
   * 쓰러진 사람이 나갔다 들어와 새 캐릭터로 살아나거나, 체력이 줄었을 때 나갔다 들어와 가득 채우는 것을 할 수 없다.
   */
  private sealed = false;
  /**
   * 이번 판이 진행되는 동안 캐릭터를 가지고 동시에 있었던 최대 인원. 2 이상이면 함께 한 판(coop 순위표)으로 기록한다.
   * 대기실에만 있다가 나간 사람과 관전만 한 사람은 세지 않는다 (판이 시작될 때부터 센다): 혼자 한 판을 누가 구경했다고 함께 한 판이 되지 않는다.
   */
  private peak = 0;
  /**
   * 대기실에서 누군가 시작 무기를 바꿔 사람 목록을 다시 보내야 한다. 다음 틱에 한 번에 보낸다:
   * 바꾸기를 퍼부어도 사람 목록은 틱마다 한 번(초당 20번)까지만 나간다 (판이 진행될 때의 스냅샷보다 적다)
   */
  private rosterDue = false;
  closed = false;

  constructor(
    readonly mode: GameMode,
    /** 페어 방 코드. 솔로는 빈 문자열 */
    readonly code: string,
    private readonly onClose: (room: Room) => void,
    /** 끝난 판을 리더보드에 기록한다. 순위표에 들면 순위를 돌려준다. 없으면 기록하지 않는다 */
    private readonly onRun?: (report: RunReport) => RunPlacement,
    /** 방 id (16진 8자). 이어받기 키의 앞부분이라 방마다 달라야 한다 */
    readonly id: string = randomBytes(4).toString('hex'),
    /** 혼자 하는 판이 끝나 방이 닫힐 때의 결과. 끊겨 있던 사람이 돌아오면 전해 줄 수 있게 밖에서 잠시 보관한다 */
    private readonly onResult?: (key: string, over: OverMsg) => void,
    /** 이 방의 스테이지. 페어 방은 대기실에서 방장이 바꿀 수 있다 (판 도중에는 바뀌지 않는다) */
    private stageId: StageId = 'office',
  ) {
    this.world = newWorld(stageId);
    this.world.solo = mode === 'solo';
    this.started = mode === 'solo';
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (err) {
        // 한 방의 오류가 프로세스(= 모든 방)를 죽이지 않게, 그 방만 닫는다
        console.error('[error] room tick', err);
        this.kick('server_error');
      }
    }, 1000 / TICK_RATE);
  }

  get stage(): StageId {
    return this.stageId;
  }

  /** 이번 판에 캐릭터가 있는 사람 수 (쓰러진 사람과 끊겨서 자리만 지키는 사람도 센다. 관전만 하는 사람은 빼고) */
  private get playing(): number {
    let n = 0;
    for (const pid of this.conns.keys()) if (this.world.players.get(pid)?.body) n++;
    return n;
  }

  /** 코드로 참가할 수 있는 상태인지 (진행 중인 판에도 자리가 있으면 합류 가능) */
  get joinable(): boolean {
    return !this.closed && !this.world.over && this.mode === 'coop' && this.conns.size < MAX_PLAYERS_PER_ROOM;
  }

  /**
   * start: 시작 무기. index.ts 가 hello 의 번호를 허용 목록에서 찾아 넘긴다. 여기서도 한 번 더 확인하고, 목록 밖이면 기본 무기로 한다.
   * 진행 중인 판에 도중에 들어오면 고른 무기 1단계로 들어온다 (막힌 판이면 관전)
   */
  join(ws: WebSocket, sid: string, name: string, start: StarterId = DEFAULT_STARTER, char: CharacterId = DEFAULT_CHARACTER): Conn {
    if (!isStarter(start)) start = DEFAULT_STARTER;
    if (!isCharacter(char)) char = DEFAULT_CHARACTER;
    // 누군가 쓰러졌거나 나간 뒤에 들어오면 이번 판은 관전만 한다 (캐릭터 없이 시점만 움직인다).
    const p = addPlayer(this.world, name, this.started && this.sealed, start, char);
    const now = Date.now();
    const conn: Conn = {
      ws,
      sid,
      name: p.name,
      pid: p.id,
      lastSeq: -1,
      seqPhase: 0,
      joinedAt: this.world.time,
      // 비밀 값은 운영체제 CSPRNG 에서 192비트. 추측으로 남의 자리를 이어받을 수 없다
      key: `${this.id}.${randomBytes(24).toString('base64url')}`,
      away: false,
      awayUntil: 0,
      stalled: false,
      lastInput: now,
      // 들어오는 순간 남아 있는 영역도 한 번 받는다
      zoneTick: -1,
      hazSeen: new Set(),
      enc: new SnapshotEncoder(),
      still: -1,
      rerollAnswered: false,
      start,
      char,
    };
    this.conns.set(p.id, conn);
    if (this.started) this.peak = Math.max(this.peak, this.playing);
    if (this.hostPid < 0) this.hostPid = p.id;
    this.lastActivity = now;
    this.send(conn, this.welcome(conn));
    this.broadcastRoster();
    this.sendTicket(conn);
    return conn;
  }

  private welcome(conn: Conn): Extract<ServerMsg, { t: 'welcome' }> {
    return { t: 'welcome', id: conn.pid, mode: this.mode, code: this.code, tickRate: TICK_RATE, key: conn.key };
  }

  /** 자리를 바로 비운다: 스스로 나갔을 때, 쫓겨났을 때, 지켜 두던 자리의 시간이 다 됐을 때. */
  leave(conn: Conn): void {
    if (this.conns.get(conn.pid) !== conn) return;
    this.conns.delete(conn.pid);
    conn.away = false;
    this.release(conn);
    // 진행 중인 판에서 나가면, 그 뒤로 들어오는 사람은(나갔던 본인 포함) 이번 판을 관전한다
    if (this.started) this.sealed = true;
    removePlayer(this.world, conn.pid);
    if (this.conns.size === 0) return this.close();
    // 방장이 나가면 다음 사람이 이어받는다 (대기실이 영영 시작되지 않는 일을 막는다)
    if (conn.pid === this.hostPid) this.pickHost();
    this.broadcastRoster();
  }

  /** 새 방장: 접속해 있는 사람 중 가장 먼저 들어온 사람. 모두 자리를 비웠으면 가장 먼저 들어온 자리 */
  private pickHost(): void {
    const members = [...this.conns.values()];
    this.hostPid = (members.find((c) => !c.away) ?? members[0])?.pid ?? -1;
  }

  /**
   * 연결이 닫혔다. hold 가 true 면(스스로 나간 것이 아니라 끊긴 것) 자리를 잠시 지켜 둔다.
   * 지켜 두었으면 true 를 돌려주고, 그 자리가 풀릴 때 onFree 를 한 번 부른다.
   *
   * 자리를 지키는 동안 캐릭터는 월드에 그대로 서 있다: 페어 판에서는 계속 맞는다 (끊는 것으로 피해를 피할 수 없다).
   * 혼자 하는 판은 일시정지와 같은 방식, 같은 예산으로 월드를 멈춘다 (일시정지로 할 수 없는 일은 끊어서도 할 수 없다).
   */
  disconnect(conn: Conn, ws: WebSocket, hold: boolean, onFree?: () => void): boolean {
    // 다른 연결이 이미 이 자리를 이어받았다: 옛 연결이 닫히는 것은 자리와 상관없다
    if (conn.ws !== ws) return false;
    if (!hold || this.closed || this.conns.get(conn.pid) !== conn) {
      this.leave(conn);
      return false;
    }
    const now = Date.now();
    conn.away = true;
    // 대기실에서는 잃을 것이 없으므로 대기실이 닫힐 때까지 넉넉히 기다린다 (초대 링크를 보내러 다른 앱에 다녀오는 동안)
    conn.awayUntil = now + (this.started ? SEAT_HOLD_MS : LOBBY_IDLE_MS);
    conn.stalled = false;
    this.freshView(conn); // 돌아오면 어차피 처음부터 보낸다: 기다리는 동안 장부를 들고 있지 않는다
    conn.onFree = onFree;
    setInput(this.world, conn.pid, 0, 0);
    if (this.started) {
      // 나간 것과 똑같이 이번 판을 막는다: 끊긴 사람이 새 접속으로 들어와 새 캐릭터를 받을 수 없다
      this.sealed = true;
      if (this.mode === 'solo') {
        this.autoPause();
        // 멈춰 있는 동안에는 자리를 지켜도 드는 것이 없다: 일시정지가 끝날 때까지 기다려 준다
        if (this.userPaused) conn.awayUntil = Math.max(conn.awayUntil, this.pausedAt + this.pauseLimit);
      }
    }
    this.broadcastRoster();
    return true;
  }

  /**
   * 끊긴 자리를 새 연결이 이어받는다. 열쇠가 맞는 자리가 없으면 null (자리가 없는 것과 열쇠가 틀린 것을 구분해 주지 않는다).
   * 서버가 끊긴 줄 아직 모르는 옛 연결이 남아 있으면 그것을 닫는다: 한 자리는 한 연결만 쓴다.
   * 돌려받는 것은 서버에 있던 상태 그대로다. 클라이언트가 실어 보내는 상태는 없다.
   */
  resume(key: string, ws: WebSocket): Conn | null {
    if (this.closed) return null;
    let conn: Conn | null = null;
    for (const c of this.conns.values()) if (safeEqual(c.key, key)) conn = c;
    if (!conn) return null;
    const now = Date.now();
    const old = conn.ws;
    // 먼저 바꿔 둔다: 옛 연결의 close 가 뒤늦게 와도 disconnect 가 이 자리를 건드리지 않는다
    conn.ws = ws;
    if (old !== ws && old.readyState === old.OPEN) {
      old.close(4009, 'replaced');
      setTimeout(() => old.terminate(), 1000).unref?.();
    }
    conn.away = false;
    conn.stalled = false;
    conn.lastSeq = -1; // 새 연결의 입력 번호는 처음부터 다시 센다
    conn.seqPhase = 0;
    conn.lastInput = now;
    // 새 연결은 아무것도 받지 못했다: 화면 전체를 처음부터, 아직 남아 있는 영역과 예고 공격도 (남은 시간으로) 한 번 다시 보낸다
    this.freshView(conn);
    conn.still = -1;
    conn.zoneTick = -1;
    this.release(conn);
    this.lastActivity = now;
    this.send(conn, { ...this.welcome(conn), resumed: true });
    // 끝난 판의 결과를 못 받았을 수 있다. 이미 본 결과면 클라이언트가 (판 번호로) 걸러 낸다
    if (!this.started && conn.lastOver) this.send(conn, conn.lastOver);
    this.broadcastRoster();
    if (this.started) {
      const p = this.world.players.get(conn.pid);
      // 보던 상자 창은 새 화면에 없다: 닫는다. 그 뒤에 기다리던 선택지는 바로 아래에서 보내므로, 닫으면서 생긴 알림은 여기서 치운다
      if (closeChest(this.world, conn.pid)) this.world.events = this.world.events.filter((ev) => !(ev.type === 'offers' && ev.pid === conn!.pid));
      if (p?.offers) this.sendOffers(conn, p);
      this.sendTicket(conn);
      // 멈춰 있는 동안에는 틱이 스냅샷을 보내지 않으므로 지금 상태를 한 장 보낸다
      this.sendSnapshot(conn);
      if (this.mode === 'solo') {
        const left = this.userPaused ? Math.max(0, this.pausedAt + this.pauseLimit - now) : 0;
        this.send(conn, { t: 'pause', on: this.userPaused, max: Math.floor(left / 1000) });
      }
    }
    return conn;
  }

  /**
   * 다음 스냅샷은 처음부터 전부 보낸다: 장부와, 이미 보낸 예고 공격의 목록을 함께 비운다.
   * 장부가 스스로 처음부터 보내는 때(쓰러짐, 일어남, 시점이 멀리 옮겨 감: codec.ts)에는 목록을 비우지 않는다: 그때 화면은 받아 둔 구역을 잊지 않는다
   * (화면이 잊는 것은 새 연결·새 판의 welcome 을 받았을 때뿐이다: main.ts 의 renderer.reset)
   */
  private freshView(conn: Conn): void {
    conn.enc.reset();
    conn.hazSeen.clear();
  }

  /** 열려 있는 티켓이 있으면 도중에 온 사람에게 알린다 (이어받기, 도중 합류) */
  private sendTicket(conn: Conn): void {
    const msg = this.started ? ticketNow(this.world) : null;
    if (msg) this.send(conn, msg);
  }

  /** 입력(이동·선택)을 받았다. 멈춘 것으로 봤던 연결이면 다시 돌아온 것이다. */
  private active(conn: Conn, now: number): void {
    conn.lastInput = now;
    if (!conn.stalled) return;
    conn.stalled = false;
    this.broadcastRoster();
  }

  private release(conn: Conn): void {
    const free = conn.onFree;
    conn.onFree = undefined;
    free?.();
  }

  /** 혼자 하는 판에서 플레이어가 자리에 없을 때(끊김·멈춤) 서버가 스스로 멈춘다. 쓰는 것은 같은 일시정지 예산이다. */
  private autoPause(): void {
    if (this.mode !== 'solo' || !this.started || this.world.over || this.userPaused || this.pauseLeft() < 1000) return;
    this.setPaused(true);
  }

  /** 틱마다: 지켜 두던 자리의 시간이 다 됐는지, 입력이 멈춘 연결이 있는지 살핀다. */
  private sweep(now: number): void {
    // 서버가 밀려서 틱이 늦게 돌았다면, 그동안 온 입력이 아직 읽히지 않았을 뿐이다. 모두 방금 입력한 것으로 친다
    const late = now - this.lastTick > LATE_TICK_MS;
    this.lastTick = now;
    let changed = false;
    for (const conn of [...this.conns.values()]) {
      if (conn.away) {
        if (now >= conn.awayUntil) {
          this.leave(conn);
          if (this.closed) return;
        }
      } else if (late) {
        conn.lastInput = now;
      } else if (this.started && !this.userPaused && !conn.stalled && now - conn.lastInput > STALL_MS) {
        conn.stalled = true;
        // 캐릭터가 마지막 입력대로 계속 달리지 않게 세운다
        setInput(this.world, conn.pid, 0, 0);
        changed = true;
        this.autoPause();
      }
    }
    if (changed) this.broadcastRoster();
  }

  onInput(conn: Conn, seq: number, dx: number, dy: number): boolean {
    // 시퀀스는 단조 증가해야 한다 (리플레이/순서 조작 방지)
    if (seq <= conn.lastSeq) return false;
    conn.lastSeq = seq;
    const now = Date.now();
    // 직전 틱에서 얼마나 지나서 도착했는지 (서버 시계). 입력은 도착한 때부터 적용하고, 같은 값을 스냅샷에 실어
    // 화면이 내 캐릭터를 앞서 그릴 거리를 한 틱보다 곱게 맞추게 한다
    conn.seqPhase = Math.max(0, Math.min(255, Math.floor(((now - this.lastTick) * TICK_RATE * 256) / 1000)));
    // 대기실에서는 입력이 "활동"이 아니다 (입력만 보내며 대기실을 끝없이 붙잡아 두지 못하게)
    if (this.started) this.lastActivity = now;
    this.active(conn, now);
    setInput(this.world, conn.pid, dx, dy, conn.seqPhase / 256);
    return true;
  }

  onPick(conn: Conn, choice: number): boolean {
    // 선택 시간이 끝나 서버가 대신 고른 직후에 도착한 클릭: 아무것도 바꾸지 않고 조용히 넘긴다 (위반이 아니다).
    // 상자 창 뒤에서 기다리는 선택지는 아직 보여 주지 않은 것이라, 그때 온 클릭도 이것을 보고 누른 것이 아니다.
    // 선택 대기 중에 범위를 벗어난 번호를 보내는 것은 여전히 위반이다.
    const p = this.world.players.get(conn.pid);
    if (!p?.offers || p.opening > 0) return true;
    const now = Date.now();
    if (this.started) this.lastActivity = now;
    this.active(conn, now);
    const ok = pickOffer(this.world, conn.pid, choice);
    // 일시정지 중에는 틱이 돌지 않으므로 연속 레벨업의 다음 선택지를 여기서 바로 보낸다
    if (ok && this.userPaused) this.flushEvents();
    return ok;
  }

  /**
   * 보물상자 창을 다 봤다 (혼자 하는 판): 멈춰 둔 월드를 이어 간다. 열린 창이 없을 때 온 것(늦게 왔거나, 두 번 왔거나, 함께 하는 판)과
   * 지금 열린 상자의 것이 아닌 것(no 가 다르다: 앞 상자를 닫으며 보낸 것이 늦게 왔다)은 조용히 넘긴다: 위반이 아니고, 방치된 방을 붙잡아 두는 '활동'으로도 세지 않는다
   */
  onOpened(conn: Conn, no: number): void {
    if (this.conns.get(conn.pid) !== conn || this.world.players.get(conn.pid)?.chestNo !== no || !closeChest(this.world, conn.pid)) return;
    const now = Date.now();
    if (this.started) this.lastActivity = now;
    this.active(conn, now);
    // 일시정지 중에는 틱이 돌지 않으므로, 창 뒤에서 기다리던 선택지를 여기서 바로 보낸다
    if (this.userPaused) this.flushEvents();
  }

  /**
   * 레벨업·결정의 선택지 새로고침. level 은 화면이 새로고침하려는 창의 열쇠다 (레벨업은 레벨, 결정은 ADR_KEY + 번호: adr.ts 의 offerKey).
   * 선택 중이 아니거나, 다른 창의 선택지를 보고 보낸 것이거나(시간이 끝나 서버가 대신 고르고 다음 레벨업으로 넘어간 뒤에 도착),
   * 횟수를 다 썼거나, 새로 나올 것이 없으면 아무것도 바꾸지 않는다 (위반이 아니다: 늦게 도착하거나 두 번 누른 것일 수 있다).
   * 그때도 선택 중이면 지금 선택지를 다시 보내서 화면이 새 카드를 기다리며 멈춰 있지 않게 한다 (같은 선택지에는 한 번만).
   * 남은 횟수와 새 선택지는 모두 서버가 정한다
   */
  onReroll(conn: Conn, level: number): void {
    const p = this.world.players.get(conn.pid);
    if (!p?.offers || p.opening > 0) return;
    const now = Date.now();
    if (this.started) this.lastActivity = now;
    this.active(conn, now);
    if (level !== offerKey(p) || !canReroll(p) || !rerollOffers(this.world, conn.pid)) {
      // 같은 선택지에는 한 번만 답한다 (공식 화면은 답을 받으면 버튼을 끄므로 두 번 보내지 않는다)
      if (conn.rerollAnswered) return;
      this.sendOffers(conn, p);
      conn.rerollAnswered = true;
      return;
    }
    // 새 선택지는 이벤트로 보낸다. 일시정지 중에는 틱이 돌지 않으므로 여기서 바로 보낸다
    if (this.userPaused) this.flushEvents();
  }

  /** 지금 떠 있는 레벨업 선택지나 결정의 카드를 보낸다 (남은 선택 시간, 새로고침 남은 수와 함께) */
  private sendOffers(conn: Conn, p: Player): void {
    conn.rerollAnswered = false;
    const rest = { timeout: Math.max(1, Math.ceil(OFFER_TIMEOUT - p.offerTimer)), rerolls: p.rerolls, rerollable: canReroll(p) };
    if (p.offerKind === 'adr') this.send(conn, { t: 'adr', n: p.adrNo, choices: p.adrOffers, key: offerKey(p), ...rest });
    else this.send(conn, { t: 'levelup', offers: offersOf(p), level: p.level, ...rest });
  }

  /**
   * 지금 시작할 수 있는 사람. 보통은 방장이고, 방장의 연결이 끊겨 있는 동안에는 접속해 있는 사람 중 가장 먼저 들어온 사람이다
   * (방장이 돌아오지 않아도 대기실이 멈춰 있지 않게). 방장이 돌아오면 다시 방장이 시작한다.
   */
  private get starter(): number {
    const host = this.conns.get(this.hostPid);
    if (host && !host.away) return this.hostPid;
    for (const c of this.conns.values()) if (!c.away) return c.pid;
    return this.hostPid;
  }

  /** 대기실 → 게임 시작. 방장만 가능. 그 외의 요청은 조용히 무시한다. */
  onStart(conn: Conn): void {
    if (this.started || this.closed || conn.pid !== this.starter) return;
    // 연결이 끊겨 자리만 지키던 사람은 빼고 시작한다: 서 있기만 하는 캐릭터를 판에 넣지 않는다.
    // (아직 시작 전이라 판이 막히지 않는다. 돌아오면 방 코드로 다시 들어와 함께 할 수 있다)
    for (const c of [...this.conns.values()]) if (c.away) this.leave(c);
    this.started = true;
    this.peak = this.playing;
    const now = Date.now();
    this.lastActivity = now;
    for (const c of this.conns.values()) {
      // 이제부터 입력이 오기 시작한다. 대기실에서 조용했던 시간을 "멈춤"으로 세지 않는다
      c.lastInput = now;
      c.lastOver = undefined;
    }
    this.broadcastRoster();
  }

  /**
   * 대기실에서 시작 무기를 바꾼다 (choice: 허용 목록의 번호. 형식은 index.ts 가 이미 확인했다).
   * 판이 시작된 뒤에 온 것은 조용히 무시한다 (판 도중에는 바꿀 수 없다. 시작 직전에 누른 것이 늦게 도착할 수 있어 위반으로 보지 않는다).
   * 바꾸기는 "활동"이 아니다: 바꾸기만 보내며 대기실을 끝없이 붙잡아 두지 못하게 (대기실의 입력과 같은 규칙).
   * 값이 바뀔 때만, 다음 틱에 사람 목록을 한 번 보낸다
   */
  onStarter(conn: Conn, choice: number): void {
    if (this.started || this.closed || this.conns.get(conn.pid) !== conn) return;
    const start = starterAt(choice);
    if (!start || start === conn.start) return;
    if (!setStarter(this.world, conn.pid, start)) return;
    conn.start = start;
    this.rosterDue = true;
  }

  /** 대기실에서 캐릭터를 바꾼다 (choice: CHARACTER_IDS 의 번호). 규칙은 onStarter 와 같다 */
  onChar(conn: Conn, choice: number): void {
    if (this.started || this.closed || this.conns.get(conn.pid) !== conn) return;
    const char = characterAt(choice);
    if (!char || char === conn.char) return;
    if (!setCharacter(this.world, conn.pid, char)) return;
    conn.char = char;
    this.rosterDue = true;
  }

  /**
   * 대기실에서 스테이지를 바꾼다 (choice: STAGE_IDS 의 번호. 형식은 index.ts 가 이미 확인했다). 방장만 바꿀 수 있다.
   * 방장이 아니거나 판이 시작된 뒤에 온 것은 조용히 무시한다 (방장이 막 바뀌었거나 시작 직전에 누른 것이 늦게 도착할 수 있다).
   * 시작 무기 바꾸기와 같이 "활동"으로 세지 않고, 바뀔 때만 다음 틱에 사람 목록을 한 번 보낸다.
   * 아직 아무도 움직이지 않은 대기실의 월드라 스테이지만 바꿔 끼우면 된다 (적은 판이 시작돼야 나온다)
   */
  onStage(conn: Conn, choice: number): void {
    if (this.started || this.closed || this.conns.get(conn.pid) !== conn || conn.pid !== this.starter) return;
    const stage = stageAt(choice);
    if (!stage || stage === this.stageId) return;
    this.stageId = stage;
    this.world.stage = stage;
    this.rosterDue = true;
  }

  /**
   * 일시정지. 혼자 하는 방에서만 월드를 멈춘다.
   * 페어 방에서는 한 사람이 다른 사람의 게임을 멈출 수 없어야 하므로 항상 거부하고, 그 사실을 알려준다.
   */
  onPause(conn: Conn, on: boolean): void {
    if (this.closed || !this.started || this.world.over) return;
    // 페어 방이거나, 이번 판의 일시정지 시간을 다 썼으면 거부한다
    if (this.mode !== 'solo' || (on && !this.userPaused && this.pauseLeft() < 1000)) {
      if (on) this.send(conn, { t: 'pause', on: false, max: 0 });
      return;
    }
    this.setPaused(on);
  }

  /** 지금 일시정지하면 멈춰 있을 수 있는 시간 (ms): 한 번의 상한과 남은 예산 중 작은 쪽 */
  private pauseLeft(): number {
    return Math.max(0, Math.min(MAX_PAUSE_MS, PAUSE_BUDGET_MS - this.pauseUsed));
  }

  /**
   * 일시정지를 켜고 끈다. 스스로 멈춤(메뉴·화면을 떠남)과 서버가 멈춤(연결이 끊김·입력이 멈춤), 시간이 다 돼 풀림이
   * 모두 이 길을 지나므로, 예산을 쓰는 규칙(한 번에 적어도 PAUSE_MIN_CHARGE_MS)도 모두 같다.
   */
  private setPaused(on: boolean): void {
    if (on === this.userPaused) return;
    const now = Date.now();
    const max = on ? this.pauseLeft() : 0;
    if (!on) {
      const held = now - this.pausedAt;
      this.pausedTotal += held;
      // 예산을 넘겨 빼지 않는다 (남은 예산이 0 아래로 가지 않게)
      this.pauseUsed = Math.min(PAUSE_BUDGET_MS, this.pauseUsed + Math.max(held, PAUSE_MIN_CHARGE_MS));
    }
    this.userPaused = on;
    // pausedAt 에는 "언제까지 멈출 수 있는지"를 계산할 수 있게 시작 시각을 둔다
    if (on) this.pausedAt = now;
    this.pauseLimit = max;
    // 재개 직후 방치 타이머가 바로 터지지 않게 한다
    this.lastActivity = now;
    for (const conn of this.conns.values()) {
      // 멈춰 있던 동안 조용했던 것을 "입력이 멈춘 연결"로 세지 않는다
      if (!on) conn.lastInput = now;
      // 멈출 때와 다시 이어 갈 때는 처음부터 다시 보낸다 (이어지지 않는 때마다 화면 전체를 한 번 맞춘다)
      this.freshView(conn);
      conn.still = -1;
      // 멈춘 순간의 마지막 상태를 paused 표시와 함께 한 번 보내 화면이 정확히 그 자리에서 멈추게 한다
      if (on) this.sendSnapshot(conn);
      this.send(conn, { t: 'pause', on, max: Math.floor(max / 1000) });
    }
  }

  private tick(): void {
    if (this.closed) return;
    const now = Date.now();
    this.sweep(now);
    // 마지막 자리가 비워져 방이 닫혔을 수 있다
    if (this.closed) return;
    if (this.rosterDue) this.broadcastRoster();
    if (!this.started) {
      if (now - this.lastActivity > LOBBY_IDLE_MS) this.kick('lobby_idle');
      return;
    }
    if (this.userPaused) {
      // 멈춘 동안에는 시뮬레이션도 스냅샷 전송도 하지 않는다 (서버 CPU·전송량 0). 너무 오래 멈춰 두면 자동 재개.
      if (now - this.pausedAt <= this.pauseLimit) return;
      this.setPaused(false);
    }
    if (now - this.lastActivity > ROOM_IDLE_MS) return this.kick('idle');

    step(this.world, DT);
    if (!this.sealed) for (const p of this.world.players.values()) if (!p.alive) this.sealed = true;
    // 모두 레벨업을 고르는 동안에는 월드가 멈춰 있어 스냅샷이 모두 같다. 멈춘 장면을 한 번 보낸 뒤에는 STILL_TICKS 마다 한 장만 보낸다
    // (새 선택지가 나온 틱에는 바로 보낸다: 고른 것이 강화 칸에 곧바로 보이게)
    const still = !this.world.stepped && this.world.events.length === 0;
    if (this.flushEvents()) return;
    // 이 고리 안에서는 월드가 바뀌지 않는다: 줄을 한 번만 만들어 사람마다 나눠 쓴다
    let rows: SnapshotRows | undefined;
    for (const conn of this.conns.values()) {
      if (still && conn.still >= 0 && ++conn.still < STILL_TICKS) continue;
      this.sendSnapshot(conn, (rows ??= snapshotRows(this.world)));
    }
  }

  /** 시뮬레이션이 쌓아둔 이벤트를 전달한다. 게임이 끝났으면 true. */
  private flushEvents(): boolean {
    for (const ev of this.world.events.splice(0)) {
      if (ev.type === 'offers') {
        const conn = this.conns.get(ev.pid);
        const p = this.world.players.get(ev.pid);
        // 보물상자 창을 보는 동안 뜬 것은 창이 닫힐 때 보낸다 (sim.ts 의 closeChest 가 다시 알려 준다)
        if (conn && p?.offers && p.opening <= 0) this.sendOffers(conn, p);
      } else if (ev.type === 'ticket') {
        // 티켓: 방의 모두가 함께 하는 일이다. 드물게 간다 (생겼을 때, 한 칸 찰 때마다, 끝났을 때)
        for (const conn of this.conns.values()) this.send(conn, ev.msg);
      } else if (ev.type === 'chest') {
        // 보물상자: 연 사람에게만 무엇이 올랐는지 알려 준다 (끊겨 있으면 다음 스냅샷의 강화 단계로 알 수 있다)
        const conn = this.conns.get(ev.pid);
        if (conn) this.send(conn, { t: 'chest', no: ev.no, items: ev.items, levels: ev.levels, pay: ev.pay, heal: ev.heal });
        // 진화는 동료들에게도 알린다 (드물고 큰 일이다. 스냅샷에는 남의 강화가 실리지 않아 화면이 스스로 알 수 없다)
        for (const id of ev.items) if (isWeapon(id) && evolutionOf(id)) for (const c of this.conns.values()) if (c !== conn) this.send(c, { t: 'evolved', by: ev.pid, id });
      } else if (ev.type === 'magnet') {
        // 자석: 방의 모두에게 누가 주웠는지 알린다 (함께 하는 판에서는 동료 근처의 경험치도 주운 사람에게 날아가므로, 왜 그런지 알 수 있게).
        // 화면의 알림용이다: 끌어당기는 것은 서버가 하고, 끊겨 있으면 보내지 않는다 (send 가 열린 연결에만 보낸다)
        for (const conn of this.conns.values()) this.send(conn, { t: 'magnet', by: ev.pid, gems: ev.gems });
      } else if (ev.type === 'refill') {
        // 강화를 모두 마친 뒤의 레벨업이나 보물상자로 야근 수당을 받고 체력이 가득 찬 사람에게만 (화면의 알림용. 체력은 스냅샷이 보낸다)
        const conn = this.conns.get(ev.pid);
        const { hp, overtimePay, chest } = ev;
        if (conn) this.send(conn, { t: 'refill', hp, ...(overtimePay !== undefined ? { overtimePay } : {}), ...(chest !== undefined ? { chest } : {}) });
      } else if (ev.type === 'over') {
        this.finish();
        return true;
      }
    }
    return false;
  }

  /** rows: 여러 사람에게 같은 순간의 것을 보낼 때 나눠 쓰는 줄들 (sim.ts 의 snapshotRows) */
  private sendSnapshot(conn: Conn, rows?: SnapshotRows): void {
    if (conn.ws.bufferedAmount > MAX_BUFFERED) return;
    if (conn.ws.readyState !== conn.ws.OPEN) return;
    const snap = buildSnapshot(this.world, conn.pid, conn.zoneTick, conn.hazSeen, rows);
    if (!snap) return;
    if (this.userPaused) snap.paused = true;
    snap.ack = Math.max(0, conn.lastSeq);
    snap.ackPhase = conn.seqPhase;
    // 스냅샷만 이진 프레임으로, 앞에 보낸 것과 달라진 것만 보낸다. 나머지 메시지는 드물어서 JSON 그대로.
    // 여기까지 왔으면 꼭 보낸다: 장부(enc)에 담고 보내지 않으면 받는 쪽과 어긋난다
    conn.ws.send(conn.enc.encode(snap), { binary: true });
    conn.zoneTick = this.world.tick;
    for (const d of snap.d) conn.hazSeen.add(d[0]);
    // 월드에서 없어진 구역은 다시 보낼 일이 없다
    if (conn.hazSeen.size > this.world.hazards.length) {
      const live = new Set(this.world.hazards.map((h) => h.id));
      for (const id of conn.hazSeen) if (!live.has(id)) conn.hazSeen.delete(id);
    }
    conn.still = snap.paused ? 0 : -1;
  }

  private kick(reason: string): void {
    for (const c of this.conns.values()) c.ws.close(4008, reason);
    this.close();
  }

  /**
   * 서버가 끝난다 (배포·재시작). 하던 판이면 이 순간까지로 판을 끝내 평소와 같은 길(finish)로 기록하고 결과를 보낸 뒤 방을 닫는다.
   * 값은 모두 서버의 것이고, 누가 기록에 오르는지도 평소의 규칙 그대로다: 30초 미만·관전만 한 사람·도중 합류자는 오르지 않는다.
   * 연결이 끊겨 자리만 지키던 사람은 오른다 (돌아올 수 있었는데 서버가 먼저 끝났다. 함께 하는 판이 끝날 때와 같다).
   * 멈춰 둔 판과 선택창이 떠 있는 판은 멈춘 그 순간까지다. 대기실은 닫기만 한다.
   * keeps: 기록이 다시 시작한 뒤에도 남는지 (저장소가 없는 서버면 false: 순위를 말하지 않는다). 하던 판이었으면 true 를 돌려준다
   */
  shutdown(keeps: boolean): boolean {
    if (this.closed) return false;
    const running = this.started && !this.world.over;
    if (running) {
      try {
        // 멈춰 둔 채로 끝난다: 지금의 일시정지도 멈춰 있던 시간(pausedSeconds)에 넣는다
        if (this.userPaused) this.pausedTotal += Date.now() - this.pausedAt;
        this.finish({ keeps });
      } catch (err) {
        // 한 방의 오류로 다른 방의 기록까지 잃지 않게
        console.error('[error] room shutdown', err);
      }
    }
    for (const c of this.conns.values()) c.ws.close(CLOSE_RESTART, RESTART_REASON);
    this.close();
    return running;
  }

  /**
   * 끝난 판을 리더보드에 올린다. 기록은 서버가 직접 만든다 (클라이언트가 내는 값은 없다).
   * 이름이 오르는 것은 처음부터 함께 해서 끝까지 남은 사람뿐이다: 도중에 들어온 사람이나 관전자는 빠진다.
   * 관전으로 들어온 사람(몸이 없다)은 판이 시작된 직후에 들어왔더라도 빠진다: 한 번도 플레이하지 않았다.
   * 쓰러진 뒤 관전한 사람은 몸(묘비)이 있으므로 그대로 오른다.
   */
  private report(endedAt: number): { board: BoardId; rank: RunPlacement; crew: Set<Conn> } | null {
    if (!this.onRun) return null;
    const crew = [...this.conns.values()].filter((c) => c.joinedAt <= CREW_GRACE_SECONDS && this.world.players.get(c.pid)?.body === true);
    const board: BoardId = boardFor(this.peak >= 2 ? 'coop' : 'solo', this.stageId);
    // 처음부터 있던 사람이 아무도 남지 않았으면 기록하지 않는다 (남은 사람은 모두 도중 합류)
    if (crew.length === 0) return { board, rank: null, crew: new Set() };
    const players = crew.map((c) => this.world.players.get(c.pid)!);
    try {
      const rank = this.onRun({
        id: randomUUID(),
        board,
        names: players.map((p) => p.name),
        // 개인별 처치 수 = 기여도. 리더보드가 이 값이 큰 순서로 이름을 적는다
        killsBy: players.map((p) => p.kills),
        // 판이 끝날 때 가진 무기·패시브. 쓰러진 뒤에는 경험치를 얻지 못하므로 쓰러질 때의 것이다
        // (쓰러지기 전에 뜬 선택지를 쓰러진 뒤에 고르면 그 하나는 들어간다)
        itemsBy: players.map((p) => upgradesOf(p.up)),
        // 사람별 시작 무기 (이름과 같은 순서. 리더보드가 처치 수로 정렬할 때 함께 움직인다)
        startsBy: players.map((p) => p.start),
        // 사람별 캐릭터 (이름과 같은 순서)
        charsBy: players.map((p) => p.char),
        // 사람별 결정(고른 순서)과, 전면 장애를 이긴 판인지. 보여 주기만 하고 순위에는 쓰지 않는다
        adrsBy: players.map((p) => [...p.adr]),
        ...(this.world.won ? { sev1: true as const } : {}),
        // 사람별 아이템 통계용 횟수 (선택지에 나온 것·고른 것·자동 선택·보물상자). 리더보드에는 남지 않는다
        tallies: players.map((p) => p.tally),
        time: Math.floor(this.world.time),
        kills: players.reduce((sum, p) => sum + p.kills, 0),
        level: Math.max(...players.map((p) => p.level)),
        // 실제로 멈춰 있던 시간 (예산에서 뺀 최소 몫이 아니라)
        pausedSeconds: Math.round(this.pausedTotal / 1000),
        endedAt,
      });
      return { board, rank, crew: new Set(crew) };
    } catch (err) {
      console.error('[error] leaderboard record', err);
      return null;
    }
  }

  /** restart: 판이 스스로 끝난 것이 아니라 서버가 끝나서 여기까지로 끝낸다 (shutdown). 방을 닫는 것은 부른 쪽이 한다 */
  private finish(restart?: { keeps: boolean }): void {
    const endedAt = Date.now();
    this.runs++;
    const ranked = this.report(endedAt);
    for (const conn of this.conns.values()) {
      const p = this.world.players.get(conn.pid);
      if (!p) continue;
      // 결과는 서버가 계산하고 서버가 서명한다. 리더보드는 이 서명이 있는 결과만 받는다.
      const result: RunResult = {
        sid: conn.sid,
        run: this.runs,
        name: p.name,
        // 도중에 들어온 사람에게 판 전체의 시간을 서명해 주지 않는다: 본인이 함께 한 시간만.
        // 순위표에 처음부터 함께 한 사람으로 오르면(시작 직후에 들어왔다) 순위표와 같은 시간을 준다: 30분을 버티고 1위인데 29:58 로 실패처럼 보이지 않게
        time: Math.floor(ranked?.crew.has(conn) ? this.world.time : Math.max(0, this.world.time - conn.joinedAt)),
        kills: p.kills,
        level: p.level,
        endedAt,
      };
      const over: OverMsg = { t: 'over', result, sig: sign(JSON.stringify(result)), stage: this.stageId };
      if (restart) over.restart = true;
      // 도중에 들어온 사람의 time 은 본인이 함께 한 시간뿐이라, 이 판이 30분을 버텼는지는 따로 알려 준다
      if (this.world.time >= STAGE_TIME) over.cleared = true;
      // 전면 장애를 쓰러뜨리고 30:00 을 맞았다 (finale.ts 의 endWon)
      if (this.world.won) over.won = true;
      // 장애 회고: 서명하지 않고 순위에도 쓰지 않는다 (report.ts)
      const report = p.body ? postmortemOf(this.world, p) : undefined;
      if (report) over.report = report;
      // 관전만 했다는 것은 순위와 상관없이 언제나 알려 준다 (화면이 0마리짜리 기록을 공유하게 두지 않는다)
      if (!p.body) over.unranked = 'watched';
      // 메모리에만 있는 기록은 곧 사라진다: 순위에 올랐다고 말하지 않는다
      else if (ranked && restart?.keeps !== false) {
        const named = ranked.crew.has(conn);
        // 순위가 없으면 이유를 알려준다 (화면이 "순위표 밖"이라고 잘못 말하지 않게)
        if (named && typeof ranked.rank === 'number') over.place = { board: ranked.board, rank: ranked.rank };
        else if (this.world.time < LEADERBOARD_MIN_SECONDS) over.unranked = 'short';
        else if (!named) over.unranked = 'late';
        else over.unranked = ranked.rank === 'pending' || ranked.rank === 'notBest' ? ranked.rank : 'outside';
      }
      // 지금 통신이 막혀 있는 사람도 있을 수 있다(서버는 아직 모른다). 돌아오면 다시 전해 줄 수 있게 남겨 둔다
      conn.lastOver = over;
      this.send(conn, over);
      if (restart) continue;
      if (this.mode === 'solo') {
        this.onResult?.(conn.key, over);
        conn.ws.close(1000, 'over');
      }
    }
    if (restart) return;
    if (this.mode === 'solo') return this.close();
    this.resetToLobby();
  }

  /** 페어 방은 판이 끝나도 닫지 않는다. 같은 코드·같은 사람들로 대기실에 돌아가 방장이 다시 시작할 수 있다. */
  private resetToLobby(): void {
    const members = [...this.conns.values()];
    const host = this.conns.get(this.hostPid) ?? members[0];
    // 스테이지는 다음 판에도 그대로 (대기실에서 방장이 다시 바꿀 수 있다)
    this.world = newWorld(this.stageId);
    this.started = false;
    this.sealed = false;
    this.pauseUsed = 0;
    this.pausedTotal = 0;
    this.peak = 0;
    const now = Date.now();
    this.lastActivity = now;
    this.conns.clear();
    for (const conn of members) {
      // 고른 시작 무기는 다음 판에도 그대로 (대기실에서 다시 바꿀 수 있다)
      conn.pid = addPlayer(this.world, conn.name, false, conn.start, conn.char).id;
      conn.joinedAt = 0;
      conn.stalled = false;
      conn.lastInput = now;
      conn.zoneTick = -1; // 새 월드는 틱이 0 부터 다시 센다
      this.freshView(conn); // id 도 처음부터 다시 센다
      conn.still = -1;
      // 판 도중에 끊긴 사람은 2분만 기다리기로 했었다. 이제 대기실이니 대기실 기준(닫힐 때까지)으로 기다린다
      if (conn.away) conn.awayUntil = Math.max(conn.awayUntil, now + LOBBY_IDLE_MS);
      this.conns.set(conn.pid, conn);
    }
    this.hostPid = host?.pid ?? -1;
    // 새 월드에서 플레이어 id 가 바뀌므로 다시 알려준다 (자리를 비운 사람은 돌아올 때 받는다)
    for (const conn of members) this.send(conn, this.welcome(conn));
    this.broadcastRoster();
  }

  private broadcastRoster(): void {
    this.rosterDue = false;
    const players: RosterPlayer[] = [...this.world.players.values()].map((p) => {
      const c = this.conns.get(p.id);
      return { id: p.id, name: p.name, start: p.start, char: p.char, ...(c?.away ? { away: true } : c?.stalled ? { idle: true } : {}) };
    });
    const host = this.starter;
    for (const c of this.conns.values()) this.send(c, { t: 'roster', players, host, started: this.started, stage: this.stageId });
  }

  private send(conn: Conn, msg: ServerMsg): void {
    if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(msg));
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    // 지켜 두던 자리들도 함께 풀린다
    for (const conn of this.conns.values()) this.release(conn);
    this.onClose(this);
  }
}

const roomIdOf = (key: string): string => key.slice(0, Math.max(0, key.indexOf('.')));

/** 방 코드는 CSPRNG 로 만든다. 추측으로 남의 방에 들어오려면 약 10억 가지 중 하나를 맞혀야 한다. */
function randomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LEN; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}

/** 혼자 하는 판이 끝난 뒤에도 그 결과를 이만큼 보관한다 (끊겨 있던 사람이 돌아와 결과를 볼 수 있게) */
const RESULT_KEEP_MS = SEAT_HOLD_SECONDS * 1000;
const MAX_KEPT_RESULTS = 256;

export class RoomManager {
  private rooms = new Set<Room>();
  private byCode = new Map<string, Room>();
  private byId = new Map<string, Room>();
  /** 방 id → 방금 닫힌 혼자 하는 판의 결과 (이어받기 키가 맞는 사람에게만 준다) */
  private results = new Map<string, { key: string; over: OverMsg; until: number }>();

  /** onRun: 끝난 판을 리더보드에 기록하는 함수 (없으면 기록하지 않는다) */
  constructor(private readonly onRun?: (report: RunReport) => RunPlacement) {}

  get count(): number {
    return this.rooms.size;
  }

  /** 새 방. 솔로는 코드 없이, 페어는 겹치지 않는 코드를 붙여서 만든다. 서버가 가득 찼으면 null. */
  create(mode: GameMode, stage: StageId = 'office'): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let code = '';
    if (mode === 'coop') {
      do code = randomCode();
      while (this.byCode.has(code));
    }
    let id: string;
    do id = randomBytes(4).toString('hex');
    while (this.byId.has(id));
    const room = new Room(
      mode,
      code,
      (r) => {
        this.rooms.delete(r);
        this.byId.delete(r.id);
        if (r.code) this.byCode.delete(r.code);
      },
      this.onRun,
      id,
      (key, over) => this.keepResult(id, key, over),
      stage,
    );
    this.rooms.add(room);
    this.byId.set(id, room);
    if (code) this.byCode.set(code, room);
    return room;
  }

  /** 이어받기 키로 자리를 찾아 새 연결에 넘겨준다. 실패하면 null (이유는 구분해 주지 않는다). */
  resume(key: string, ws: WebSocket): { room: Room; conn: Conn } | null {
    const room = this.byId.get(roomIdOf(key));
    const conn = room?.resume(key, ws);
    return room && conn ? { room, conn } : null;
  }

  private keepResult(id: string, key: string, over: OverMsg): void {
    const now = Date.now();
    for (const [k, v] of this.results) if (v.until <= now || this.results.size >= MAX_KEPT_RESULTS) this.results.delete(k);
    this.results.set(id, { key, over, until: now + RESULT_KEEP_MS });
  }

  /**
   * 이어받으려던 판이 그 사이에 끝났다면 그 결과. 키가 맞는 사람에게만, 보관 시간 안에서만 준다.
   * (결과는 이미 서버가 기록했다. 이것은 본인에게 다시 보여주는 것뿐이다)
   */
  resultFor(key: string): OverMsg | null {
    const kept = this.results.get(roomIdOf(key));
    if (!kept || kept.until <= Date.now() || !safeEqual(kept.key, key)) return null;
    return kept.over;
  }

  /** 코드로 페어 방 찾기. 없으면 undefined. */
  find(code: string): Room | undefined {
    return this.byCode.get(code);
  }

  /**
   * 서버가 끝난다: 모든 방을 닫는다 (Room.shutdown). 닫은 방의 수와, 그 가운데 하던 판이 있어 여기까지로 끝낸 수를 돌려준다.
   * 오래 버틴 방부터 끝낸다: 순위는 기록하는 순간의 것이라, 짧은 판을 먼저 기록하면 한꺼번에 끝난 여러 사람이 모두 1위라고 듣는다
   */
  shutdown(keeps: boolean): { rooms: number; runs: number } {
    const all = [...this.rooms].sort((a, b) => b.world.time - a.world.time);
    return { rooms: all.length, runs: all.filter((r) => r.shutdown(keeps)).length };
  }
}
