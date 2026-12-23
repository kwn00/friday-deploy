import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AdrMsg, TicketMsg } from '@friday-deploy/shared';
import { parseAdr, parseEvolved, parseTicket } from './messages';

const adr: AdrMsg = { t: 'adr', n: 2, choices: ['yolo', 'gc', 'micro'], timeout: 20, key: 1002, rerolls: 3, rerollable: true };
const ticket: TicketMsg = { t: 'ticket', state: 'new', kind: 'collect', points: [[10, -20], [300, 5], [-7, 0]], r: 26, left: 45, got: 0 };

test('messages: 결정(ADR)의 카드는 아는 것만, 하나라도 어긋나면 통째로 버린다', () => {
  assert.deepEqual(parseAdr(adr), adr);
  assert.deepEqual(parseAdr({ ...adr, extra: 1 }), adr, '모르는 칸은 옮기지 않는다');
  assert.deepEqual(parseAdr({ ...adr, choices: ['tdd'], rerollable: false })?.choices, ['tdd'], '남은 것이 적으면 한 장일 수도 있다');
  const bad: Record<string, unknown>[] = [
    { t: 'levelup' }, { n: 0 }, { n: 5, key: 1005 }, { n: 1.5 }, { key: 2 }, { choices: [] }, { choices: 'yolo' }, { choices: ['yolo', 'coffee'] }, { choices: ['__proto__'] },
    { choices: ['yolo', 'yolo'] }, { choices: ['yolo', 'gc', 'micro', 'tdd'] }, { timeout: -1 }, { timeout: 1e9 }, { timeout: Number.NaN }, { rerolls: 1e6 }, { rerolls: '3' }, { rerollable: 1 },
  ];
  for (const change of bad) assert.equal(parseAdr({ ...adr, ...change }), null, JSON.stringify(change));
  for (const raw of [null, undefined, 3, 'adr', []]) assert.equal(parseAdr(raw), null);
});

test('messages: 티켓의 자리와 진행은 정해진 범위의 정수만', () => {
  assert.deepEqual(parseTicket(ticket), ticket);
  assert.deepEqual(parseTicket({ ...ticket, state: 'done', kind: 'guard', points: [[1, 2]], r: 90, left: 0, got: 16 })?.got, 16);
  assert.equal(parseTicket({ ...ticket, state: 'off' })?.state, 'off');
  const bad: Record<string, unknown>[] = [
    { t: 'x' }, { state: 'won' }, { state: 'toString' }, { kind: 'nope' }, { points: [] }, { points: [[1]] }, { points: [[1, 2, 3]] }, { points: [[1, '2']] }, { points: [[1, Infinity]] }, { points: [[1.5, 0]] },
    { points: Array(5).fill([0, 0]) }, { points: {} }, { r: 0 }, { r: 1e6 }, { left: -1 }, { left: 46 }, { got: 17 }, { got: null },
  ];
  for (const change of bad) assert.equal(parseTicket({ ...ticket, ...change }), null, JSON.stringify(change));
  for (const raw of [null, undefined, 3, 'ticket', []]) assert.equal(parseTicket(raw), null);
});

test('messages: 동료의 진화는 아는 진화 무기일 때만', () => {
  assert.deepEqual(parseEvolved({ t: 'evolved', by: 3, id: 'debugger', x: 1 }), { t: 'evolved', by: 3, id: 'debugger' });
  for (const change of [{ t: 'chest' }, { by: -1 }, { by: '3' }, { by: 1.5 }, { id: 'console_log' }, { id: 'coffee' }, { id: '__proto__' }, { id: 7 }]) {
    assert.equal(parseEvolved({ t: 'evolved', by: 3, id: 'debugger', ...change }), null, JSON.stringify(change));
  }
  assert.equal(parseEvolved(null), null);
});
