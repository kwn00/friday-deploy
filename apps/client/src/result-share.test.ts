import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAGE_TIME } from '@friday-deploy/shared';
import { shareText } from './result-share';

const RUN = { stage: 'office', char: 'junior', time: 1112, kills: 2310, level: 41 } as const;

test('결과 공유: 스테이지·시간·캐릭터·처치·레벨을 한 줄로, 순위는 올랐을 때만', () => {
  assert.equal(shareText({ ...RUN, place: { kind: 'solo', rank: 3 } }), 'FRIDAY DEPLOY · 금요일 사무실 18:32 · 신입 개발자 · 버그 2,310마리 · Lv.41 · 혼자 3위');
  assert.equal(shareText({ ...RUN, stage: 'basement', char: 'senior', place: { kind: 'coop', rank: 12 } }), 'FRIDAY DEPLOY · 레거시 지하실 18:32 · 시니어 개발자 · 버그 2,310마리 · Lv.41 · 함께 12위');
  for (const place of [null, undefined]) assert.doesNotMatch(shareText({ ...RUN, place }), /위|순위/);
});

test('결과 공유: 30분을 버틴 판은 클리어가 드러난다', () => {
  assert.doesNotMatch(shareText({ ...RUN, time: STAGE_TIME - 0.5 }), /클리어/);
  assert.match(shareText({ ...RUN, time: STAGE_TIME }), /금요일 사무실 30분 클리어! 30:00 ·/);
  assert.match(shareText({ ...RUN, time: STAGE_TIME + 65.9 }), /30분 클리어! 31:05 ·/);
});

test('결과 공유: 서버의 값이 이상해도 글이 깨지지 않는다', () => {
  assert.equal(shareText({ ...RUN, time: Number.NaN, kills: -1, level: undefined as unknown as number }), 'FRIDAY DEPLOY · 금요일 사무실 00:00 · 신입 개발자 · 버그 0마리 · Lv.0');
});

test("결과 공유: 전면 장애를 이긴 판은 '무중단 배포' 가 붙는다 (1.2.0)", () => {
  assert.match(shareText({ ...RUN, time: STAGE_TIME, won: true }), /30분 클리어! 30:00 · 🚨 무중단 배포 · 신입/);
  for (const won of [false, undefined]) assert.doesNotMatch(shareText({ ...RUN, time: STAGE_TIME, won }), /무중단/);
});
