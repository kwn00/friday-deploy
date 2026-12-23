import { STAGE_TIME } from '@friday-deploy/shared';
import { keep } from './chest';

/** 결과의 세 숫자 (이름, 값). 관전만 한 사람의 시간은 버틴 시간이 아니다. 서버의 값이라도 수가 아니면 0 으로 적는다 */
export function resultRows(r: { time: number; kills: number; level: number }, watched: boolean): [string, string][] {
  const n = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  const t = n(r.time);
  return [
    [watched ? '지켜본 시간' : '버틴 시간', `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`],
    ['잡은 버그', n(r.kills).toLocaleString('ko-KR')],
    ['레벨', String(n(r.level))],
  ];
}

/**
 * 결과 화면의 제목. 30분(월요일 아침)까지 버틴 판은 게임의 목표를 이룬 것이므로 실패 화면과 다르게 보여 준다.
 *
 * 처음부터 함께 한 사람은 서버가 준 결과의 시간이 판 전체의 시간이라 그것으로 안다. 함께 하기에서 도중에 들어온 사람은 본인이 함께 한 시간이
 * 오므로(room.ts 의 finish), 판이 30분을 버텼는지(runCleared)를 서버가 따로 알려 준다. 함께 이룬 것이라 같이 축하하되, 시간이 왜 30분보다 짧은지 적는다.
 * 관전만 한 사람에게는 동료가 버텼다고 말한다. 공유하는 글은 여기와 상관없이 본인의 시간으로 만든다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 화면에 넣는 것은 main.ts 가 textContent 로 한다.
 */
export interface ResultHead {
  cleared: boolean;
  /** 쓰러진 것이 아니라 서버가 다시 시작돼서 끝났다 (제목을 실패의 빨간색으로 하지 않는다) */
  restarted: boolean;
  title: string;
  sub: string;
}

/**
 * 서버가 다시 시작돼서 끝난 판이 기록으로 남았다고 말해도 되는지. 순위에 올랐거나(placed), 기록은 남았지만 순위만 없는 이유일 때다.
 * 30초 미만·관전·도중 합류는 남지 않고, 순위표 밖(outside)은 남지 않았을 수도 있다 (서버는 순위표에서 한참 먼 기록은 저장하지 않는다).
 * 이유가 없으면 모르는 것이다: 확실할 때만 기록했다고 말한다
 */
export const keptOnRestart = (placed: boolean, unranked: unknown): boolean => placed || unranked === 'pending' || unranked === 'notBest';

/**
 * time: 서버가 준 결과의 시간(초) / watched: 이번 판은 관전만 했다 / runCleared: 서버가 이 판은 30분을 버텼다고 알려 줬다 /
 * restart: 서버가 다시 시작돼서(배포 등) 여기까지로 끝난 판. kept 는 keptOnRestart 의 값 /
 * won: 전면 장애를 쓰러뜨리고 30:00 에 이긴 채로 끝났다 (1.2.0). 월요일 아침은 오지 않는다
 */
export function resultHead(time: number, watched: boolean, runCleared: boolean, restart?: { kept: boolean }, won = false): ResultHead {
  // 30분을 넘기면 월요일 아침이 와서 곧 쓰러진다: 쓰러진 뒤에 읽어도 맞는 말로 적는다
  const whole = Number.isFinite(time) && time >= STAGE_TIME;
  if (won) {
    return {
      cleared: true,
      restarted: false,
      title: 'Zero downtime',
      sub: watched
        ? '동료가 무중단 배포에 성공했어요!'
        : whole
          ? '무중단 배포! 월요일엔 커피부터 마셔요'
          : `함께 무중단 배포! ${keep('시간은 들어온 뒤부터 셌어요')}`,
    };
  }
  if (runCleared || (whole && !watched)) {
    return {
      cleared: true,
      restarted: false,
      title: 'Deploy succeeded',
      sub: watched
        ? '동료가 월요일 아침까지 버텼어요!'
        : whole
          ? '월요일 아침까지 버텼어요! 수고했어요'
          : `함께 월요일 아침까지 버텼어요! ${keep('시간은 들어온 뒤부터 셌어요')}`,
    };
  }
  // 배포인지 호스트가 다시 시작한 것인지는 서버도 모른다: '배포했나 봐요' 라고만 한다
  if (restart) {
    return {
      cleared: false,
      restarted: true,
      title: 'Deploying…',
      sub: `하필 지금 누가 배포했나 봐요. 서버가 다시 시작돼서 ${restart.kept ? '여기까지 기록했어요' : '여기서 끝났어요'}`,
    };
  }
  return { cleared: false, restarted: false, title: 'Segmentation fault', sub: '(core dumped) — 장애 회고는 월요일에' };
}
