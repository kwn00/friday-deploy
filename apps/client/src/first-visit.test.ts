import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { newsOnVisit } from './first-visit';

test('첫 화면: 처음 온 사람에게는 새 소식을 띄우지 않고 봤다고만 적는다 (초대받아 왔어도)', () => {
  assert.equal(newsOnVisit({ seen: null, fresh: true, invited: false, unseen: 9 }), 'mark');
  assert.equal(newsOnVisit({ seen: null, fresh: true, invited: true, unseen: 9 }), 'mark');
});

test('첫 화면: 돌아온 사람에게는 새 버전일 때만 한 번 띄운다', () => {
  assert.equal(newsOnVisit({ seen: '1.1.1', fresh: false, invited: false, unseen: 1 }), 'open');
  assert.equal(newsOnVisit({ seen: '1.2.0', fresh: false, invited: false, unseen: 0 }), 'none');
  // 도감이 비어 있어도 전에 와서 본 적이 있으면 돌아온 사람이다
  assert.equal(newsOnVisit({ seen: '1.1.1', fresh: true, invited: false, unseen: 1 }), 'open');
  // 새 소식이 생기기 전부터 하던 브라우저 (기록은 있는데 본 버전이 없다)
  assert.equal(newsOnVisit({ seen: null, fresh: false, invited: false, unseen: 1 }), 'open');
});

test('첫 화면: 초대받아 온 사람은 방이 먼저다. 봤다고 적지 않으므로 다음에 뜬다', () => {
  assert.equal(newsOnVisit({ seen: '1.1.1', fresh: false, invited: true, unseen: 1 }), 'later');
  assert.equal(newsOnVisit({ seen: '1.2.0', fresh: false, invited: true, unseen: 0 }), 'none');
});

test('첫 화면: 저장할 수 없는 브라우저에서는 올 때마다 뜨지 않는다 (봤다고 적은 뒤에만 연다. main.ts 에 이어 붙인 자리)', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  assert.match(main, /store\.set\('seenVersion', APP_VERSION\) && news === 'open'\) notes\.open\(unseen\);/);
  // 초대 코드를 읽은 뒤에 정한다
  assert.ok(main.indexOf('const pendingInvite =') < main.indexOf('newsOnVisit({'));
});
