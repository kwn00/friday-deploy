/**
 * 첫 화면에서 새 소식을 어떻게 할지 (1.2.0). 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 *
 * 처음 온 사람이 가장 먼저 볼 것은 고친 것의 목록이 아니라 게임이다. 초대받은 사람은 친구가 방에서 기다리고 있다.
 */
export interface Visit {
  /** 저장된 'seenVersion' (없으면 null) */
  seen: string | null;
  /** 도감도 업적도 비어 있다: 이 브라우저에서 한 번도 해 보지 않았다 */
  fresh: boolean;
  /** 아직 들어가지 않은 초대 코드가 있다 */
  invited: boolean;
  /** 보지 않은 버전의 수 (releases.ts 의 unseenReleases) */
  unseen: number;
}

/** open: 연다 (열기 전에 봤다고 적는다) / mark: 열지 않고 봤다고만 적는다 / later: 적지도 않는다. 다음에 올 때 연다 / none: 새 소식이 없다 */
export function newsOnVisit(v: Visit): 'open' | 'mark' | 'later' | 'none' {
  if (v.seen === null && v.fresh) return 'mark';
  if (v.unseen === 0) return 'none';
  return v.invited ? 'later' : 'open';
}
