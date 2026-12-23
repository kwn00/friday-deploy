/**
 * 결과 공유: 결과 화면의 '결과 공유'가 보내는 글을 만든다. 보내는 것은 invite.ts 의 sendInvite 를 함께 쓴다.
 * 닉네임은 넣지 않는다 (붙이고 싶은 사람이 직접 붙이면 된다). 주소는 방 코드가 없는 첫 화면이다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */
import { CHARACTERS, GAME_TITLE, STAGES, STAGE_TIME, type BoardKind, type CharacterId, type StageId } from '@friday-deploy/shared';

export interface ShareFacts {
  stage: StageId;
  char: CharacterId;
  /** 서버가 준 결과: 버틴 시간(초), 처치 수, 레벨 */
  time: number;
  kills: number;
  level: number;
  /** 순위표에 올랐을 때만 */
  place?: { kind: BoardKind; rank: number } | null;
  /** 전면 장애를 쓰러뜨리고 이긴 채로 끝났다 (1.2.0) */
  won?: boolean;
}

/** "FRIDAY DEPLOY · 금요일 사무실 18:32 · 시니어 개발자 · 버그 2,310마리 · Lv.41 · 혼자 3위" */
export function shareText(f: ShareFacts): string {
  const n = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  const t = n(f.time);
  const mmss = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  // 30분(월요일 아침)을 버틴 판은 그것부터 드러나게
  const run = t >= STAGE_TIME ? `${STAGES[f.stage].name} ${STAGE_TIME / 60}분 클리어! ${mmss}` : `${STAGES[f.stage].name} ${mmss}`;
  return [
    GAME_TITLE,
    run,
    ...(f.won ? ['🚨 무중단 배포'] : []),
    CHARACTERS[f.char].name,
    `버그 ${n(f.kills).toLocaleString('ko-KR')}마리`,
    `Lv.${n(f.level)}`,
    ...(f.place ? [`${f.place.kind === 'solo' ? '혼자' : '함께'} ${f.place.rank}위`] : []),
  ].join(' · ');
}
