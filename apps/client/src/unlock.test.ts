import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CHARACTER, DEFAULT_STAGE } from '@friday-deploy/shared';
import { ACHIEVEMENTS, ACHIEVEMENT_IDS, emptyProgress } from './achievements';
import { characterOptions } from './character';
import { stageOptions } from './stage';
import { lockLine, whenDone } from './unlock';

test('여는 방법: 업적 설명("~기")을 "~면" 으로 바꾼다 (받침이 있으면 "으면", ㄹ 받침은 "면")', () => {
  assert.equal(whenDone('금요일 사무실에서 30분 버티기'), '금요일 사무실에서 30분 버티면');
  assert.equal(whenDone('한 판에 버그 2,000마리 잡기'), '한 판에 버그 2,000마리 잡으면');
  assert.equal(whenDone('야근 수당 받기'), '야근 수당 받으면');
  assert.equal(whenDone('진화 무기 만들기'), '진화 무기 만들면');
  for (const bad of ['', '기', '30분 버틴다']) assert.equal(whenDone(bad), null, bad);
});

test('여는 방법: 잠긴 캐릭터·스테이지는 누르면 보여 줄 한 줄이 있고, 열려 있으면 비어 있다', () => {
  const p = emptyProgress();
  assert.deepEqual(
    characterOptions(p).map((o) => o.lock),
    [
      '',
      '🔒 시니어: 금요일 사무실에서 30분 버티면 열려요',
      '🔒 스타트업: 한 판에 버그 2,000마리 잡으면 열려요',
      '🔒 데브옵스: 무기를 한 번 진화시키면 열려요',
    ],
  );
  assert.deepEqual(stageOptions(p).map((o) => o.lock), ['', '🔒 레거시 지하실: 금요일 사무실에서 15분 버티면 열려요']);
  // 잠긴 것에는 반드시 까닭이 있다 (비어 있으면 고를 수 있는 것으로 다룬다: main.ts 의 setBlocked)
  for (const o of characterOptions(p)) assert.equal(o.lock !== '', o.id !== DEFAULT_CHARACTER, o.id);
  for (const o of stageOptions(p)) assert.equal(o.lock !== '', o.id !== DEFAULT_STAGE, o.id);
  for (const o of [...characterOptions(), ...stageOptions()]) assert.equal(o.lock, '', o.id);
  assert.ok(lockLine('무엇', undefined).length > 0);
});

test('여는 방법: 무엇을 여는 업적의 설명은 모두 "~면 열려요" 로 바꿀 수 있다', () => {
  for (const id of ACHIEVEMENT_IDS) {
    const a = ACHIEVEMENTS[id] as { desc: string; unlocks?: unknown };
    if (a.unlocks) assert.ok(whenDone(a.desc), `${id}: ${a.desc}`);
  }
});
