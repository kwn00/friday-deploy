import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMY_IDS, type EnemyId, type Snapshot } from '@friday-deploy/shared';
import { moodOf } from './music-mood';

const snap = (time: number, enemies: EnemyId[], hp = 100, alive = true): Snapshot =>
  ({ time, me: { hp, maxHp: 200, alive }, e: enemies.map((id, i) => [i, ENEMY_IDS.indexOf(id), 0, 0, 0, 0, 0, 0]) }) as unknown as Snapshot;

test('music-mood: 분위기는 스냅샷에서 읽는다. 왕버그와 월요일 아침은 큰 보스로 치지 않는다', () => {
  assert.deepEqual(moodOf(snap(90, ['bug', 'boss_bug', 'monday'])), { minute: 1.5, boss: false, hp: 0.5, finale: false });
  assert.deepEqual(moodOf(snap(600, ['bug', 'monolith'], 40)), { minute: 10, boss: true, hp: 0.2, finale: false });
  assert.deepEqual(moodOf(snap(1700, ['outage'], 0, false)), { minute: 1700 / 60, boss: true, hp: 1, finale: true }, '쓰러져 구경하는 동안에는 위태롭지 않다');
});
