/**
 * 스냅샷 이진 인코딩.
 *
 * 스냅샷은 초당 20번, 플레이어마다 따로 나간다. JSON 으로는 15분 한 판에 60MB 가 넘어 무료 호스트의 전송량 한도를
 * 금방 쓴다. zlib 압축(permessage-deflate)은 크기는 줄이지만 CPU 를 많이 써서 약한 서버에서는 접속 몇십 개로
 * 전체가 멈춘다. 그래서 처음부터 작게 보낸다.
 *
 * 1.1.0 부터는 **앞 장과 달라진 것만** 보낸다. WebSocket 은 보낸 순서대로 빠짐없이 도착하므로, 연결마다 보내는 쪽
 * (SnapshotEncoder)과 받는 쪽(SnapshotDecoder)이 똑같은 장부(Book)를 하나씩 가지고 나란히 고쳐 간다.
 *  - 적·투사체: 지난 이동을 보고 다음 자리를 예측하고, 예측과의 차이만 보낸다. 대개 0 이거나 1/4 픽셀이라 한 마리에 4~5비트다.
 *    멀리 옮겨진 적이나 밀려난 적은 차이가 클 뿐 같은 방법으로 정확히 간다 (따로 다시 보내는 길이 없다).
 *  - 경험치: 땅에 놓여 있는 동안에는 아무것도 보내지 않는다. 새로 보이는 것, 끌려오느라 움직인 것, 없어진 것만 보낸다.
 *  - 내 체력·강화 단계, 회복·필드 아이템, 보스 체력 등: 바뀐 때에만 보낸다 (바뀌지 않았으면 1비트).
 *  - 바닥 영역과 적의 예고 공격: 한 사람에게 한 번만 온다 (방이 고른다). 장부에 담지 않는다: 화면이 받아서 기억한다.
 *
 * 양쪽이 어긋나지 않게 하는 규칙:
 *  - 장부의 값은 모두 정수다 (자리는 고정된 격자의 칸 수). 양쪽이 같은 함수(Track.moveTo)로 고치므로 반올림 오차가 쌓이지 않는다.
 *    자리의 오차는 언제나 격자의 반 칸(1/8 픽셀)까지다.
 *  - 보내지 않은(건너뛴) 스냅샷은 encode 하지 않는다: 장부는 실제로 보낸 것만 담는다.
 *  - 새로 붙은 연결, 새 판, 일시정지·재개처럼 이어지지 않는 때에는 reset 한다. 그다음 장은 전체를 담고 '처음부터' 표시가 붙어,
 *    받는 쪽도 장부를 비우고 시작한다. 판이 바뀌거나 시점이 멀리 옮겨 가면 스스로 그렇게 한다.
 *  - 장부의 자리들을 더한 확인값을 장마다 1바이트 싣는다. 받는 쪽은 한 장이라도 풀지 못하면 예외를 던지고, '처음부터' 장이
 *    올 때까지 아무것도 풀지 않는다. 화면(net.ts)은 그때 다시 연결해서 처음부터 받는다.
 *
 * 받는 쪽이 돌려주는 것은 예전과 같은 전체 목록(Snapshot)이고, 목록의 순서도 보내는 쪽과 같다 (겹친 적을 그리는 순서).
 *
 * 서버 → 클라이언트 전용이다. 클라이언트가 보내는 메시지는 여전히 엄격히 검증하는 JSON 텍스트뿐이다.
 */
import { ADR_IDS, type AdrId } from './adr';
import { DT, shownTime } from './constants';
import { ENEMY_IDS, FIELD_ITEM_KINDS, UPGRADE_IDS, ZONE_KINDS, weaponStats, type UpgradeId } from './content';
import { HAZARD_KINDS } from './hazards';
import type { Snapshot } from './protocol';

/**
 * 형식이 바뀌면 올린다. 9 (0.4.0): 내 강화 단계를 가진 것만 보낸다 (개수, 그다음 UPGRADE_IDS 의 번호와 단계 쌍).
 * 8 까지는 모든 아이템의 단계를 UPGRADE_IDS 순서로 1바이트씩(0.3.5 에 44개) 보내서, 아이템이 늘 때마다 모든 스냅샷이 커졌다.
 * 11 (0.6.0): 진화한 무기 일곱을 무기 뒤에 붙여 패시브의 번호가 밀렸다 (UPGRADE_IDS = 무기 + 패시브)
 * 12 (0.7.0): 맞은 적 뒤에 피해·치명타, 투사체·영역 종류 바이트의 맨 위 비트(0x80)에 진화 표시, 끝에 쓰러진 적 목록(k)
 * 13 (1.1.0): 앞 장과 달라진 것만 비트로 이어 보낸다 (위의 설명). 진화한 무기 다섯이 무기 뒤에 붙어 패시브의 번호가 또 밀렸다
 * 14 (1.2.0): zr 다음에 적의 예고 공격(d), 내 강화 단계 다음에 고른 결정(me.adr), 플레이어 줄의 맨 뒤에 살리기 게이지
 */
const VERSION = 14;
/** 적·투사체·경험치 자리의 격자: 1/4 픽셀 */
const GRID = 4;
/** 시점과 플레이어 자리의 격자: 1/10 픽셀 (buildSnapshot 이 반올림하는 단위라 값이 그대로 간다) */
const GRID10 = 10;
/** 바닥 영역의 상대 좌표: 1/16 픽셀, 16비트 (±2047 픽셀. 영역은 한 번만 보내므로 넉넉하게) */
const ZONE_GRID = 16;
/** 예고 공격의 상대 좌표: 1/8 픽셀, 14비트 (±1024 픽셀. 가장 긴 것의 끝이 닿을 만큼 멀리 있는 것까지) */
const HAZARD_GRID = 8;
const HAZARD_BITS = 14;
/** 예고 공격의 종류와 결정의 번호는 4비트씩, 고른 결정의 수는 3비트 */
const KIND_BITS = 4;
const ADR_COUNT_BITS = 3;
/**
 * 새로 보이는 것의 자리: 시점에서의 거리를 12비트씩 (±512 픽셀). 관심 영역(420)보다 넓다.
 * 그보다 멀리서 처음 실리는 것(늘 보내는 전면 장애)은 끝 값으로 잘라 싣고, 새로 실린 것이 아니라 움직인 것으로 보아 같은 장에서 바로 제자리까지 옮긴다
 */
const NEAR_BITS = 12;
/**
 * 한 장 사이에 이보다 멀리(적·투사체는 120 픽셀, 시점은 48 픽셀) 옮겨 간 것은 이어지는 움직임이 아니다 (멀어진 적을 다시 데려오기 등).
 * 그 이동으로 다음 자리를 예측하지 않는다
 */
const JUMP = 480;
/** 시점이 한 장 사이에 이보다 멀리(1/10 픽셀 단위로 64 픽셀) 옮겨 갔으면 화면의 거의 모든 것이 바뀐다: 처음부터 다시 보낸다 */
const VIEW_JUMP = 640;
/** 한 종류의 엔티티 목록에서 허용하는 최대 개수. 손상된 데이터로 거대한 배열을 만들지 않게 한다. */
const MAX_LIST = 4096;
/** 방패 수의 상한 (보안 키 5개. 2단계 인증은 3개) */
const MAX_SHIELDS = weaponStats('security_key', 1).amount;

/* ───────────── 비트로 쓰고 읽기 ───────────── */

/**
 * 비트를 앞에서부터 이어 쓴다. 작은 수가 짧아지는 부호(지수 골롬)를 쓴다: 0 은 1비트, 1~2 는 3비트, 3~6 은 5비트, 7~14 는 7비트...
 * 예측이 맞을수록 짧고, 아무리 큰 수도 쓸 수 있어서 '벗어난 값'을 위한 길이 따로 없다.
 */
class Writer {
  private buf = new Uint8Array(4096);
  private at = 0;
  /** 아직 한 바이트가 되지 않은 비트들과 그 개수 (0~7) */
  private acc = 0;
  private fill = 0;

  start(): void {
    this.at = 0;
    this.acc = 0;
    this.fill = 0;
  }
  /** v 의 아래 n 비트 (n 은 24 까지) */
  bits(v: number, n: number): void {
    if (this.at + 4 > this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.acc = (this.acc << n) | (v & ((1 << n) - 1));
    this.fill += n;
    while (this.fill >= 8) {
      this.fill -= 8;
      this.buf[this.at++] = this.acc >>> this.fill;
    }
    this.acc &= (1 << this.fill) - 1;
  }
  flag(on: boolean | number): void {
    this.bits(on ? 1 : 0, 1);
  }
  /** 음이 아닌 정수. (v + 1) 을 이진수로 쓰고, 그 자릿수보다 하나 적은 만큼 0 을 앞에 둔다 */
  uint(v: number): void {
    const k = Math.max(0, Math.floor(v)) + 1;
    if (k < 4096) return this.bits(k, 63 - 2 * Math.clz32(k));
    const len = k < 2 ** 32 ? 32 - Math.clz32(k) : 64 - Math.clz32(Math.floor(k / 2 ** 32));
    for (let z = len - 1; z > 0; z -= 24) this.bits(0, Math.min(24, z));
    for (let left = len; left > 0; ) {
      const n = Math.min(24, left);
      left -= n;
      this.bits(Math.floor(k / 2 ** left) % 2 ** n, n);
    }
  }
  /** 부호 있는 정수 (0, 1, -1, 2, -2 ... 순서로 짧다) */
  int(v: number): void {
    this.uint(v > 0 ? v * 2 - 1 : v * -2);
  }
  /** 부호 있는 정수 두 개. int 를 두 번 부른 것과 같다: 적마다 부르므로, 둘 다 작을 때(거의 언제나) 한 번에 쓴다 */
  pair(a: number, b: number): void {
    const p = a > 0 ? a * 2 : 1 - a * 2;
    const q = b > 0 ? b * 2 : 1 - b * 2;
    if (p < 64 && q < 64) {
      const n = 63 - 2 * Math.clz32(q);
      this.bits((p << n) | q, 63 - 2 * Math.clz32(p) + n);
      return;
    }
    this.int(a);
    this.int(b);
  }
  /** 마지막 바이트를 0 으로 채워 끝낸다. 보내는 동안 다음 장을 써도 되게 복사해서 돌려준다 */
  finish(): Uint8Array {
    if (this.fill > 0) this.bits(0, 8 - this.fill);
    return this.buf.slice(0, this.at);
  }
}

class Reader {
  /** 다음에 읽을 비트의 자리 */
  private at = 0;
  constructor(private readonly buf: Uint8Array) {}

  bits(n: number): number {
    if (this.at + n > this.buf.length * 8) throw new RangeError('snapshot truncated');
    let v = 0;
    while (n > 0) {
      const room = 8 - (this.at & 7);
      const take = Math.min(room, n);
      v = (v << take) | ((this.buf[this.at >> 3]! >> (room - take)) & ((1 << take) - 1));
      this.at += take;
      n -= take;
    }
    return v;
  }
  flag(): boolean {
    return this.bits(1) === 1;
  }
  uint(): number {
    let zeros = 0;
    while (this.bits(1) === 0) if (++zeros > 52) throw new RangeError('number too long');
    let v = 1;
    while (zeros > 0) {
      const n = Math.min(24, zeros);
      v = v * 2 ** n + this.bits(n);
      zeros -= n;
    }
    return v - 1;
  }
  int(): number {
    const z = this.uint();
    return z % 2 ? (z + 1) / 2 : -z / 2 + 0; // + 0: -0 을 만들지 않는다
  }
  /** 정확히 끝까지 읽었는지 (남은 것은 마지막 바이트를 채운 0 뿐이다) */
  end(): void {
    const left = this.buf.length * 8 - this.at;
    if (left >= 8 || this.bits(left) !== 0) throw new RangeError('snapshot has trailing bytes');
  }
}

/* ───────────── 양쪽이 나란히 가지는 장부 ───────────── */

/**
 * 움직이는 것 하나. 자리와 이동은 모두 격자의 칸 수(정수)다.
 * 다음 이동은 **두 번 전의 이동(b)과 같다**고 예측한다. 몰려 있는 적은 두 틱에 한 번 서로 밀려나서(sim.ts) 걸음이 하나 걸러 같다:
 * 바로 앞의 이동(a)으로 예측하면 차이가 커져 적 한 마리에 드는 비트가 1.5배쯤 된다 (봇 판으로 잰 값).
 */
class Track {
  /** 지난 이동(a)과 그 앞의 이동(b) */
  ax = 0;
  ay = 0;
  bx = 0;
  by = 0;
  /** 아직 이동을 본 적이 없다 (새로 보였거나 멀리 옮겨졌다) */
  fresh = true;
  /** 이번 장에서 새로 실렸다: 자리를 이미 보냈다 */
  added = true;
  /** 얼어 있는지 (적만 쓴다) */
  frozen = false;
  constructor(
    readonly id: number,
    /** 종류. 같은 id 라도 이것이 바뀌면 없어지고 새로 생긴 것으로 본다 */
    readonly tag: number,
    public x: number,
    public y: number,
  ) {}

  /** 새 자리로 옮기고 이동을 기억한다 */
  moveTo(x: number, y: number): void {
    const dx = x - this.x;
    const dy = y - this.y;
    this.x = x;
    this.y = y;
    if (Math.abs(dx) > JUMP || Math.abs(dy) > JUMP) {
      this.ax = this.ay = this.bx = this.by = 0;
      this.fresh = true;
      return;
    }
    this.bx = this.fresh ? dx : this.ax;
    this.by = this.fresh ? dy : this.ay;
    this.ax = dx;
    this.ay = dy;
    this.fresh = false;
  }
}

/** 연결 하나에서 마지막으로 보낸(받은) 장의 내용. 보내는 쪽만 쓰거나 받는 쪽만 쓰는 칸도 있다 */
class Book {
  /** 아직 한 장도 담지 않았다: 다음 장은 전체를 담는다 */
  empty = true;
  tick = 0;
  alive = false;
  view = new Track(0, 0, 0, 0);
  ack = 0;
  ackTicks = 0;
  ackPhase = 0;
  /** 자주 바뀌는 내 값 [체력, 경험치, 처치 수] 와 드물게 바뀌는 내 값 [id, 최대 체력, 다음 레벨까지, 레벨, 부활, 야근 수당] */
  often: number[] = [];
  rare: number[] = [];
  /** 내 강화 단계 (UPGRADE_IDS 순서) */
  levels = new Uint8Array(UPGRADE_IDS.length);
  /** 고른 결정의 번호 (ADR_IDS 의 순서) */
  adr: number[] = [];
  /** 받는 쪽: 풀어 둔 강화 단계와 결정 (바뀌지 않은 동안 같은 것을 돌려준다) */
  up: Partial<Record<UpgradeId, number>> = {};
  adrIds: AdrId[] = [];
  /** 플레이어의 자리를 뺀 나머지 (자리 칸은 0) 와 자리 */
  peers: number[][] = [];
  spots: Track[] = [];
  e: Track[] = [];
  s: Track[] = [];
  g: Track[] = [];
  b: Snapshot['b'] = [];
  h: Snapshot['h'] = [];
  i: Snapshot['i'] = [];
  /** 앞에서 마지막으로 실은 영역과 쓰러진 적의 id (다음 id 를 짧게 쓰려고) */
  zoneId = 0;
  fallenId = 0;
  /** 장부의 자리들로 만든 확인값 */
  sum = 0;
}

const grid = (v: number): number => Math.round(v * GRID);
/** 시점(1/10 픽셀)을 적·경험치의 격자로 */
const viewGrid = (v: number): number => Math.round((v * GRID) / GRID10);
const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v) || 0));
/** 부호 있는 n 비트 정수에 들어가게 자른다 / n 비트로 읽은 것의 부호를 되살린다 */
const clampBits = (v: number, n: number): number => Math.max(-(2 ** (n - 1)), Math.min(2 ** (n - 1) - 1, Math.round(v)));
const signBits = (v: number, n: number): number => (v << (32 - n)) >> (32 - n);
const near = (v: number, o: number): number => o + Math.max(-2048, Math.min(2047, v - o));
/** 새로 실린 자리가 잘린 것일 수 있는지 (12비트의 끝 값) */
const cut = (d: number): boolean => d === -2048 || d === 2047;
const oftenOf = (m: Snapshot['me']): number[] => [m.hp, m.xp, m.kills];
const rareOf = (m: Snapshot['me']): number[] => [m.id, m.maxHp, m.xpNext, m.level, clampByte(m.revives), clampByte(m.overtimePay)];

function same(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function sameRows(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!same(a[i]!, b[i]!)) return false;
  return true;
}

/** 움직이는 것의 목록 하나를 싣는 방법: 자리(at)와 종류(type)가 줄의 몇 번째 칸인지, 종류를 몇 비트로 쓰는지 */
interface ListKind {
  at: number;
  type: number;
  tagBits: number;
  /** 종류의 맨 위 비트로 함께 싣는 0|1 의 칸. 없으면 -1 */
  extra: number;
}
const ENEMY: ListKind = { at: 2, type: 1, tagBits: 6, extra: -1 };
/** 종류(하위 7비트) + 진화한 무기의 것(0x80) */
const SHOT: ListKind = { at: 2, type: 1, tagBits: 8, extra: 4 };
/** 종류 = 색 단계 */
const GEM: ListKind = { at: 1, type: 3, tagBits: 2, extra: -1 };
const tagOf = (row: readonly number[], kind: ListKind): number =>
  kind.extra < 0 ? row[kind.type]! & ((1 << kind.tagBits) - 1) : (row[kind.type]! & 0x7f) | (row[kind.extra] ? 0x80 : 0);

/* ───────────── 보내는 쪽 ───────────── */

/** 쓰는 자리는 모두가 나눠 쓴다: encode 는 한 번에 하나씩 끝까지 돌고, 다 쓴 것은 복사해서 내준다 */
const w = new Writer();

/** 연결 하나의 보내는 쪽. 실제로 보낼 스냅샷만 순서대로 넘긴다 */
export class SnapshotEncoder {
  private book = new Book();

  /** 다음 장은 전체를 담는다 (새로 붙은 연결, 새 판 등). 기억하던 것도 모두 버린다 */
  reset(): void {
    this.book = new Book();
  }

  encode(s: Snapshot): Uint8Array {
    const vx = Math.round(s.view[0] * GRID10);
    const vy = Math.round(s.view[1] * GRID10);
    const last = this.book;
    if (
      !last.empty &&
      (s.tick < last.tick || s.me.alive !== last.alive || s.me.id !== last.rare[0] || Math.abs(vx - last.view.x) > VIEW_JUMP || Math.abs(vy - last.view.y) > VIEW_JUMP)
    )
      this.reset();
    const b = this.book;
    const steps = s.tick - b.tick;

    w.start();
    w.bits(VERSION, 8);
    w.flag(b.empty);
    w.flag(s.paused);
    w.flag(s.me.alive);
    w.uint(steps);
    this.move(b.view, vx, vy, steps);
    const ackTicks = Math.max(0, Math.min(255, s.ackTicks));
    const ackPhase = clampByte(s.ackPhase);
    // 새 입력이 없었으면 그 입력으로 움직인 틱 수만 지난 틱만큼 늘어 있다: 보낼 것이 없다
    const acked = s.ack === b.ack && ackPhase === b.ackPhase && ackTicks === Math.min(255, b.ackTicks + steps);
    w.flag(!acked);
    if (!acked) {
      w.int(s.ack - b.ack);
      w.bits(ackTicks, 8);
      w.bits(ackPhase, 8);
    }
    b.ack = s.ack;
    b.ackTicks = ackTicks;
    b.ackPhase = ackPhase;

    this.me(s.me);
    this.players(s, steps);

    const cx = viewGrid(vx);
    const cy = viewGrid(vy);
    this.edit(b.e, s.e, ENEMY, cx, cy);
    this.moveAll(b.e, s.e, ENEMY, steps);
    // 맞았거나, 얼거나 녹은 적: 몇 칸 뒤인지(0 은 끝), 그리고 이번 틱에 입은 피해와 치명타 (화면의 피해 숫자)
    let from = -1;
    for (let i = 0; i < s.e.length; i++) {
      const row = s.e[i]!;
      const t = b.e[i]!;
      const frozen = row[5] !== 0;
      if (!row[4] && frozen === t.frozen) continue;
      t.frozen = frozen;
      w.uint(i - from);
      from = i;
      w.flag(frozen);
      w.flag(row[4]);
      if (row[4]) this.damage(row[6], row[7]);
    }
    w.uint(0);
    // 보스 체력: 몇 마리 안 된다
    const bosses = s.b.length > 255 ? s.b.slice(0, 255) : s.b;
    if (this.changed(b.b, bosses)) {
      b.b = bosses;
      w.uint(bosses.length);
      let id = 0;
      for (const r of bosses) {
        w.int(r[0] - id);
        id = r[0];
        w.bits(Math.max(0, Math.min(100, Math.round(r[1]))), 7);
      }
    }

    this.edit(b.s, s.s, SHOT, cx, cy);
    this.moveAll(b.s, s.s, SHOT, steps);

    // 바닥 영역은 생길 때 한 번만 온다. 1/16 픽셀, 시점에서의 거리로
    w.uint(s.z.length);
    for (const z of s.z) {
      w.int(z[0] - b.zoneId);
      b.zoneId = z[0];
      w.bits((z[1] & 0x7f) | (z[7] ? 0x80 : 0), 8);
      w.bits(Math.max(-32768, Math.min(32767, Math.round((z[2] - vx / GRID10) * ZONE_GRID))), 16);
      w.bits(Math.max(-32768, Math.min(32767, Math.round((z[3] - vy / GRID10) * ZONE_GRID))), 16);
      w.uint(Math.round(z[4]));
      w.bits(clampByte(z[5]), 8);
      w.bits(clampByte(z[6]), 8);
    }
    w.uint(s.zr.length);
    for (const id of s.zr) {
      w.int(id - b.zoneId);
      b.zoneId = id;
    }
    // 적의 예고 공격도 한 번만 온다. 1/8 픽셀, 시점에서의 거리로 (하나에 13바이트쯤)
    w.uint(s.d.length);
    for (const d of s.d) {
      w.int(d[0] - b.zoneId);
      b.zoneId = d[0];
      w.bits(d[1], KIND_BITS);
      w.bits(clampBits((d[2] - vx / GRID10) * HAZARD_GRID, HAZARD_BITS), HAZARD_BITS);
      w.bits(clampBits((d[3] - vy / GRID10) * HAZARD_GRID, HAZARD_BITS), HAZARD_BITS);
      w.uint(Math.round(d[4]));
      w.bits(d[5], 8);
      w.uint(Math.round(d[6]));
      w.int(d[7]);
      w.uint(d[8]);
      w.uint(d[9]);
      // 시전한 적은 구역보다 먼저 생겼다: 번호의 차이로 (없으면 1비트)
      w.flag(d[10] >= 0);
      if (d[10] >= 0) w.int(d[0] - d[10]);
      w.uint(d[11]);
    }

    // 경험치: 움직인 것만 (몇 칸 뒤인지, 0 은 끝)
    this.edit(b.g, s.g, GEM, cx, cy);
    from = -1;
    for (let i = 0; i < s.g.length; i++) {
      const t = b.g[i]!;
      if (t.added) {
        t.added = false;
        continue;
      }
      const x = grid(s.g[i]![1]);
      const y = grid(s.g[i]![2]);
      if (x === t.x && y === t.y) continue;
      w.uint(i - from);
      from = i;
      this.move(t, x, y, steps);
    }
    w.uint(0);

    // 회복 아이템과 필드 아이템: 놓인 자리에 가만히 있다. 하나라도 바뀌면 목록을 통째로 (몇 개 안 된다)
    if (this.changed(b.h, s.h)) {
      b.h = s.h;
      w.uint(s.h.length);
      for (const h of s.h) {
        w.uint(h[0]);
        w.int(Math.round(h[1]));
        w.int(Math.round(h[2]));
      }
    }
    if (this.changed(b.i, s.i)) {
      b.i = s.i;
      w.uint(s.i.length);
      for (const it of s.i) {
        w.uint(it[0]);
        // 종류(하위 7비트) + 곧 사라짐(최상위 비트)
        w.bits((it[1] & 0x7f) | (it[4] ? 0x80 : 0), 8);
        w.int(Math.round(it[2] * GRID10));
        w.int(Math.round(it[3] * GRID10));
      }
    }
    // 방금 쓰러진 적의 마지막 피해 (화면의 피해 숫자)
    w.uint(s.k.length);
    for (const k of s.k) {
      w.int(k[0] - b.fallenId);
      b.fallenId = k[0];
      this.damage(k[1], k[2]);
    }
    w.bits(b.sum, 8);
    b.empty = false;
    b.tick = s.tick;
    b.alive = s.me.alive;
    return w.finish();
  }

  /** 예측한 자리와의 차이를 쓰고 장부를 옮긴다. 월드가 멈춰 같은 틱이면 그대로 있을 것으로 본다 */
  private move(t: Track, x: number, y: number, steps: number): void {
    if (steps > 0) {
      w.pair(x - t.x - t.bx, y - t.y - t.by);
      t.moveTo(x, y);
    } else {
      w.pair(x - t.x, y - t.y);
      t.x = x;
      t.y = y;
    }
    this.book.sum = (this.book.sum + x + y * 3) | 0;
  }

  /** 늘 움직이는 것들: 새로 실린 것만 빼고 하나씩 차례로 */
  private moveAll(list: Track[], rows: readonly (readonly number[])[], kind: ListKind, steps: number): void {
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      if (t.added) t.added = false;
      else this.move(t, grid(rows[i]![kind.at]!), grid(rows[i]![kind.at + 1]!), steps);
    }
  }

  /**
   * 목록에서 없어진 것과 새로 생긴 것을 쓰고, 장부의 목록을 새 목록과 같은 순서로 맞춘다.
   * 고칠 곳마다: 그 앞에 그대로 둘 것의 수 + 1 (0 은 끝), 새로 넣기(1)인지 빼기(0)인지.
   * 목록은 거의 언제나 그대로거나 몇 개만 바뀐다. 순서가 바뀐 것은 뺐다가 다시 넣은 것이 된다.
   */
  private edit(list: Track[], rows: readonly (readonly number[])[], kind: ListKind, cx: number, cy: number): void {
    let keep = 0;
    let i = 0; // 장부에서 보고 있는 자리. 앞쪽(0~i-1)은 이미 새 목록과 같다
    for (let j = 0; j < rows.length || i < list.length; ) {
      const t = list[i];
      const row = rows[j];
      if (t && row && t.id === row[0] && t.tag === tagOf(row, kind)) {
        keep++;
        i++;
        j++;
        continue;
      }
      // 장부의 것이 새 목록의 뒤쪽에 있으면 그 앞의 것들은 새로 생긴 것이고, 없으면 장부의 것이 없어진 것이다
      let next = rows.length;
      if (t) {
        next = j;
        while (next < rows.length && !(rows[next]![0] === t.id && tagOf(rows[next]!, kind) === t.tag)) next++;
        if (next === rows.length) {
          let gone = 1;
          // 한꺼번에 많이 없어질 때(화면의 적을 모두 지우는 아이템 등) 하나씩 당기지 않게, 새 목록이 비었으면 끝까지 뺀다
          if (!row) gone = list.length - i;
          list.splice(i, gone);
          for (; gone > 0; gone--) {
            w.uint(keep + 1);
            w.flag(0);
            keep = 0;
          }
          continue;
        }
      }
      for (; j < next; j++) {
        const r = rows[j]!;
        const x = near(grid(r[kind.at]!), cx);
        const y = near(grid(r[kind.at + 1]!), cy);
        const n = new Track(r[0]!, tagOf(r, kind), x, y);
        if (cut(x - cx) || cut(y - cy)) n.added = false;
        w.uint(keep + 1);
        keep = 0;
        w.flag(1);
        w.int(n.id - (i > 0 ? list[i - 1]!.id : 0));
        w.bits(n.tag, kind.tagBits);
        w.bits(x - cx, NEAR_BITS);
        w.bits(y - cy, NEAR_BITS);
        this.book.sum = (this.book.sum + x + y * 3) | 0;
        list.splice(i++, 0, n);
      }
    }
    w.uint(0);
  }

  private me(m: Snapshot['me']): void {
    const b = this.book;
    const often = oftenOf(m);
    if (this.changed([b.often], [often])) {
      b.often = often;
      for (const v of often) w.uint(v);
    }
    const rare = rareOf(m);
    let up = !same(b.rare, rare);
    for (let i = 0; i < UPGRADE_IDS.length; i++) {
      const lv = Math.max(0, Math.min(255, m.up[UPGRADE_IDS[i]!] ?? 0));
      if (lv === b.levels[i]) continue;
      b.levels[i] = lv;
      up = true;
    }
    const adr = m.adr.slice(0, (1 << ADR_COUNT_BITS) - 1).map((id) => ADR_IDS.indexOf(id));
    if (!same(b.adr, adr)) {
      b.adr = adr;
      up = true;
    }
    w.flag(up);
    if (!up) return;
    b.rare = rare;
    for (const v of rare) w.uint(v);
    // 내 강화 단계: 가진 것만 (칸이 무기 6 + 패시브 6). 받는 쪽에서 UPGRADE_IDS 순서로 풀린다
    let owned = 0;
    for (const lv of b.levels) if (lv > 0) owned++;
    w.bits(owned, 8);
    for (let i = 0; i < b.levels.length; i++) {
      if (b.levels[i] === 0) continue;
      w.bits(i, 8);
      w.bits(b.levels[i]!, 8);
    }
    w.bits(adr.length, ADR_COUNT_BITS);
    for (const id of adr) w.bits(id, KIND_BITS);
  }

  private players(s: Snapshot, steps: number): void {
    const b = this.book;
    const peers = s.p.map((p) => {
      const row = p.slice();
      row[1] = row[2] = 0;
      return row;
    });
    if (this.changed(b.peers, peers)) {
      w.bits(s.p.length, 8);
      for (const p of s.p) {
        w.uint(p[0]);
        w.flag(p[3] < 0);
        w.flag(p[4]);
        w.bits(Math.max(0, Math.min(100, p[5])), 7);
        w.bits(Math.min(7, p[6]), 3);
        w.flag(p[7]);
        w.bits(clampByte(p[8]), 8);
        w.bits(clampByte(p[9]), 8);
        w.bits(clampByte(p[10]), 8);
        w.bits(clampByte(p[11]), 8);
        w.flag(p[12]);
        w.bits(Math.max(0, Math.min(7, p[13])), 3);
      }
      b.peers = peers;
      b.spots = s.p.map((p) => b.spots.find((t) => t.id === p[0]) ?? new Track(p[0], 0, b.view.x, b.view.y));
    }
    // 플레이어는 멀리 있을 수 있다. 살아 있는 나는 시점의 한가운데라 예측할 것도 없다
    s.p.forEach((p, i) => {
      const t = b.spots[i]!;
      if (p[0] === s.me.id && s.me.alive) follow(t, b.view);
      this.move(t, Math.round(p[1] * GRID10), Math.round(p[2] * GRID10), steps);
    });
  }

  private damage(dmg: number, crit: number): void {
    w.uint(Math.max(0, Math.round(dmg)));
    w.flag(crit);
  }

  /** 앞 장과 다른지 한 비트로 쓴다. 처음 한 장은 비어 있는 것과 견준다 */
  private changed(was: readonly (readonly number[])[], now: readonly (readonly number[])[]): boolean {
    const diff = !sameRows(was, now);
    w.flag(diff);
    return diff;
  }
}

/** 예측이 정확히 v 의 자리가 되게 한다 (살아 있는 내 캐릭터는 늘 시점과 같은 자리다) */
function follow(t: Track, v: Track): void {
  t.x = v.x;
  t.y = v.y;
  t.ax = t.ay = t.bx = t.by = 0;
}

/** 스냅샷 한 장을 따로 떼어 전체로 만든다 (앞뒤가 없는 한 장: 테스트와 도구용) */
export const encodeSnapshot = (s: Snapshot): Uint8Array => new SnapshotEncoder().encode(s);

/* ───────────── 받는 쪽 ───────────── */

/** 연결 하나의 받는 쪽. 받은 순서대로 하나도 빠뜨리지 않고 넘겨야 한다 */
export class SnapshotDecoder {
  private book = new Book();

  /** 형식이 맞지 않으면 예외를 던진다. 그 뒤로는 '처음부터' 장이 올 때까지 모두 예외다 (호출하는 쪽이 다시 연결한다) */
  decode(data: ArrayBuffer | Uint8Array): Snapshot {
    const book = this.book;
    // 푸는 도중에 그만두면 장부가 반쯤 고쳐져 있다: 끝까지 풀었을 때만 도로 넣는다 (read 의 끝)
    this.book = new Book();
    return this.read(new Reader(data instanceof Uint8Array ? data : new Uint8Array(data)), book);
  }

  private read(r: Reader, was: Book): Snapshot {
    if (r.bits(8) !== VERSION) throw new RangeError('unknown snapshot version');
    const start = r.flag();
    if (!start && was.empty) throw new RangeError('snapshot has no beginning');
    const b = start ? new Book() : was;
    const paused = r.flag();
    const alive = r.flag();
    const steps = r.uint();
    const tick = b.tick + steps;
    move(r, b, b.view, steps);
    const vx = b.view.x;
    const vy = b.view.y;
    if (r.flag()) {
      b.ack += r.int();
      b.ackTicks = r.bits(8);
      b.ackPhase = r.bits(8);
    } else b.ackTicks = Math.min(255, b.ackTicks + steps);

    if (r.flag()) b.often = [r.uint(), r.uint(), r.uint()];
    if (r.flag()) {
      b.rare = [r.uint(), r.uint(), r.uint(), r.uint(), r.uint(), r.uint()];
      const owned = r.bits(8);
      if (owned > UPGRADE_IDS.length) throw new RangeError('snapshot upgrade list too long');
      b.up = {};
      for (let k = 0; k < owned; k++) {
        const id = UPGRADE_IDS[r.bits(8)];
        const lv = r.bits(8);
        if (id === undefined || lv === 0) throw new RangeError('bad upgrade in snapshot');
        b.up[id] = lv;
      }
      b.adrIds = [];
      for (let k = r.bits(ADR_COUNT_BITS); k > 0; k--) {
        const id = ADR_IDS[r.bits(KIND_BITS)];
        if (id === undefined) throw new RangeError('bad decision in snapshot');
        b.adrIds.push(id);
      }
    }
    if (b.often.length === 0 || b.rare.length === 0) throw new RangeError('snapshot without me');
    const [hp, xp, kills] = b.often as [number, number, number];
    const [id, maxHp, xpNext, level, revives, overtimePay] = b.rare as [number, number, number, number, number, number];
    const me: Snapshot['me'] = { id, hp, maxHp, xp, xpNext, level, kills, alive, revives, overtimePay, up: b.up, adr: b.adrIds };

    const view: [number, number] = [vx / GRID10, vy / GRID10];
    const snap: Snapshot = { t: 'snap', tick, time: shownTime(tick * DT), paused, view, ack: b.ack, ackTicks: b.ackTicks, ackPhase: b.ackPhase, me, p: [], e: [], s: [], z: [], zr: [], d: [], k: [], b: [], g: [], h: [], i: [] };

    if (r.flag()) {
      b.peers = [];
      for (let n = r.bits(8); n > 0; n--) {
        const row = [r.uint(), 0, 0, r.flag() ? -1 : 1, r.bits(1), r.bits(7), r.bits(3), r.bits(1), r.bits(8), r.bits(8), r.bits(8), Math.min(MAX_SHIELDS, r.bits(8)), r.bits(1), r.bits(3)];
        b.peers.push(row);
      }
      b.spots = b.peers.map((p) => b.spots.find((t) => t.id === p[0]) ?? new Track(p[0]!, 0, vx, vy));
    }
    b.peers.forEach((p, i) => {
      const t = b.spots[i]!;
      if (p[0] === id && alive) follow(t, b.view);
      move(r, b, t, steps);
      const row = p.slice() as Snapshot['p'][number];
      row[1] = t.x / GRID10;
      row[2] = t.y / GRID10;
      snap.p.push(row);
    });

    const count = (): number => {
      const n = r.uint();
      if (n > MAX_LIST) throw new RangeError('snapshot list too long');
      return n;
    };
    const cx = viewGrid(vx);
    const cy = viewGrid(vy);
    b.e = edit(r, b, b.e, ENEMY, cx, cy);
    for (const t of b.e) {
      if (t.tag >= ENEMY_IDS.length) throw new RangeError('unknown enemy type');
      if (t.added) t.added = false;
      else move(r, b, t, steps);
      snap.e.push([t.id, t.tag, t.x / GRID, t.y / GRID, 0, t.frozen ? 1 : 0, 0, 0]);
    }
    for (let i = -1, n = r.uint(); n > 0; n = r.uint()) {
      i += n;
      const row = snap.e[i];
      if (!row) throw new RangeError('snapshot index out of range');
      b.e[i]!.frozen = r.flag();
      row[5] = b.e[i]!.frozen ? 1 : 0;
      if (!r.flag()) continue;
      row[4] = 1;
      row[6] = r.uint();
      row[7] = r.bits(1);
    }
    if (r.flag()) {
      b.b = [];
      let boss = 0;
      for (let n = count(); n > 0; n--) {
        boss += r.int();
        const pct = r.bits(7);
        if (pct > 100) throw new RangeError('boss hp out of range');
        b.b.push([boss, pct]);
      }
    }
    snap.b = b.b;

    b.s = edit(r, b, b.s, SHOT, cx, cy);
    for (const t of b.s) {
      if (t.added) t.added = false;
      else move(r, b, t, steps);
      snap.s.push([t.id, t.tag & 0x7f, t.x / GRID, t.y / GRID, t.tag >> 7]);
    }

    const i16 = (): number => (r.bits(16) << 16) >> 16;
    for (let n = count(); n > 0; n--) {
      b.zoneId += r.int();
      const kind = r.bits(8);
      if ((kind & 0x7f) >= ZONE_KINDS.length) throw new RangeError('unknown zone kind');
      const x = view[0] + i16() / ZONE_GRID;
      const y = view[1] + i16() / ZONE_GRID;
      snap.z.push([b.zoneId, kind & 0x7f, x, y, r.uint(), r.bits(8), r.bits(8), kind >> 7]);
    }
    for (let n = count(); n > 0; n--) {
      b.zoneId += r.int();
      snap.zr.push(b.zoneId);
    }
    for (let n = count(); n > 0; n--) {
      b.zoneId += r.int();
      const kind = r.bits(KIND_BITS);
      if (kind >= HAZARD_KINDS.length) throw new RangeError('unknown hazard kind');
      const x = view[0] + signBits(r.bits(HAZARD_BITS), HAZARD_BITS) / HAZARD_GRID;
      const y = view[1] + signBits(r.bits(HAZARD_BITS), HAZARD_BITS) / HAZARD_GRID;
      snap.d.push([b.zoneId, kind, x, y, r.uint(), r.bits(8), r.uint(), r.int(), r.uint(), r.uint(), r.flag() ? b.zoneId - r.int() : -1, r.uint()]);
    }

    b.g = edit(r, b, b.g, GEM, cx, cy);
    for (const t of b.g) t.added = false;
    for (let i = -1, n = r.uint(); n > 0; n = r.uint()) {
      i += n;
      const t = b.g[i];
      if (!t) throw new RangeError('snapshot index out of range');
      move(r, b, t, steps);
    }
    for (const t of b.g) snap.g.push([t.id, t.x / GRID, t.y / GRID, t.tag]);

    if (r.flag()) {
      b.h = [];
      for (let n = count(); n > 0; n--) b.h.push([r.uint(), r.int(), r.int()]);
    }
    snap.h = b.h;
    if (r.flag()) {
      b.i = [];
      for (let n = count(); n > 0; n--) {
        const item = r.uint();
        const kind = r.bits(8);
        if ((kind & 0x7f) >= FIELD_ITEM_KINDS.length) throw new RangeError('unknown field item kind');
        b.i.push([item, kind & 0x7f, r.int() / GRID10, r.int() / GRID10, kind >> 7]);
      }
    }
    snap.i = b.i;
    for (let n = count(); n > 0; n--) {
      b.fallenId += r.int();
      snap.k.push([b.fallenId, r.uint(), r.bits(1)]);
    }
    // 양쪽의 장부가 같은지 (버그로 어긋났다면 틀린 화면을 계속 그리는 대신 여기서 알아챈다)
    if (r.bits(8) !== (b.sum & 0xff)) throw new RangeError('snapshot out of step');
    r.end();
    b.empty = false;
    b.tick = tick;
    b.alive = alive;
    this.book = b;
    return snap;
  }
}

function move(r: Reader, b: Book, t: Track, steps: number): void {
  const go = steps > 0;
  const x = t.x + (go ? t.bx : 0) + r.int();
  const y = t.y + (go ? t.by : 0) + r.int();
  if (go) t.moveTo(x, y);
  else {
    t.x = x;
    t.y = y;
  }
  b.sum = (b.sum + x + y * 3) | 0;
}

/** SnapshotEncoder.edit 의 반대: 고친 목록을 새로 만들어 돌려준다 */
function edit(r: Reader, b: Book, list: Track[], kind: ListKind, cx: number, cy: number): Track[] {
  let n = r.uint();
  if (n === 0) return list;
  const out: Track[] = [];
  let i = 0;
  const keep = (k: number): void => {
    if (i + k > list.length) throw new RangeError('snapshot index out of range');
    for (; k > 0; k--) out.push(list[i++]!);
  };
  for (; n > 0; n = r.uint()) {
    keep(n - 1);
    if (!r.flag()) {
      if (++i > list.length) throw new RangeError('snapshot index out of range');
      continue;
    }
    const id = (out[out.length - 1]?.id ?? 0) + r.int();
    const tag = r.bits(kind.tagBits);
    const dx = signBits(r.bits(NEAR_BITS), NEAR_BITS);
    const dy = signBits(r.bits(NEAR_BITS), NEAR_BITS);
    const x = cx + dx;
    const y = cy + dy;
    b.sum = (b.sum + x + y * 3) | 0;
    const t = new Track(id, tag, x, y);
    if (cut(dx) || cut(dy)) t.added = false;
    out.push(t);
    if (out.length > MAX_LIST) throw new RangeError('snapshot list too long');
  }
  keep(list.length - i);
  if (out.length > MAX_LIST) throw new RangeError('snapshot list too long');
  return out;
}

/** 따로 떼어 만든 한 장(encodeSnapshot)을 푼다. 이어지는 스냅샷은 SnapshotDecoder 로 풀어야 한다 */
export const decodeSnapshot = (data: ArrayBuffer | Uint8Array): Snapshot => new SnapshotDecoder().decode(data);
