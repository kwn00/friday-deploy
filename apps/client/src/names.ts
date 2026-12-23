/**
 * 닉네임을 비워 두고 시작한 사람의 이름 (1.2.0): '졸린 인턴 7' 처럼 형용사 12 × 직책 12 + 숫자(1~99), NAME_MAX_LEN 자까지.
 * 함께 하는 방에서 모두 anonymous 이면 누가 쓰러졌는지 알 수 없다. 이름이 겹쳐도 괜찮다 (사람을 가리는 데는 쓰지 않는다).
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */
import { sanitizeName } from '@friday-deploy/shared';

/** 모두 네 글자 이하: 네 글자 + 빈칸 + 네 글자 + 빈칸 + 두 자리 숫자 = 열두 글자 */
export const NAME_MOODS = ['졸린', '배고픈', '신난', '느긋한', '용감한', '침착한', '성실한', '수줍은', '바쁜', '퇴근한', '야근하는', '당당한'] as const;
export const NAME_JOBS = ['인턴', '신입', '주니어', '시니어', '팀장', '사수', '기획자', '디자이너', '개발자', '백엔드', '프론트', '데브옵스'] as const;

/** rnd: 0 이상 1 미만의 난수 */
export function randomName(rnd: () => number = Math.random): string {
  const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))]!;
  return `${pick(NAME_MOODS)} ${pick(NAME_JOBS)} ${1 + Math.min(98, Math.floor(rnd() * 99))}`;
}

/** 정리하고 남는 글자가 없을 때 서버가 붙이는 이름 */
const NO_NAME = sanitizeName('');

/**
 * 적은(또는 저장해 둔) 닉네임 가운데 쓸 수 있는 것. 비었으면 빈 문자열: 이때 randomName 으로 짓는다.
 * 'anonymous' 도 비운 것이다: 1.1.1 까지는 비우고 시작하면 이 이름을 브라우저에 저장했다. 이모지처럼 모두 걸러지는 글자만 적은 것도 같다
 */
export function ownName(raw: string | null): string {
  const name = sanitizeName(raw);
  return name === NO_NAME ? '' : name;
}
