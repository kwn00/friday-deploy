import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { PROTOCOL_VERSION, type GameMode, type ServerMsg } from '@friday-deploy/shared';

/** 종료 신호(SIGTERM) 처리는 진입점(index.ts)에 있어 단위로 떼어 낼 수 없다: 서버를 실제로 띄워서 확인한다 (저장소 없이) */

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('SIGTERM: 하던 사람에게 결과와 까닭을, 대기실에는 까닭을 보내고 1012 로 닫은 뒤 곧 끝난다 (저장소가 없어도)', { skip: process.platform === 'win32' && '윈도우에는 SIGTERM 이 없다' }, async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DATABASE_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += String(d)));
  child.stderr.on('data', (d) => (log += String(d)));
  let exitedAt = 0;
  const exit = new Promise<number | null>((r) => child.once('exit', (code) => ((exitedAt = Date.now()), r(code))));
  try {
    const base = `127.0.0.1:${port}`;
    const session = (): Promise<Response> => fetch(`http://${base}/api/session`, { method: 'POST' });
    for (let i = 0; !log.includes('http://localhost'); i++) {
      assert.ok(i < 300, `서버가 뜨지 않았다\n${log}`);
      await sleep(100);
    }
    const join = async (mode: GameMode): Promise<{ ws: WebSocket; msgs: ServerMsg[]; closed: Promise<[number, string]> }> => {
      const { token } = (await (await session()).json()) as { token: string };
      const ws = new WebSocket(`ws://${base}/ws`);
      const msgs: ServerMsg[] = [];
      ws.on('message', (d, binary) => void (binary || msgs.push(JSON.parse(String(d)) as ServerMsg)));
      const closed = new Promise<[number, string]>((r) => ws.on('close', (code, reason) => r([code, String(reason)])));
      await new Promise((r, no) => ws.once('open', r).once('error', no));
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token, name: mode, mode }));
      while (!msgs.some((m) => m.t === 'roster')) await sleep(10);
      return { ws, msgs, closed };
    };
    const solo = await join('solo');
    const lobby = await join('coop');
    await sleep(300);
    // 통신이 느린 화면: 종료 신호 뒤 0.6초 동안 아무것도 읽지 못한다. 서버는 이 화면이 닫힘에 답할 때까지 기다려 준다
    solo.ws.pause();
    setTimeout(() => solo.ws.resume(), 600);
    const at = Date.now();
    child.kill('SIGTERM');
    // 끝내는 동안 신호가 또 와도 하던 일을 마치고 끝난다
    setTimeout(() => child.kill('SIGTERM'), 200);
    assert.deepEqual(await solo.closed, [1012, 'restart']);
    assert.deepEqual(await lobby.closed, [1012, 'restart']);
    const over = solo.msgs.find((m) => m.t === 'over');
    assert.ok(over?.t === 'over' && over.restart === true, '닫히기 전에 결과를 받았다');
    assert.equal(over.place, undefined, '곧 사라질 메모리의 순위를 말하지 않는다');
    assert.ok(!lobby.msgs.some((m) => m.t === 'over'));
    assert.equal(await exit, 0);
    const took = exitedAt - at;
    assert.ok(took >= 550 && took < 3000, `느린 화면을 기다리되 곧 끝난다: ${took}ms`);
  } finally {
    child.kill('SIGKILL');
  }
});
