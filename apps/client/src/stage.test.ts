import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_STAGE, STAGES, STAGE_IDS } from '@friday-deploy/shared';
import { emptyProgress } from './achievements';
import { readStage, rosterStage, stageBrief, stageIndex, stageLine, stageLocked, stageOptions, stageTip } from './stage';
import { ALL_THEMES, STAGE_FLOORS, floorOf } from './themes';

const COLOR = /^#[0-9a-f]{6}$/i;

test('스테이지 고르기: 후보마다 번호·아이콘·이름·설명이 있고, 통신 번호 순서다. 진행을 넘기지 않으면 모두 열려 있다', () => {
  const opts = stageOptions();
  assert.deepEqual(opts.map((o) => [o.id, o.index]), STAGE_IDS.map((id, i) => [id, i]));
  for (const o of opts) {
    assert.ok(o.icon && o.name && o.blurb, o.id);
    assert.equal(o.locked, false, o.id);
    assert.equal(o.how, '', o.id);
    assert.equal(stageIndex(o.id), o.index);
    assert.equal(stageLine(o.id), STAGES[o.id].blurb);
    assert.equal(stageBrief(o.id), `${o.icon} ${o.name} · ${o.blurb}`);
  }
  assert.equal(stageLocked(DEFAULT_STAGE), false, '첫 스테이지는 늘 열려 있다');
});

test('스테이지 고르기: 최고 기록이 있으면 설명 대신 그것을 보인다 (1.2.0)', () => {
  assert.equal(stageLine('office', '내 최고 12:34 · 1,234마리'), '🏁 내 최고 12:34 · 1,234마리');
  assert.equal(stageBrief('basement', '내 최고 12:34 · 1,234마리'), '🕯️ 레거시 지하실 · 내 최고 12:34 · 1,234마리');
  assert.equal(stageLine('office', null), STAGES.office.blurb);
});

test('스테이지 고르기 (0.9.0): 처음 진행에서는 지하실이 잠겨 있고 여는 방법을 보인다. 잠긴 것을 기억했으면 첫 스테이지', () => {
  const p = emptyProgress();
  const basement = stageOptions(p).find((o) => o.id === 'basement')!;
  assert.equal(basement.locked, true);
  assert.match(basement.how, /사무실에서 15분/);
  assert.match(stageTip(basement), /^🔒 레거시 지하실\n여는 방법: /);
  // 대기실에서 방장이 아니면 방장이 고른 스테이지를 그대로 보여 준다 (내가 아직 열지 못했어도)
  assert.equal(stageTip(basement, false), `${basement.name}\n${basement.blurb}`);
  assert.equal(stageLocked(DEFAULT_STAGE, p), false);
  assert.equal(readStage('basement', p), DEFAULT_STAGE);
  p.a.add('office_15');
  assert.equal(readStage('basement', p), 'basement');
  assert.equal(stageOptions(p).find((o) => o.id === 'basement')!.how, '');
});

test('스테이지 고르기: 브라우저가 기억한 값이 이상하면 첫 스테이지', () => {
  assert.equal(readStage('basement'), 'basement');
  assert.equal(readStage('office'), 'office');
  for (const bad of [null, undefined, '', 'nope', '1', 'toString', '__proto__']) assert.equal(readStage(bad), DEFAULT_STAGE, String(bad));
});

test('스테이지 고르기: 서버가 보낸 스테이지는 목록에 있는 것만 받는다', () => {
  assert.equal(rosterStage('basement'), 'basement');
  for (const bad of [1, null, 'nope', { id: 'basement' }, '<b>']) assert.equal(rosterStage(bad), null, String(bad));
});

test('스테이지 바닥: 지하실은 따로 정한 바닥이고, 색과 글자 모양이 바르다', () => {
  const theme = ALL_THEMES[0]!;
  assert.equal(floorOf(theme, 'office'), theme.floor, '사무실은 테마 바닥 그대로 (크리스마스 등)');
  assert.notEqual(floorOf(theme, 'basement'), theme.floor);
  for (const [id, f] of Object.entries(STAGE_FLOORS)) {
    assert.ok(STAGE_IDS.includes(id as never), id);
    for (const c of [f!.base, f!.tile, f!.dot, ...f!.glyphColors]) assert.match(c, COLOR, id);
    assert.ok(f!.glyphs.length >= 4, id);
    for (const g of f!.glyphs) assert.ok(g.length > 0 && g.length <= 6 && !/[<>&]/.test(g), `${id} ${g}`);
  }
});
