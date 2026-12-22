/**
 * 잠긴 캐릭터·스테이지를 눌렀을 때 보여 주는 한 줄. 업적의 설명("금요일 사무실에서 30분 버티기")을
 * 쉬운 말("금요일 사무실에서 30분 버티면 열려요")로 바꾼다. 업적을 고쳐도 문구가 따로 놀지 않게 설명을 한 번 더 적지 않는다.
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */
import { ACHIEVEMENTS, type AchievementId } from './achievements';

/** "버티기" → "버티면", "잡기" → "잡으면". "~기" 로 끝나지 않으면 null */
export function whenDone(desc: string): string | null {
  if (!desc.endsWith('기') || desc.length < 2) return null;
  const stem = desc.slice(0, -1);
  // 받침이 있으면 '으면' (ㄹ 받침은 '면': 만들기 → 만들면). 한글 음절은 28개마다 받침이 되풀이된다 (0: 없음, 8: ㄹ)
  const tail = (stem.charCodeAt(stem.length - 1) - 0xac00) % 28;
  return `${stem}${tail === 0 || tail === 8 ? '면' : '으면'}`;
}

/** name: 타일에 적힌 이름. by: 그것을 여는 업적 */
export function lockLine(name: string, by: AchievementId | undefined): string {
  if (!by) return `🔒 ${name}: 아직 열리지 않았어요`;
  const { desc } = ACHIEVEMENTS[by];
  const when = whenDone(desc);
  return `🔒 ${name}: ${when ? `${when} 열려요` : desc}`;
}
