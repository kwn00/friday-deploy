/** 티켓과 살리기의 작은 그림 (art.ts 와 같은 글자 격자. 색은 art.ts 의 PAL). 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다) */

/** 지켜야 하는 서버 (서버 지키기, 핫픽스를 배달할 곳) */
const SERVER = [
  '.kkkkkkkkk.',
  'kllllllllnk',
  'klkkkkkgunk',
  'kllllllllnk',
  'knnnnnnnnnk',
  'klkkkkkyunk',
  'kllllllllnk',
  'knnnnnnnnnk',
  'klkkkkkgunk',
  'kllllllllnk',
  '.kkkkkkkkk.',
];

/** 받아 갈 핫픽스 상자 */
const PARCEL = [
  '.kkkkkkkkk.',
  'kttttuttttk',
  'kttttuttttk',
  'kttttuttttk',
  'kuuuuuuuuuk',
  'kTTTTuTTTTk',
  'kTTTTuTTTTk',
  'kTTTTuTTTTk',
  '.kkkkkkkkk.',
];

/** 모을 로그 한 장 */
const LOG = [
  '..kkkkkkk..',
  '.kwwwwwwlk.',
  '.kwbbbbwlk.',
  '.kwwwwwwlk.',
  '.kwbbbwwlk.',
  '.kwwwwwwlk.',
  '.kwbbbbwlk.',
  '.kwwwwwwlk.',
  '.kwbbwwwlk.',
  '.kwwwwwwlk.',
  '..kkkkkkk..',
];

/** 쓰러진 동료: 묘비 (맵의 묘비보다 밝게: 화면 끝 화살표의 어두운 상자 안에 놓인다) */
const GRAVE = [
  '...kkkkk...',
  '..kwllllk..',
  '.kwllkllnk.',
  '.kllkkklnk.',
  '.klllkllnk.',
  '.klllkllnk.',
  '.kllllllnk.',
  '.kllllllnk.',
  'kggkllnkggk',
  'kGgGggGgGGk',
  '.kkkkkkkkk.',
];

export const TICKET_ART = { server: SERVER, parcel: PARCEL, log: LOG, grave: GRAVE } as const satisfies Record<string, readonly string[]>;
export type TicketArt = keyof typeof TICKET_ART;
