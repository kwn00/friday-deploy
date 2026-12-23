import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import { describe, it, type TestContext } from 'node:test';
import pg from 'pg';
import { STAGE_TIME } from '@friday-deploy/shared';
import { Leaderboard, bestPerPlayer, compareRuns, type RunRecord } from './leaderboard';
import { createPostgresStore } from './store-postgres';

/**
 * 진짜 PostgreSQL 이 있어야 돌아가는 테스트.
 *  - TEST_DATABASE_URL: 테스트용 DB 주소 (없으면 가짜 DB 로 하는 확인 둘만 돌고 나머지는 건너뛴다)
 *  - TEST_PG_CTL: 실행 파일 경로. `<경로> stop` / `<경로> start` 로 DB 서버를 껐다 켤 수 있어야 한다
 *    (없으면 DB 를 끄는 테스트만 건너뛴다)
 */
const URL = process.env.TEST_DATABASE_URL;
const CTL = process.env.TEST_PG_CTL;
const skipAll = URL ? false : 'TEST_DATABASE_URL 이 없어 PostgreSQL 테스트를 건너뜁니다';
const skipCtl = skipAll || (CTL ? false : 'TEST_PG_CTL 이 없어 DB 를 껐다 켜는 테스트를 건너뜁니다');

const ctl = (cmd: 'start' | 'stop') => void execFileSync(CTL!, [cmd], { stdio: 'pipe' });

/** 테스트끼리 데이터가 섞이지 않게 시즌 번호를 무작위로 잡는다 */
const newSeason = () => 1_000 + Math.floor(Math.random() * 2_000_000_000);

let counter = 0;
function run(season: number, over: Partial<RunRecord> = {}): RunRecord {
  // 이름은 기록마다 다르게: 불러오기는 같은 이름의 가장 좋은 기록 하나만 돌려준다 (같은 이름을 쓰는 테스트는 따로 적는다)
  const n = counter++;
  return { id: `t${Date.now()}-${n}-${Math.random().toString(36).slice(2, 8)}`, board: 'solo', season, names: [`가나다${n}`], time: 100, kills: 5, level: 3, pausedSeconds: 0, endedAt: 1_700_000_000_000, ...over };
}

function randomRuns(season: number, n: number): RunRecord[] {
  const out: RunRecord[] = [];
  for (let i = 0; i < n; i++) {
    // 값의 범위를 좁게 잡아 동점이 많이 생기게 한다
    out.push(run(season, { time: 60 + Math.floor(Math.random() * 6), kills: Math.floor(Math.random() * 4), level: 1 + Math.floor(Math.random() * 3), endedAt: 1_700_000_000_000 + Math.floor(Math.random() * 4) }));
  }
  return out;
}

/** 처리되지 않은 예외·거부가 하나라도 생기면 기록해 둔다 (프로세스가 죽지 않았는지 확인용) */
function watchCrashes(): { events: unknown[]; stop: () => void } {
  const events: unknown[] = [];
  const onErr = (e: unknown) => void events.push(e);
  process.on('uncaughtException', onErr);
  process.on('unhandledRejection', onErr);
  return {
    events,
    stop: () => {
      process.off('uncaughtException', onErr);
      process.off('unhandledRejection', onErr);
    },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 연결 풀러(PgBouncer) 흉내. 호스팅 DB 가 기본으로 주는 "풀링" 주소(Neon 의 -pooler 호스트 등)는 PgBouncer 를 거치는데,
 * PgBouncer 는 자기가 추적하는 접속 매개변수만 받고 나머지(statement_timeout, options 등)가 있으면 접속을 거부한다.
 * 여기서는 그 검사만 똑같이 하고, 통과하면 진짜 DB 로 그대로 중계한다.
 */
const POOLER_ALLOWS = new Set(['user', 'database', 'client_encoding', 'datestyle', 'timezone', 'standard_conforming_strings', 'application_name']);
async function startPooler(target: { host: string; port: number }): Promise<{ port: number; refused: string[]; close: () => Promise<void> }> {
  const refused: string[] = [];
  const sockets = new Set<net.Socket>();
  const cstr = (text: string) => Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0])]);
  const server = net.createServer((client) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => {});
    let buf = Buffer.alloc(0);
    const onData = (chunk: Buffer): void => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length < 8 || buf.length < buf.readInt32BE(0)) return;
      client.off('data', onData);
      // StartupMessage: 길이, 프로토콜 버전, 그 뒤로 "이름\0값\0" 이 이어지고 \0 으로 끝난다
      const parts = buf.subarray(8, buf.readInt32BE(0) - 1).toString('utf8').split('\0');
      const bad = parts.filter((_, i) => i % 2 === 0).filter((name) => name && !POOLER_ALLOWS.has(name));
      if (bad.length > 0) {
        refused.push(...bad);
        const fields = Buffer.concat([cstr('SFATAL'), cstr('VFATAL'), cstr('C08P01'), cstr(`Munsupported startup parameter: ${bad[0]}`), Buffer.from([0])]);
        const head = Buffer.alloc(5);
        head.write('E');
        head.writeInt32BE(fields.length + 4, 1);
        client.end(Buffer.concat([head, fields]));
        return;
      }
      const upstream = net.connect(target.port, target.host);
      sockets.add(upstream);
      upstream.on('close', () => (sockets.delete(upstream), client.destroy()));
      upstream.on('error', () => client.destroy());
      client.on('close', () => upstream.destroy());
      upstream.write(buf);
      client.pipe(upstream);
      upstream.pipe(client);
    };
    client.on('data', onData);
  });
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
  return {
    port: (server.address() as net.AddressInfo).port,
    refused,
    close: () =>
      new Promise<void>((res) => {
        for (const s of sockets) s.destroy();
        server.close(() => res());
      }),
  };
}
/** 연결을 비정상으로 끊는 방법: 소켓만 정상으로 닫거나(FIN), 곧바로 끊는다(RST) */
const HOWS = ['fin', 'rst'] as const;
type How = (typeof HOWS)[number];
const cutSocket = (s: net.Socket, how: How): void => void (how === 'rst' ? s.resetAndDestroy() : s.end());

/**
 * DB 앞에서 고른 순간에 연결을 비정상으로 끊는 중계기. DB 를 껐다 켜는 것(TEST_PG_CTL)으로는 볼 수 없는 경우다:
 * PostgreSQL 은 꺼질 때 끝낸다는 메시지를 먼저 보내서, 소켓만 뚝 끊기는 것과 다른 길을 탄다.
 *  - when: 지나가는 데이터마다 부른다. true 를 돌려주면 그 데이터는 넘기지 않고 그 연결을 끊는다
 *  - cutAll: 지금 열려 있는 연결을 모두 끊는다
 */
async function startCutter(
  target: { host: string; port: number },
  how: How,
  when: (data: Buffer, from: 'server' | 'db') => boolean = () => false,
): Promise<{ port: number; opened: () => number; cutAll: () => void; close: () => Promise<void> }> {
  let opened = 0;
  const cuts = new Map<net.Socket, () => void>();
  const relay = net.createServer((client) => {
    opened++;
    const upstream = net.connect(target.port, target.host);
    const cut = (): void => {
      cuts.delete(client);
      upstream.destroy();
      cutSocket(client, how);
    };
    cuts.set(client, cut);
    client.on('error', () => {});
    upstream.on('error', () => {});
    client.on('data', (d) => void (when(d, 'server') ? cut() : upstream.write(d)));
    upstream.on('data', (d) => void (when(d, 'db') ? cut() : client.write(d)));
    client.on('close', () => (cuts.delete(client), upstream.destroy()));
    upstream.on('close', () => client.end());
  });
  await new Promise<void>((res) => relay.listen(0, '127.0.0.1', res));
  return {
    port: (relay.address() as net.AddressInfo).port,
    opened: () => opened,
    cutAll: () => [...cuts.values()].forEach((cut) => cut()),
    close: () =>
      new Promise<void>((res) => {
        for (const client of cuts.keys()) client.destroy();
        relay.close(() => res());
      }),
  };
}

/** console.error 를 가로채 "DB 연결 오류" 로그만 모은다 */
function lostLogs(t: TestContext): () => string[] {
  const errors = t.mock.method(console, 'error', () => {});
  return () => errors.mock.calls.map((c) => c.arguments.join(' ')).filter((line) => line.startsWith('[leaderboard] DB 연결 오류'));
}
/** 테스트 DB 주소에서 호스트·포트만 바꾼 주소 */
function through(port: number): string {
  const u = new globalThis.URL(URL!);
  u.hostname = '127.0.0.1';
  u.port = String(port);
  return u.toString();
}
const targetOf = (): { host: string; port: number } => {
  const u = new globalThis.URL(URL!);
  return { host: u.hostname, port: Number(u.port || 5432) };
};

describe('PostgreSQL 저장소', { skip: skipAll }, () => {
  it('순서가 compareRuns 와 같다 (동점 포함 수백 건)', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const runs = randomRuns(season, 300);
      for (const r of runs) await store.save(r);
      const got = await store.load('solo', season, 1000);
      assert.deepEqual(got, [...runs].sort(compareRuns));
    } finally {
      await store.close();
    }
  });

  it('클리어(30분) 앞뒤가 섞여도, 같은 사람의 기록이 많아도 compareRuns + bestPerPlayer 와 같다 (0.5.0)', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const names = ['가', '나', '다', 'a', 'B', '😀'];
      const pick = () => names[Math.floor(Math.random() * names.length)]!;
      const runs: RunRecord[] = [];
      for (let i = 0; i < 300; i++) {
        const coop = i % 3 === 0;
        runs.push(
          run(season, {
            board: coop ? 'coop' : 'solo',
            names: coop ? [pick(), pick()] : [pick()],
            time: STAGE_TIME - 3 + Math.floor(Math.random() * 8),
            kills: Math.floor(Math.random() * 4),
            level: 1 + Math.floor(Math.random() * 2),
            endedAt: 1_700_000_000_000 + Math.floor(Math.random() * 3),
          }),
        );
      }
      for (const r of runs) await store.save(r);
      for (const board of ['solo', 'coop'] as const) {
        const mine = runs.filter((r) => r.board === board).sort(compareRuns);
        assert.deepEqual(await store.load(board, season, 1000), bestPerPlayer(mine));
        assert.deepEqual(await store.load(board, season, 3), bestPerPlayer(mine).slice(0, 3));
      }
      // 기록은 하나도 지우지 않는다
      const admin = new pg.Client({ connectionString: URL! });
      await admin.connect();
      try {
        const { rows } = await admin.query<{ n: string }>('SELECT count(*) AS n FROM leaderboard_runs WHERE season = $1', [season]);
        assert.equal(Number(rows[0]!.n), runs.length);
      } finally {
        await admin.end();
      }
    } finally {
      await store.close();
    }
  });

  it('limit 만큼만, 같은 순서의 앞부분을 돌려준다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const runs = randomRuns(season, 60);
      for (const r of runs) await store.save(r);
      assert.deepEqual(await store.load('solo', season, 7), [...runs].sort(compareRuns).slice(0, 7));
      assert.deepEqual(await store.load('solo', season, 0), []);
    } finally {
      await store.close();
    }
  });

  it('같은 id 를 두 번 저장해도 오류가 없고 중복되지 않는다 (처음 값이 유지된다)', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const r = run(season);
      await store.save(r);
      await store.save(r);
      await store.save({ ...r, time: 9999 });
      assert.deepEqual(await store.load('solo', season, 10), [r]);
    } finally {
      await store.close();
    }
  });

  it('여러 기록을 한 번에 저장해도 하나씩 저장한 것과 같다. 이미 있는 id 는 건너뛰고, 하나라도 넣을 수 없으면 아무것도 넣지 않는다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const full = run(season, { time: 900, board: 'coop', names: ['가', "o'b"], killsBy: [3, 1], itemsBy: [[{ id: 'coffee', level: 2 }], []], startsBy: ['console_log', 'rollback'], charsBy: ['junior', 'senior'], adrsBy: [['yolo', 'gc'], []], sev1: true, version: '1.2.0' });
      const plain = run(season, { time: 800 });
      const twice = run(season, { time: 700 });
      await store.save(twice);
      await store.saveAll!([full, { ...twice, time: 999 }, plain, plain]);
      assert.deepEqual(await store.load('solo', season, 10), [plain, twice]);
      assert.deepEqual(await store.load('coop', season, 10), [full]);
      await store.saveAll!([]);
      await assert.rejects(store.saveAll!([run(season, { time: 600 }), run(season, { time: 2 ** 40 })]));
      assert.equal((await store.load('solo', season, 10)).length, 2);
    } finally {
      await store.close();
    }
  });

  it('loadRecent: 그 시즌에서 정한 때 뒤에 끝난 기록만, 순위표와 상관없이, 늦게 끝난 것부터', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const at = 1_800_000_000_000;
      const a = run(season, { endedAt: at - 1 });
      const b = run(season, { endedAt: at });
      // 같은 사람의 더 못한 기록도 준다 (합치는 쪽이 가장 좋은 것만 보여 준다)
      const c = run(season, { endedAt: at + 5, board: 'coop-basement', names: ['x', 'y'] });
      const d = run(season, { endedAt: at + 9, names: b.names, time: 40 });
      const other = run(newSeason(), { endedAt: at + 5 });
      await store.saveAll!([a, b, c, d, other]);
      assert.deepEqual(await store.loadRecent!(season, at, 100), [d, c, b]);
      assert.deepEqual(await store.loadRecent!(season, at, 2), [d, c]);
    } finally {
      await store.close();
    }
  });

  it('배포: 새 서버가 뜬 뒤에 예전 서버가 끝나면서 저장한 기록이, 새 서버를 다시 띄우지 않아도 순위표에 나온다', async (t) => {
    t.mock.method(console, 'log', () => {});
    const season = newSeason();
    const old = new Leaderboard(await createPostgresStore(URL!), season);
    const next = new Leaderboard(await createPostgresStore(URL!), season);
    try {
      await old.init();
      await next.init();
      const ended = { board: 'solo' as const, kills: 1, level: 2, pausedSeconds: 0, endedAt: Date.now() };
      for (let i = 0; i < 30; i++) old.record({ ...ended, id: `h${season}-${i}`, names: [`p${i}`], time: 100 + i });
      await old.flushAll(5000);
      assert.equal(old.unsaved, 0);
      // 30초를 기다리지 않게 예약된 일을 직접 부른다 (언제 부르는지는 leaderboard.test.ts 가 본다)
      await (next as unknown as { recheck(since: number): Promise<void> }).recheck(Date.now() - 60_000);
      assert.deepEqual(next.top('solo'), old.top('solo'));
      assert.equal(next.top('solo').length, 30);
    } finally {
      await old.close();
      await next.close();
    }
  });

  it('순위표와 시즌이 서로 섞이지 않는다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const s1 = newSeason();
      const s2 = s1 + 1;
      const a = run(s1, { board: 'solo' });
      const b = run(s1, { board: 'coop', names: ['가', '나'] });
      const c = run(s2, { board: 'solo' });
      for (const r of [a, b, c]) await store.save(r);
      assert.deepEqual(await store.load('solo', s1, 10), [a]);
      assert.deepEqual(await store.load('coop', s1, 10), [b]);
      assert.deepEqual(await store.load('solo', s2, 10), [c]);
      assert.deepEqual(await store.load('coop', s2, 10), []);
    } finally {
      await store.close();
    }
  });

  it('따옴표·역슬래시·SQL 조각·이모지·한글 이름이 그대로 돌아온다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const names = [`O'Brien`, 'a\\b\\\\c', `'; DROP TABLE leaderboard_runs; --`, '"quoted"', '{a,b}', '$1', '\\x41', '😀🧟‍♂️', '홍길동', 'NULL', ' 공백 '];
      const r = run(season, { names, board: 'coop' });
      await store.save(r);
      const [got] = await store.load('coop', season, 1);
      assert.deepEqual(got?.names, names);
      // 테이블이 멀쩡한지: 다른 기록도 계속 저장된다
      await store.save(run(season));
      assert.equal((await store.load('solo', season, 5)).length, 1);
    } finally {
      await store.close();
    }
  });

  it('저장소를 두 개 만들어도(재시작) 같은 데이터가 보인다', async () => {
    const season = newSeason();
    const runs = randomRuns(season, 20);
    const a = await createPostgresStore(URL!);
    for (const r of runs) await a.save(r);
    await a.close();
    const b = await createPostgresStore(URL!);
    try {
      assert.deepEqual(await b.load('solo', season, 100), [...runs].sort(compareRuns));
    } finally {
      await b.close();
    }
  });

  it('두 저장소가 동시에 처음 쓰여도(테이블 생성 경합) 문제없다', async () => {
    const stores = await Promise.all([createPostgresStore(URL!), createPostgresStore(URL!), createPostgresStore(URL!)]);
    try {
      const season = newSeason();
      await Promise.all(stores.map((s) => s.save(run(season))));
      assert.equal((await stores[0]!.load('solo', season, 10)).length, 3);
    } finally {
      await Promise.all(stores.map((s) => s.close()));
    }
  });

  it('Leaderboard + 저장소: 기록 → 재시작 → top 이 같다', async () => {
    const season = newSeason();
    const lb1 = new Leaderboard(await createPostgresStore(URL!), season);
    await lb1.init();
    assert.equal(lb1.persistent, true);
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 25; i++) {
      lb1.record({ id: `e2e-${season}-${i}`, board: i % 2 ? 'coop' : 'solo', names: i % 2 ? ['가', '나'] : ['O\'Brien'], time: 90 + (i % 7), kills: i % 5, level: 1 + (i % 3), pausedSeconds: 0, endedAt: t0 + i });
    }
    const before = { solo: lb1.top('solo'), coop: lb1.top('coop') };
    assert.ok(before.solo.length > 0 && before.coop.length > 0);
    // 밀린 저장이 끝나기를 기다렸다가 닫는다 (Leaderboard.close 는 이미 진행 중인 저장을 기다리지 않는다)
    for (let i = 0; i < 100 && lb1.unsaved > 0; i++) await sleep(50);
    assert.equal(lb1.unsaved, 0);
    await lb1.close();

    const lb2 = new Leaderboard(await createPostgresStore(URL!), season);
    await lb2.init();
    try {
      assert.equal(lb2.ready, true);
      assert.deepEqual(lb2.top('solo'), before.solo);
      assert.deepEqual(lb2.top('coop'), before.coop);
    } finally {
      await lb2.close();
    }
  });

  it('close() 를 두 번 불러도 괜찮고, 닫은 뒤의 호출은 reject 한다', async () => {
    const store = await createPostgresStore(URL!);
    await store.load('solo', newSeason(), 1);
    await store.close();
    await store.close();
    await assert.rejects(store.save(run(newSeason())));
    await assert.rejects(store.load('solo', 1, 1));
  });

  it('기록은 지우지 않는다: 순위표당 1000건을 넘게 저장해도 전부 남는다 (예전의 자동 정리는 없앴다)', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const runs = randomRuns(season, 1100);
      for (let i = 0; i < runs.length; i += 50) await Promise.all(runs.slice(i, i + 50).map((r) => store.save(r)));
      await sleep(300);
      const got = await store.load('solo', season, 5000);
      assert.equal(got.length, 1100, `남은 기록 ${got.length}건`);
      assert.deepEqual(got, [...runs].sort(compareRuns));
    } finally {
      await store.close();
    }
  });
});

/**
 * 테스트만의 빈 데이터베이스. 표 전체를 보는 테스트(시즌 합치기 등)가 다른 테스트·다른 실행의 데이터와 섞이지 않게 한다.
 * CREATE DATABASE 권한이 없으면 null (그 테스트는 건너뛴다).
 */
async function freshDb(): Promise<{ url: string; drop: () => Promise<void> } | null> {
  const name = `fdtest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = new pg.Client({ connectionString: URL! });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } catch {
    return null;
  } finally {
    await admin.end().catch(() => {});
  }
  const u = new globalThis.URL(URL!);
  u.pathname = `/${name}`;
  return {
    url: u.toString(),
    drop: async () => {
      const a = new pg.Client({ connectionString: URL! });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
      await a.end().catch(() => {});
    },
  };
}

/** 표 전체의 (시즌, 개수) 와 id 별 시즌 */
async function seasonsOf(url: string): Promise<{ count: number; byId: Map<string, number> }> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const r = await c.query<{ id: string; season: number }>('SELECT id, season FROM leaderboard_runs');
    return { count: r.rowCount ?? 0, byId: new Map(r.rows.map((x) => [x.id, x.season])) };
  } finally {
    await c.end();
  }
}

describe('PostgreSQL 저장소: 시즌 0 으로 합치기 (0.x = 시즌 0)', { skip: skipAll }, () => {
  it('지금 시즌이 0 이면 뜰 때 예전 시즌의 기록을 시즌 0 으로 합친다: 하나도 지우지 않고 내용도 그대로다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    try {
      // 예전 규칙의 시즌 1·2·3 기록과 이미 시즌 0 인 기록 (지금 시즌을 넘기지 않는 저장소로 넣는다: 시즌을 건드리지 않는다)
      const setup = await createPostgresStore(db.url);
      const legacy = [
        run(1, { id: 'a1', time: 111, names: ['일'], killsBy: [3], itemsBy: [[{ id: 'console_log', level: 2 }]] }),
        run(2, { id: 'a2', time: 222, board: 'coop', names: ['이', '삼'], killsBy: [1, 2] }),
        run(3, { id: 'a3', time: 333 }),
        run(0, { id: 'a0', time: 44 }),
        ...randomRuns(3, 1100), // 한 순위표가 1000건을 넘어도 지우지 않는다 (예전의 자동 정리는 없앴다)
      ];
      for (const r of legacy) await setup.save(r);
      await setup.close();
      assert.equal((await seasonsOf(db.url)).count, legacy.length);

      const store = await createPostgresStore(db.url, { currentSeason: 0 });
      try {
        const solo = await store.load('solo', 0, 100_000);
        const coop = await store.load('coop', 0, 100_000);
        const sort = (rows: RunRecord[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
        assert.deepEqual(sort([...solo, ...coop]), sort(legacy.map((r) => ({ ...r, season: 0 }))), '시즌 번호만 0 이 되고 이름·기여도·아이템·시간은 그대로');
        const after = await seasonsOf(db.url);
        assert.equal(after.count, legacy.length, '지운 기록이 없다');
        assert.ok([...after.byId.values()].every((x) => x === 0), '시즌 0 이 아닌 기록이 남지 않는다');
        assert.deepEqual(await store.seasons(), [0]);
      } finally {
        await store.close();
      }
    } finally {
      await db.drop();
    }
  });

  it('배포 중 예전 서버가 예전 시즌 번호로 남긴 기록도 다음에 뜰 때 합쳐진다. 지금 시즌을 넘기지 않으면 아무것도 바꾸지 않는다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    try {
      const first = await createPostgresStore(db.url, { currentSeason: 0 });
      await first.load('solo', 0, 1); // 새 서버가 떠서 합치기를 마쳤다
      await first.close();
      // 아직 내려가지 않은 예전 서버(시즌 3 번호를 쓴다)가 기록을 남긴다
      const old = await createPostgresStore(db.url);
      await old.save(run(3, { id: 'late', time: 77 }));
      await old.close();
      assert.equal((await seasonsOf(db.url)).byId.get('late'), 3, '지금 시즌을 넘기지 않은 저장소는 시즌을 건드리지 않는다');
      // 지금 시즌 0 인 서버가 다시 뜨면 합친다
      const next = await createPostgresStore(db.url, { currentSeason: 0 });
      await next.load('solo', 0, 1);
      await next.close();
      assert.equal((await seasonsOf(db.url)).byId.get('late'), 0);
    } finally {
      await db.drop();
    }
  });

  it('새 규칙의 시즌 1 로 떠 본 서버가 있으면, 0.x 를 다시 띄워도(롤백) 시즌 1 기록을 건드리지 않는다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    try {
      const zero = await createPostgresStore(db.url, { currentSeason: 0 });
      await zero.save(run(0, { id: 'z', time: 50 }));
      await zero.close();
      // 1.0.0 (시즌 1) 이 뜨고 기록을 남긴다
      const one = await createPostgresStore(db.url, { currentSeason: 1 });
      await one.save(run(1, { id: 's1', time: 90 }));
      assert.deepEqual((await one.load('solo', 0, 10)).map((r) => r.id), ['z'], '시즌 1 서버에서도 지난 시즌(0) 기록을 읽는다');
      assert.deepEqual((await one.load('solo', 1, 10)).map((r) => r.id), ['s1'], '지금 시즌에는 시즌 0 기록이 섞이지 않는다');
      await one.close();
      // 문제가 생겨 0.x 로 되돌렸다
      const rollback = await createPostgresStore(db.url, { currentSeason: 0 });
      assert.deepEqual((await rollback.load('solo', 0, 10)).map((r) => r.id), ['z']);
      await rollback.close();
      const after = await seasonsOf(db.url);
      assert.deepEqual([after.byId.get('s1'), after.byId.get('z'), after.count], [1, 0, 2], '시즌 1 기록은 시즌 1 그대로, 지운 것 없음');
      // 다시 1.x 로 오면 시즌 1 순위표가 그대로 보인다
      const again = await createPostgresStore(db.url, { currentSeason: 1 });
      assert.deepEqual((await again.load('solo', 1, 10)).map((r) => r.id), ['s1']);
      assert.deepEqual(await again.seasons(), [0, 1]);
      await again.close();
    } finally {
      await db.drop();
    }
  });
});

describe('PostgreSQL 저장소: 아이템 통계 (시즌 × 게임 버전)', { skip: skipAll }, () => {
  const counts = (offered: number, picked: number, autoPicked = 0, chest = 0, finalOwned = 0, finalLevelSum = 0, started = 0) => ({ offered, picked, autoPicked, chest, finalOwned, finalLevelSum, started });

  it('시즌·버전·아이템마다 더해 가고, 다시 불러오면 버전별로 같다. 세기 시작한 때는 가장 이른 것이다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      assert.deepEqual(await store.loadStats(season), {});
      await store.addStats(season, '0.2.3', { runs: 2, since: 5000, upgrades: { console_log: counts(3, 1, 1, 2, 2, 7) } }, `b1-${season}`);
      await store.addStats(season, '0.2.3', { runs: 1, since: 4000, upgrades: { console_log: counts(1, 1, 0, 0, 1, 3), coffee: counts(2, 0) } }, `b2-${season}`);
      await store.addStats(season, '0.3.0', { runs: 5, since: 9000, upgrades: { coffee: counts(4, 4) } }, `b3-${season}`);
      await store.addStats(season + 1, '0.2.3', { runs: 9, since: 1, upgrades: {} }, `b4-${season}`);
      assert.deepEqual(await store.loadStats(season), {
        '0.2.3': { runs: 3, since: 4000, upgrades: { console_log: counts(4, 2, 1, 2, 3, 10), coffee: counts(2, 0) } },
        '0.3.0': { runs: 5, since: 9000, upgrades: { coffee: counts(4, 4) } },
      }, '버전이 섞이지 않는다');
      const seasons = await store.seasons();
      assert.ok(seasons.includes(season) && seasons.includes(season + 1), '통계만 있는 시즌도 시즌 목록에 들어간다');
      assert.deepEqual(seasons, [...seasons].sort((a, b) => a - b), '오름차순');
      await assert.rejects(store.addStats(season, 'latest', { runs: 1, since: 1, upgrades: {} }, `bad-${season}`), '버전 형식이 아니면 거부한다');
    } finally {
      await store.close();
    }
  });

  it('버전 없이 쌓던 처음 표의 몫은 0.2.2 로 읽고, 새 표의 0.2.2 와 더한다 (처음 표는 옮기거나 지우지 않는다)', async () => {
    const admin = new pg.Client({ connectionString: URL! });
    await admin.connect();
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      await store.loadStats(season); // 표를 만들어 둔다
      // 지난 배포(버전 없이 쌓던 코드)가 남긴 몫
      await admin.query('INSERT INTO stat_runs (season, runs, since) VALUES ($1, 1, 3000)', [season]);
      await admin.query("INSERT INTO upgrade_stats (season, upgrade_id, offered, picked, auto_picked, final_owned, final_level_sum) VALUES ($1, 'ctrl_x', 2, 0, 1, 1, 1)", [season]);
      assert.ok((await store.seasons()).includes(season), '처음 표에만 통계가 있는 시즌도 시즌 목록에 들어간다');
      assert.deepEqual(Object.keys(await store.loadStats(season)), ['0.2.2'], '처음 표만 있어도 0.2.2 로 읽는다');
      await store.addStats(season, '0.2.2', { runs: 2, since: 8000, upgrades: { ctrl_x: counts(1, 1, 0, 0, 1, 2) } }, `legacy-${season}`);
      assert.deepEqual(await store.loadStats(season), {
        '0.2.2': { runs: 3, since: 3000, upgrades: { ctrl_x: counts(3, 1, 1, 0, 2, 3) } },
      });
      assert.equal(Number((await admin.query('SELECT runs FROM stat_runs WHERE season = $1', [season])).rows[0].runs), 1, '처음 표는 그대로');
    } finally {
      await store.close();
      await admin.end().catch(() => {});
    }
  });

  it('같은 묶음 id 로 다시 보내면 두 번 더하지 않는다 (확인 응답만 잃고 다시 보낸 경우)', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const d = { runs: 2, since: 7, upgrades: { regex: counts(3, 1, 1, 0, 2, 5) } };
      await store.addStats(season, '0.2.3', d, `same-${season}`);
      await store.addStats(season, '0.2.3', d, `same-${season}`);
      const got = (await store.loadStats(season))['0.2.3']!;
      assert.deepEqual([got.runs, got.upgrades.regex!.offered], [2, 3]);
      await store.addStats(season, '0.2.3', d, `other-${season}`);
      assert.equal((await store.loadStats(season))['0.2.3']!.runs, 4, '다른 묶음은 더한다');
    } finally {
      await store.close();
    }
  });

  it('지금 게임에 없는 아이템이나 이상한 버전의 줄은 읽을 때 건너뛴다', async () => {
    const admin = new pg.Client({ connectionString: URL! });
    await admin.connect();
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      await store.addStats(season, '0.2.3', { runs: 1, since: 1, upgrades: { regex: counts(1, 1, 0, 0, 1, 1) } }, `b-${season}`);
      await admin.query("INSERT INTO upgrade_stats_by_version (season, version, upgrade_id, offered) VALUES ($1, '0.2.3', 'removed_weapon', 5), ($1, 'x.y', 'regex', 5)", [season]);
      const got = await store.loadStats(season);
      assert.deepEqual(Object.keys(got), ['0.2.3']);
      assert.deepEqual(Object.keys(got['0.2.3']!.upgrades), ['regex']);
      assert.equal(got['0.2.3']!.upgrades.regex!.offered, 1);
    } finally {
      await store.close();
      await admin.end().catch(() => {});
    }
  });
});

describe('PostgreSQL 저장소: 기록의 게임 버전', { skip: skipAll }, () => {
  it('기록에 게임 버전이 남고 돌아온다. 버전을 남기기 전의 기록은 버전 없이 돌아온다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      await store.save(run(season, { id: `v-${season}`, time: 300, version: '0.2.3' }));
      await store.save(run(season, { id: `nov-${season}`, time: 200 }));
      assert.deepEqual((await store.load('solo', season, 5)).map((r) => [r.id, r.version]), [[`v-${season}`, '0.2.3'], [`nov-${season}`, undefined]]);
    } finally {
      await store.close();
    }
  });

  it('app_version 열이 없던 예전 테이블에도 열이 더해지고, 그 전에 있던 기록은 그대로 읽힌다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    try {
      const setup = await createPostgresStore(db.url);
      await setup.save(run(0, { id: 'old', time: 120, itemsBy: [[{ id: 'coffee', level: 2 }]], killsBy: [3] }));
      await setup.close();
      const admin = new pg.Client({ connectionString: db.url });
      await admin.connect();
      await admin.query('ALTER TABLE leaderboard_runs DROP COLUMN app_version'); // 예전 운영 테이블 모양
      await admin.end();
      const store = await createPostgresStore(db.url);
      try {
        const rows = await store.load('solo', 0, 5);
        assert.deepEqual(rows.map((r) => [r.id, r.version, r.itemsBy, r.killsBy]), [['old', undefined, [[{ id: 'coffee', level: 2 }]], [3]]]);
        await store.save(run(0, { id: 'new', time: 60, version: '0.2.2' }));
        assert.deepEqual((await store.load('solo', 0, 5)).map((r) => [r.id, r.version]), [['old', undefined], ['new', '0.2.2']]);
      } finally {
        await store.close();
      }
    } finally {
      await db.drop();
    }
  });
});

describe('PostgreSQL 저장소: 개인별 기여도', { skip: skipAll }, () => {
  it('개인별 처치 수가 이름과 같은 순서로 저장되고 돌아온다. 없는 기록은 없는 대로 돌아온다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      await store.save(run(season, { board: 'coop', names: ['많이', '적게', '중간'], killsBy: [40, 0, 7], kills: 47, time: 300 }));
      await store.save(run(season, { board: 'coop', names: ['예전', '기록'], time: 200 }));
      const rows = await store.load('coop', season, 5);
      assert.deepEqual(rows.map((r) => [r.names, r.killsBy]), [[['많이', '적게', '중간'], [40, 0, 7]], [['예전', '기록'], undefined]]);
    } finally {
      await store.close();
    }
  });

  it('열이 없던 예전 테이블에도 열이 더해지고, 그 전에 있던 기록은 그대로 읽힌다', async () => {
    const season = newSeason();
    const admin = new pg.Client({ connectionString: URL! });
    await admin.connect();
    try {
      // 예전 서버가 만든 테이블 모양으로 되돌리고, 예전 방식으로 한 줄 넣어 둔다
      await admin.query('CREATE TABLE IF NOT EXISTS leaderboard_runs (id text PRIMARY KEY, board text NOT NULL, season integer NOT NULL, names text[] NOT NULL, time integer NOT NULL, kills integer NOT NULL, level integer NOT NULL, paused_seconds integer NOT NULL, ended_at bigint NOT NULL)');
      await admin.query('ALTER TABLE leaderboard_runs DROP COLUMN IF EXISTS member_kills');
      await admin.query('INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at) VALUES ($1, $2, $3, $4, 120, 9, 2, 0, 1700000000000)', [`old-${season}`, 'coop', season, ['옛날', '사람']]);
      const store = await createPostgresStore(URL!);
      try {
        const before = await store.load('coop', season, 5);
        assert.deepEqual(before.map((r) => [r.id, r.names, r.killsBy]), [[`old-${season}`, ['옛날', '사람'], undefined]]);
        await store.save(run(season, { id: `new-${season}`, board: 'coop', names: ['새', '기록'], killsBy: [3, 1], kills: 4, time: 130 }));
        const after = await store.load('coop', season, 5);
        assert.deepEqual(after.map((r) => [r.id, r.killsBy]), [[`new-${season}`, [3, 1]], [`old-${season}`, undefined]]);
      } finally {
        await store.close();
      }
      const cols = await admin.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'leaderboard_runs' AND column_name = 'member_kills'");
      assert.equal(cols.rowCount, 1);
    } finally {
      await admin.end().catch(() => {});
    }
  });
});

describe('PostgreSQL 저장소: 개인별 아이템', { skip: skipAll }, () => {
  it('사람별 아이템이 이름과 같은 순서로 저장되고 돌아온다. 없는 기록은 없는 대로 돌아온다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const itemsBy = [[{ id: 'console_log' as const, level: 3 }, { id: 'coffee' as const, level: 2 }], []];
      await store.save(run(season, { board: 'coop', names: ['가', '나'], killsBy: [4, 1], itemsBy, kills: 5, time: 300 }));
      await store.save(run(season, { board: 'coop', names: ['예전', '기록'], time: 200 }));
      const rows = await store.load('coop', season, 5);
      assert.deepEqual(rows.map((r) => r.itemsBy), [itemsBy, undefined]);
    } finally {
      await store.close();
    }
  });

  it('member_items 열이 없던 테이블에도 열이 더해지고, 예전 기록은 아이템 없이 읽힌다. DB 에 이상한 값이 있어도 걸러 낸다', async () => {
    const season = newSeason();
    const admin = new pg.Client({ connectionString: URL! });
    await admin.connect();
    try {
      await admin.query('ALTER TABLE leaderboard_runs DROP COLUMN IF EXISTS member_items');
      await admin.query('INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at) VALUES ($1, $2, $3, $4, 120, 9, 2, 0, 1700000000000)', [`old-${season}`, 'solo', season, ['옛날']]);
      const store = await createPostgresStore(URL!);
      try {
        assert.deepEqual((await store.load('solo', season, 5)).map((r) => [r.id, r.itemsBy]), [[`old-${season}`, undefined]]);
        await admin.query(`UPDATE leaderboard_runs SET member_items = $1 WHERE id = $2`, [JSON.stringify([[{ id: 'coffee', level: 99 }, { id: 'rubber_duck', level: 1 }]]), `old-${season}`]);
        assert.deepEqual((await store.load('solo', season, 5)).map((r) => r.itemsBy), [[[{ id: 'rubber_duck', level: 1 }]]]);
      } finally {
        await store.close();
      }
    } finally {
      await admin.end().catch(() => {});
    }
  });
});

describe('PostgreSQL 저장소: 캐릭터 (0.9.0)', { skip: skipAll }, () => {
  it('사람별 캐릭터가 이름과 같은 순서로 저장되고 돌아온다. 이 값을 남기기 전의 기록은 없는 대로 돌아온다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      await store.save(run(season, { board: 'coop', names: ['가', '나'], killsBy: [4, 1], charsBy: ['senior', 'startup'], kills: 5, time: 300 }));
      await store.save(run(season, { board: 'coop', names: ['예전', '기록'], time: 200 }));
      const rows = await store.load('coop', season, 5);
      assert.deepEqual(rows.map((r) => r.charsBy), [['senior', 'startup'], undefined]);
      assert.ok(!('charsBy' in rows[1]!), '없는 기록에는 키가 없다');
    } finally {
      await store.close();
    }
  });

  it('member_chars 열이 없던 예전 테이블(0.8.x)에도 열이 더해지고, 예전 기록은 하나도 빠지지 않고 그대로 읽힌다. 이상한 값이면 캐릭터만 뺀다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    const admin = new pg.Client({ connectionString: db.url });
    try {
      const setup = await createPostgresStore(db.url);
      await setup.save(run(0, { id: 'old', time: 120, startsBy: ['rollback'], killsBy: [3], version: '0.8.0' }));
      await setup.close();
      await admin.connect();
      await admin.query('ALTER TABLE leaderboard_runs DROP COLUMN member_chars'); // 0.8.x 운영 테이블 모양
      // 0.8.x 서버가 열 이름을 적어서 넣는 방식 그대로
      await admin.query(
        "INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at, member_kills, member_items, app_version, member_starts) VALUES ('old2', 'solo', 0, $1, 110, 1, 1, 0, 1700000000000, $2, NULL, '0.8.0', $3)",
        [['옛'], [1], ['firewall']],
      );
      const store = await createPostgresStore(db.url);
      try {
        const before = await store.load('solo', 0, 5);
        assert.deepEqual(
          before.map((r) => [r.id, r.charsBy, r.startsBy, r.killsBy, r.version]),
          [
            ['old', undefined, ['rollback'], [3], '0.8.0'],
            ['old2', undefined, ['firewall'], [1], '0.8.0'],
          ],
          '예전 기록은 그대로',
        );
        await store.save(run(0, { id: 'new', time: 100, charsBy: ['devops'] }));
        await admin.query("UPDATE leaderboard_runs SET member_chars = $1 WHERE id = 'old'", [['ceo']]);
        const after = await store.load('solo', 0, 5);
        assert.deepEqual(after.map((r) => [r.id, r.charsBy]), [['old', undefined], ['old2', undefined], ['new', ['devops']]]);
        // 예전 서버(열 이름을 적어서 쓴다)가 새 열을 모른 채 넣어도 된다 (되돌려 배포하는 경우)
        await admin.query("INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at) VALUES ('rollback', 'solo', 0, '{x}', 90, 1, 1, 0, 1)");
        assert.equal((await store.load('solo', 0, 5)).find((r) => r.id === 'rollback')!.charsBy, undefined);
      } finally {
        await store.close();
      }
    } finally {
      await admin.end().catch(() => {});
      await db.drop();
    }
  });
});

describe('PostgreSQL 저장소: 결정과 전면 장애 (1.2.0)', { skip: skipAll }, () => {
  /** 1.1.1 이 만든 표의 모양: 두 열이 없다 */
  const to111 = 'ALTER TABLE leaderboard_runs DROP COLUMN member_adrs, DROP COLUMN sev1';
  /** 1.1.1 서버가 열 이름을 적어서 넣는 방식 그대로 */
  const INSERT_111 = `INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at, member_kills, member_items, app_version, member_starts, member_chars)
    VALUES ($1, 'solo', $2, $3, $4, $5, 9, 0, $6, $7, $8, '1.1.1', $9, $10)`;

  it('두 열이 없던 1.1.1 의 테이블에서 켜면 열만 더해지고, 예전 기록은 하나도 빠지지 않고 같은 순서로 읽힌다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    const admin = new pg.Client({ connectionString: db.url });
    try {
      await (await createPostgresStore(db.url)).load('solo', 1, 1);
      await admin.connect();
      await admin.query(to111);
      // 30분을 넘긴 판과 못 넘긴 판, 동점까지 섞어서
      for (let i = 0; i < 60; i++) {
        const time = i % 3 === 0 ? STAGE_TIME + (i % 7) : 60 + (i % 11);
        await admin.query(INSERT_111, [`old${i}`, 1, [`사람${i}`], time, i % 5, 1_700_000_000_000 + (i % 4), [i % 5], JSON.stringify([[{ id: 'coffee', level: 2 }]]), ['rollback'], ['senior']]);
      }
      const raw = (await admin.query('SELECT * FROM leaderboard_runs ORDER BY id')).rows;
      const store = await createPostgresStore(db.url);
      try {
        const rows = await store.load('solo', 1, 100);
        assert.equal(rows.length, 60, '하나도 빠지지 않는다');
        assert.deepEqual(rows.map((r) => r.id), [...rows].sort(compareRuns).map((r) => r.id));
        for (const r of rows) assert.ok(!('adrsBy' in r) && !('sev1' in r) && r.charsBy?.[0] === 'senior' && r.itemsBy?.length === 1, r.id);
        // 저장된 값은 새 열이 NULL 인 것 말고는 그대로다
        const after = (await admin.query('SELECT * FROM leaderboard_runs ORDER BY id')).rows;
        assert.deepEqual(after, raw.map((r) => ({ ...r, member_adrs: null, sev1: null })));
        await store.save(run(1, { id: 'new', names: ['새'], time: STAGE_TIME, kills: 99, adrsBy: [['yolo', 'tdd']], sev1: true, version: '1.2.0' }));
        const [top] = await store.load('solo', 1, 1);
        assert.deepEqual([top!.id, top!.adrsBy, top!.sev1], ['new', [['yolo', 'tdd']], true]);
        // 되돌려 배포한 1.1.1 이 두 열을 모른 채 넣고 읽어도 된다
        await admin.query(INSERT_111, ['rollback', 1, ['되돌림'], 50, 1, 1, [1], null, ['rollback'], ['senior']]);
        assert.equal((await store.load('solo', 1, 100)).length, 62);
        // 이상한 값이면 그것만 뺀다
        await admin.query("UPDATE leaderboard_runs SET member_adrs = $1, sev1 = false WHERE id = 'new'", [JSON.stringify([['yolo', 'gone', 'yolo'], ['gc']])]);
        assert.deepEqual((await store.load('solo', 1, 1)).map((r) => [r.id, 'adrsBy' in r, 'sev1' in r]), [['new', false, false]]);
        await admin.query("UPDATE leaderboard_runs SET member_adrs = $1 WHERE id = 'new'", [JSON.stringify([['yolo', 'gone', 'yolo']])]);
        assert.deepEqual((await store.load('solo', 1, 1))[0]!.adrsBy, [['yolo']]);
      } finally {
        await store.close();
      }
    } finally {
      await admin.end().catch(() => {});
      await db.drop();
    }
  });
});

describe('PostgreSQL 저장소: 시작 무기 (0.4.0)', { skip: skipAll }, () => {
  const counts = (offered: number, picked: number, autoPicked = 0, chest = 0, finalOwned = 0, finalLevelSum = 0, started = 0) => ({ offered, picked, autoPicked, chest, finalOwned, finalLevelSum, started });

  it('사람별 시작 무기가 이름과 같은 순서로 저장되고 돌아온다. 이 값을 남기기 전의 기록은 없는 대로 돌아온다', async () => {
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      await store.save(run(season, { board: 'coop', names: ['가', '나'], killsBy: [4, 1], startsBy: ['rollback', 'firewall'], kills: 5, time: 300 }));
      await store.save(run(season, { board: 'coop', names: ['예전', '기록'], time: 200 }));
      const rows = await store.load('coop', season, 5);
      assert.deepEqual(rows.map((r) => r.startsBy), [['rollback', 'firewall'], undefined]);
      assert.ok(!('startsBy' in rows[1]!), '없는 기록에는 키가 없다');
    } finally {
      await store.close();
    }
  });

  it('member_starts 열이 없던 예전 테이블(0.3.x)에도 열이 더해지고, 예전 기록은 하나도 빠지지 않고 그대로 읽힌다. 이상한 값이면 시작 무기만 뺀다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    const admin = new pg.Client({ connectionString: db.url });
    try {
      const setup = await createPostgresStore(db.url);
      await setup.save(run(0, { id: 'old', time: 120, itemsBy: [[{ id: 'coffee', level: 2 }]], killsBy: [3], version: '0.3.5' }));
      await setup.close();
      await admin.connect();
      await admin.query('ALTER TABLE leaderboard_runs DROP COLUMN member_starts'); // 0.3.x 운영 테이블 모양
      // 0.3.x 서버가 열 이름을 적어서 넣는 방식 그대로
      await admin.query(
        "INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at, member_kills, member_items, app_version) VALUES ('old2', 'solo', 0, $1, 110, 1, 1, 0, 1700000000000, $2, NULL, '0.3.4')",
        [['옛'], [1]],
      );
      const store = await createPostgresStore(db.url);
      try {
        const before = await store.load('solo', 0, 5);
        assert.deepEqual(
          before.map((r) => [r.id, r.startsBy, r.itemsBy, r.killsBy, r.version]),
          [
            ['old', undefined, [[{ id: 'coffee', level: 2 }]], [3], '0.3.5'],
            ['old2', undefined, undefined, [1], '0.3.4'],
          ],
          '예전 기록은 그대로',
        );
        await store.save(run(0, { id: 'new', time: 100, startsBy: ['ai_agent'] }));
        // DB 에 이상한 값(진화한 무기)이 있으면 시작 무기만 빠진다. 지금 후보가 아닌 무기(핫픽스)는 진화하지 않은 무기라 받는다
        await admin.query("UPDATE leaderboard_runs SET member_starts = $1 WHERE id = 'old'", [['debugger']]);
        await admin.query("UPDATE leaderboard_runs SET member_starts = $1 WHERE id = 'old2'", [['hotfix']]);
        const after = await store.load('solo', 0, 5);
        assert.deepEqual(after.map((r) => [r.id, r.startsBy]), [['old', undefined], ['old2', ['hotfix']], ['new', ['ai_agent']]]);
        // 예전 서버(열 이름을 적어서 쓴다)가 새 열을 모른 채 넣어도 된다 (되돌려 배포하는 경우)
        await admin.query("INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at) VALUES ('rollback', 'solo', 0, '{x}', 90, 1, 1, 0, 1)");
        assert.equal((await store.load('solo', 0, 5)).find((r) => r.id === 'rollback')!.startsBy, undefined);
      } finally {
        await store.close();
      }
    } finally {
      await admin.end().catch(() => {});
      await db.drop();
    }
  });

  it('통계: 시작 무기로 고른 횟수(started)를 더하고 읽는다. started 열이 없던 예전 표에도 열이 더해지고, 이미 있던 줄은 0 으로 읽힌다', async (t) => {
    const db = await freshDb();
    if (!db) return t.skip('CREATE DATABASE 권한이 없어 건너뜁니다');
    const admin = new pg.Client({ connectionString: db.url });
    try {
      const setup = await createPostgresStore(db.url);
      await setup.addStats(0, '0.3.5', { runs: 1, since: 10, upgrades: { console_log: counts(2, 1, 0, 0, 1, 2) } }, 'b-old');
      await setup.close();
      await admin.connect();
      await admin.query('ALTER TABLE upgrade_stats_by_version DROP COLUMN started'); // 0.3.x 운영 표 모양
      // 0.3.x 서버가 열 이름을 적어서 더하는 방식 그대로
      await admin.query("INSERT INTO upgrade_stats_by_version (season, version, upgrade_id, offered, picked) VALUES (0, '0.3.5', 'regex', 3, 1)");
      const store = await createPostgresStore(db.url);
      try {
        const old = { '0.3.5': { runs: 1, since: 10, upgrades: { console_log: counts(2, 1, 0, 0, 1, 2), regex: counts(3, 1) } } };
        assert.deepEqual(await store.loadStats(0), old, '예전 줄은 started 0');
        await store.addStats(0, '0.4.0', { runs: 2, since: 20, upgrades: { rollback: counts(1, 1, 0, 0, 2, 3, 2) } }, 'b-new');
        await store.addStats(0, '0.4.0', { runs: 1, since: 30, upgrades: { rollback: counts(0, 0, 0, 0, 1, 1, 1), firewall: counts(0, 0, 0, 0, 0, 0, 1) } }, 'b-new2');
        const got = await store.loadStats(0);
        assert.deepEqual(got['0.4.0'], { runs: 3, since: 20, upgrades: { rollback: counts(1, 1, 0, 0, 3, 4, 3), firewall: counts(0, 0, 0, 0, 0, 0, 1) } });
        assert.deepEqual(got['0.3.5'], old['0.3.5'], '버전이 섞이지 않는다');
        const cols = await admin.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'upgrade_stats_by_version' AND column_name = 'started'");
        assert.equal(cols.rowCount, 1);
      } finally {
        await store.close();
      }
    } finally {
      await admin.end().catch(() => {});
      await db.drop();
    }
  });
});

describe('PostgreSQL 저장소: 서버가 뜰 때 테이블을 막지 않는다', { skip: skipAll }, () => {
  it('열과 인덱스가 이미 있으면, 다른 연결이 테이블을 읽거나 쓰는 중이어도 기다리지 않고 바로 준비된다', async () => {
    // 테이블·열·인덱스를 먼저 만들어 둔다
    const first = await createPostgresStore(URL!);
    const season = newSeason();
    await first.save(run(season, { time: 50 }));
    await first.close();
    // 다른 연결이 트랜잭션을 연 채로 읽고(ACCESS SHARE) 쓴(ROW EXCLUSIVE) 뒤 끝내지 않는다:
    // 뜰 때마다 ALTER TABLE(테이블 전체 잠금)이나 CREATE INDEX(쓰기 잠금)를 실행했다면 여기서 줄을 서게 된다
    const busy = new pg.Client({ connectionString: URL! });
    await busy.connect();
    try {
      await busy.query('BEGIN');
      await busy.query('SELECT count(*) FROM leaderboard_runs');
      await busy.query("INSERT INTO leaderboard_runs (id, board, season, names, time, kills, level, paused_seconds, ended_at) VALUES ($1, 'solo', $2, '{x}', 40, 1, 1, 0, 1)", [`busy-${season}`, season]);
      const store = await createPostgresStore(URL!, { statementTimeoutMs: 1500 });
      try {
        const t0 = Date.now();
        await store.save(run(season, { time: 60, killsBy: [5] }));
        const rows = await store.load('solo', season, 5);
        assert.ok(Date.now() - t0 < 1000, `${Date.now() - t0}ms`);
        assert.deepEqual(rows.map((r) => r.time), [60, 50], '아직 끝나지 않은 다른 연결의 기록은 보이지 않는다');
      } finally {
        await store.close();
      }
      await busy.query('ROLLBACK');
    } finally {
      await busy.end().catch(() => {});
    }
  });

  it('열을 더해야 하는데 테이블이 잠겨 있으면 오래 버티지 않고 물러나고, 풀린 뒤에 다시 하면 된다', async () => {
    const season = newSeason();
    const admin = new pg.Client({ connectionString: URL! });
    const busy = new pg.Client({ connectionString: URL! });
    await admin.connect();
    await busy.connect();
    try {
      await admin.query('ALTER TABLE leaderboard_runs DROP COLUMN IF EXISTS member_kills');
      await busy.query('BEGIN');
      await busy.query('SELECT count(*) FROM leaderboard_runs');
      const store = await createPostgresStore(URL!);
      try {
        const t0 = Date.now();
        await assert.rejects(store.save(run(season, { time: 70, killsBy: [1] })), (err: Error & { code?: string }) => err.code === '55P03');
        assert.ok(Date.now() - t0 < 6000, `잠금을 ${Date.now() - t0}ms 기다렸다`);
        await busy.query('ROLLBACK');
        await store.save(run(season, { time: 70, killsBy: [1] }));
        assert.deepEqual((await store.load('solo', season, 5)).map((r) => [r.time, r.killsBy]), [[70, [1]]]);
      } finally {
        await store.close();
      }
    } finally {
      await busy.end().catch(() => {});
      await admin.end().catch(() => {});
    }
  });
});

describe('PostgreSQL 저장소: 연결 풀러와 시간 제한', { skip: skipAll }, () => {
  it('가짜 풀러는 statement_timeout 을 접속 매개변수로 보내는 연결을 거부한다 (아래 테스트가 헛돌지 않는다는 확인)', async () => {
    const pooler = await startPooler(targetOf());
    const client = new pg.Client({ connectionString: through(pooler.port), statement_timeout: 1000 });
    client.on('error', () => {});
    try {
      await assert.rejects(client.connect(), /unsupported startup parameter: statement_timeout/);
      assert.deepEqual(pooler.refused, ['statement_timeout']);
    } finally {
      await client.end().catch(() => {});
      await pooler.close();
    }
  });

  it('풀링 주소(PgBouncer) 뒤에서도 접속해서 테이블을 만들고 저장·조회하고, 아이템 통계도 더하고 읽는다', async () => {
    const pooler = await startPooler(targetOf());
    const store = await createPostgresStore(through(pooler.port));
    try {
      const season = newSeason();
      await store.save(run(season, { id: `pooled-${season}`, time: 77 }));
      await store.save(run(season, { id: `pooled-${season}`, time: 99 }));
      const rows = await store.load('solo', season, 5);
      assert.deepEqual(rows.map((r) => [r.id, r.time]), [[`pooled-${season}`, 77]]);
      await store.addStats(season, '0.2.3', { runs: 1, since: 9, upgrades: { coffee: { offered: 2, picked: 1, autoPicked: 0, chest: 0, finalOwned: 1, finalLevelSum: 2, started: 0 } } }, `batch-5-${season}`);
      assert.equal((await store.loadStats(season))['0.2.3']!.upgrades.coffee!.picked, 1);
      assert.ok((await store.seasons()).includes(season));
      assert.deepEqual(pooler.refused, [], '풀러가 거부하는 접속 매개변수를 보내지 않는다');
    } finally {
      await store.close();
      await pooler.close();
    }
  });

  it('DB 쪽 시간 제한은 그대로 걸린다: 잠긴 테이블에 막힌 저장은 제한 시간 뒤에 오류로 끝나고, 풀린 뒤에는 다시 된다', async () => {
    const store = await createPostgresStore(URL!, { statementTimeoutMs: 400 });
    const blocker = new pg.Client({ connectionString: URL! });
    await blocker.connect();
    try {
      const season = newSeason();
      await store.save(run(season, { time: 50 })); // 테이블을 만들어 둔다
      await blocker.query('BEGIN');
      await blocker.query('LOCK TABLE leaderboard_runs IN ACCESS EXCLUSIVE MODE');
      const t0 = Date.now();
      await assert.rejects(store.save(run(season, { time: 60 })), (err: Error & { code?: string }) => err.code === '57014');
      assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0}ms`);
      await blocker.query('ROLLBACK');
      await store.save(run(season, { time: 70 }));
      assert.deepEqual((await store.load('solo', season, 5)).map((r) => r.time), [70, 50]);
    } finally {
      await blocker.end().catch(() => {});
      await store.close();
    }
  });
});

/**
 * 풀은 빌려준 연결에서 'error' 리스너를 뗀다. 그 자리에 리스너가 없으면 작업 도중의 끊김이 처리되지 않은 예외가 되어
 * 서버 프로세스가 죽고, 진행 중인 모든 판이 사라진다 (1.0.0 까지 그랬다).
 */
describe('PostgreSQL 저장소: 작업 도중 연결이 비정상으로 끊기는 상황', () => {
  // 진짜 DB 없이도 늘 도는 확인: 접속만 받아 주고, 첫 쿼리가 오면 답하지 않고 끊는 가짜 DB
  for (const how of HOWS) {
    it(`쿼리를 하던 연결이 끊겨도(${how}) 프로세스는 죽지 않고 그 작업만 reject 된다. 끊긴 연결은 다시 쓰지 않는다`, async (t) => {
      const crashes = watchCrashes();
      const logs = lostLogs(t);
      let opened = 0;
      const db = net.createServer((client) => {
        opened++;
        client.on('error', () => {});
        // AuthenticationOk + ReadyForQuery(대기 중)
        client.once('data', () => {
          client.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
          client.once('data', () => cutSocket(client, how));
        });
      });
      await new Promise<void>((res) => db.listen(0, '127.0.0.1', res));
      const store = await createPostgresStore(`postgres://tester:hidden-pw@127.0.0.1:${(db.address() as net.AddressInfo).port}/hidden-db`);
      try {
        for (let n = 1; n <= 3; n++) {
          await assert.rejects(store.save(run(1)), /Connection terminated unexpectedly|ECONNRESET/);
          await sleep(20);
          assert.equal(opened, n, '끊긴 연결을 풀에 돌려주지 않고 새로 연결한다');
          assert.equal(logs().length, n, '로그는 끊긴 연결마다 한 줄');
        }
        assert.doesNotMatch(logs().join('\n'), /hidden|tester|127\.0\.0\.1/, '주소·이름·비밀번호를 로그에 남기지 않는다');
        assert.deepEqual(crashes.events, []);
      } finally {
        await store.close();
        await new Promise<void>((res) => db.close(() => res()));
        crashes.stop();
      }
    });
  }

  for (const how of HOWS) {
    it(`어느 작업을 하다 끊겨도(${how}) 그 작업만 reject 되고, 다시 하면 된다`, { skip: skipAll }, async (t) => {
      const crashes = watchCrashes();
      const logs = lostLogs(t);
      const season = newSeason();
      const saved = run(season);
      const counts = { runs: 1, since: 9, upgrades: {} };
      let marker = '';
      const cutter = await startCutter(targetOf(), how, (d, from) => {
        if (from !== 'server' || !marker || !d.includes(marker)) return false;
        marker = ''; // 한 번만 끊는다
        return true;
      });
      const store = await createPostgresStore(through(cutter.port));
      try {
        // [끊을 문장, 작업]. 테이블 준비는 처음 한 번만 하므로 맨 앞에 둔다
        const steps: [string, () => Promise<unknown>][] = [
          ['CREATE TABLE IF NOT EXISTS leaderboard_runs', () => store.load('solo', season, 5)],
          ['INSERT INTO leaderboard_runs', () => store.save(saved)],
          ['FROM leaderboard_runs WHERE board', () => store.load('solo', season, 5)],
          ['SELECT DISTINCT season', () => store.seasons()],
          ['INSERT INTO stat_runs_by_version', () => store.addStats(season, '1.0.0', counts, `cut-${season}`)],
          ['FROM upgrade_stats_by_version', () => store.loadStats(season)],
        ];
        for (const [i, [sql, work]] of steps.entries()) {
          marker = sql;
          await assert.rejects(work(), /Connection terminated unexpectedly|ECONNRESET/, sql);
          assert.equal(marker, '', `${sql} 에서 끊었다`);
          await work();
          assert.equal(logs().length, i + 1, `${sql}: 로그는 끊긴 연결마다 한 줄`);
        }
        assert.equal(cutter.opened(), steps.length + 1, '끊긴 연결만 새로 연결하고, 멀쩡한 연결은 이어서 쓴다');
        assert.deepEqual(await store.load('solo', season, 5), [saved]);
        assert.equal((await store.loadStats(season))['1.0.0']!.runs, 1, '반만 더한 통계는 되돌려지고 한 번만 더해진다');
        assert.deepEqual(crashes.events, []);
      } finally {
        await store.close();
        await cutter.close();
        crashes.stop();
      }
    });

    it(`저장은 끝났는데 확인 응답을 받기 전에 끊겨도(${how}) Leaderboard 가 다시 시도하고, 기록은 하나만 남는다`, { skip: skipAll }, async (t) => {
      const crashes = watchCrashes();
      const logs = lostLogs(t);
      const season = newSeason();
      let armed = false;
      let committing = false;
      let cuts = 0;
      const cutter = await startCutter(targetOf(), how, (d, from) => {
        if (from === 'server') {
          if (armed && d.includes('COMMIT')) committing = true;
          return false;
        }
        if (!committing) return false;
        armed = committing = false;
        cuts++;
        return true;
      });
      const lb = new Leaderboard(await createPostgresStore(through(cutter.port)), season);
      const direct = await createPostgresStore(URL!);
      try {
        await lb.init();
        await lb.seasons(); // 뒤에서 읽는 시즌 목록까지 끝난 뒤에 끊을 준비를 한다
        armed = true;
        assert.equal(lb.record({ id: `cut-${season}`, board: 'solo', names: ['가'], time: 120, kills: 1, level: 2, pausedSeconds: 0, endedAt: 1_700_000_000_000 }), 1);
        for (let i = 0; i < 100 && cuts === 0; i++) await sleep(10);
        await sleep(50);
        assert.equal(lb.unsaved, 1, '확인 응답을 못 받았으니 아직 저장하지 못한 것으로 친다');
        assert.equal((await direct.load('solo', season, 5)).length, 1, 'DB 에는 이미 저장됐다');
        for (let i = 0; i < 40 && lb.unsaved > 0; i++) await sleep(100); // 재시도는 1초 뒤
        assert.equal(lb.unsaved, 0);
        assert.deepEqual((await direct.load('solo', season, 5)).map((r) => r.id), [`cut-${season}`]);
        assert.equal(cuts, 1);
        assert.equal(logs().length, 1);
        assert.deepEqual(crashes.events, []);
      } finally {
        await lb.close();
        await direct.close();
        await cutter.close();
        crashes.stop();
      }
    });

    it(`쉬는 연결이 끊기면(${how}) 로그를 한 줄만 남기고, 다음 저장은 새로 연결해서 한다`, { skip: skipAll }, async (t) => {
      const crashes = watchCrashes();
      const logs = lostLogs(t);
      const season = newSeason();
      const cutter = await startCutter(targetOf(), how);
      const store = await createPostgresStore(through(cutter.port));
      try {
        for (let n = 1; n <= 2; n++) {
          await store.save(run(season, { time: 100 - n }));
          assert.equal(cutter.opened(), n);
          cutter.cutAll();
          for (let i = 0; i < 100 && logs().length < n; i++) await sleep(10);
          await sleep(50); // 같은 끊김으로 한 줄이 더 나오지 않는지 잠시 본다
          assert.equal(logs().length, n);
        }
        assert.deepEqual((await store.load('solo', season, 5)).map((r) => r.time), [99, 98]);
        assert.deepEqual(crashes.events, []);
      } finally {
        await store.close();
        await cutter.close();
        crashes.stop();
      }
    });
  }
});

describe('PostgreSQL 저장소: DB 가 꺼지는 상황', { skip: skipCtl }, () => {
  it('시작할 때 DB 가 꺼져 있어도 만들어지고, load 는 reject 하다가 켜지면 성공한다', async () => {
    const crashes = watchCrashes();
    ctl('stop');
    let store;
    try {
      store = await createPostgresStore(URL!); // DB 없이도 즉시 돌아온다
      const season = newSeason();
      await assert.rejects(store.load('solo', season, 10));
      await assert.rejects(store.save(run(season)));
      ctl('start');
      const r = run(season);
      await store.save(r);
      assert.deepEqual(await store.load('solo', season, 10), [r]);
      await sleep(200);
      assert.deepEqual(crashes.events, []);
    } finally {
      ctl('start');
      await store?.close();
      crashes.stop();
    }
  });

  it('저장 사이에 DB 가 꺼졌다 켜져도 오류 없이 이어진다', async () => {
    const crashes = watchCrashes();
    const store = await createPostgresStore(URL!);
    try {
      const season = newSeason();
      const a = run(season, { time: 300 });
      await store.save(a); // 연결 하나가 풀에서 쉬는 상태가 된다
      ctl('stop'); // 쉬는 연결이 서버 쪽에서 끊긴다 → 풀의 'error' 이벤트
      await sleep(300);
      await assert.rejects(store.save(run(season)));
      ctl('start');
      const b = run(season, { time: 200 });
      await store.save(b);
      assert.deepEqual(await store.load('solo', season, 10), [a, b]);
      await sleep(300);
      assert.deepEqual(crashes.events, []);
    } finally {
      ctl('start');
      await store.close();
      crashes.stop();
    }
  });

  it('Leaderboard 는 DB 가 꺼져 있는 동안 기록하고, 켜지면 재시도로 저장한다', async () => {
    const season = newSeason();
    const lb = new Leaderboard(await createPostgresStore(URL!), season);
    await lb.init();
    ctl('stop');
    const rank = lb.record({ id: `down-${season}`, board: 'solo', names: ['가'], time: 120, kills: 1, level: 2, pausedSeconds: 0, endedAt: 1_700_000_000_000 });
    assert.equal(rank, 1); // 순위는 메모리에서 바로 나온다
    await sleep(500);
    assert.equal(lb.unsaved, 1);
    ctl('start');
    // 재시도는 1초 뒤
    for (let i = 0; i < 40 && lb.unsaved > 0; i++) await sleep(250);
    assert.equal(lb.unsaved, 0);
    await lb.close();
    const check = await createPostgresStore(URL!);
    try {
      assert.equal((await check.load('solo', season, 5)).length, 1);
    } finally {
      await check.close();
    }
  });
});
