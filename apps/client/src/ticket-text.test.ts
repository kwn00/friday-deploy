import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TICKETS, TICKET_KINDS, type TicketMsg } from '@friday-deploy/shared';
import { PAL } from './art';
import { EDGE_RANK } from './edge';
import { TICKET_ART } from './ticket-art';
import { rankedSpots, spotsOf, ticketNewText, ticketStepText } from './ticket-text';

const msg = (kind: TicketMsg['kind'], got: number): TicketMsg => ({ t: 'ticket', state: 'step', kind, points: [[100, 0], [-300, 0], [0, 50]].slice(0, TICKETS[kind].spots) as [number, number][], r: 26, left: 30, got });

test('티켓 문구: 이름과 할 일을 한 줄로, 자리를 들르면 다음에 할 일을', () => {
  assert.equal(ticketNewText('guard'), '🎫 서버 지키기: 원 안에서 8초 → 🎁 상자');
  for (const k of TICKET_KINDS) assert.ok([...ticketNewText(k)].length <= 28, `${k}: 폭 320 에서도 한 줄`);
  assert.equal(ticketStepText(msg('guard', 5)), null, '고리가 보여 준다');
  assert.equal(ticketStepText(msg('deliver', 1)), '📦 핫픽스를 받았어요. 이제 배달해요!');
  assert.equal(ticketStepText(msg('collect', 0b010)), '📜 로그를 모았어요. 2곳 남았어요');
  assert.equal(ticketStepText(msg('collect', 0b101)), '📜 로그를 모았어요. 1곳 남았어요');
});

test('남은 자리: 배달은 지금 갈 곳만 열려 있고, 수집은 들르지 않은 곳이 모두 열려 있다', () => {
  assert.deepEqual(spotsOf(msg('guard', 9)).map((s) => [s.i, s.art, s.open]), [[0, 'server', true]]);
  assert.deepEqual(spotsOf(msg('deliver', 0)).map((s) => [s.i, s.art, s.open]), [[0, 'parcel', true], [1, 'server', false]]);
  assert.deepEqual(spotsOf(msg('deliver', 1)).map((s) => [s.i, s.art, s.open]), [[1, 'server', true]]);
  assert.deepEqual(spotsOf(msg('collect', 0b010)).map((s) => [s.i, s.open]), [[0, true], [2, true]]);
});

test('화살표의 차례: 가장 가까운 자리만 티켓의 차례이고, 나머지는 쓰러진 동료보다 뒤, 필드 아이템보다 앞이다', () => {
  const at = (x: number, y: number) => rankedSpots(msg('collect', 0), x, y).map((s) => [s.i, s.rank]);
  const rest = EDGE_RANK.mate + 0.5;
  assert.ok(rest > EDGE_RANK.mate && rest < EDGE_RANK.item);
  assert.deepEqual(at(0, 0), [[2, EDGE_RANK.ticket], [0, rest], [1, rest]]);
  assert.deepEqual(at(-300, 10), [[1, EDGE_RANK.ticket], [2, rest], [0, rest]]);
  assert.deepEqual(rankedSpots(msg('deliver', 0), 0, 0).map((s) => s.i), [0], '아직 갈 수 없는 자리는 가리키지 않는다');
});

test('티켓 그림: 직사각형이고 팔레트의 색만 쓴다. 화살표의 상자(16x16) 안에 들어간다', () => {
  for (const [id, rows] of Object.entries(TICKET_ART)) {
    assert.ok(rows.length <= 14 && rows[0]!.length <= 14, id);
    for (const row of rows) {
      assert.equal(row.length, rows[0]!.length, `${id}: ${row}`);
      for (const ch of row) assert.ok(ch === '.' || Object.hasOwn(PAL, ch), `${id}: ${ch}`);
    }
  }
});
