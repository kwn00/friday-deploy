/** 새 창들이 함께 쓰는 화면 조각 만들기. 문자열은 언제나 textContent 로 넣는다 (innerHTML 금지 → XSS 차단) */
export function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** 꾸미는 그림(이모지): 화면 낭독기는 읽지 않는다. 뜻은 옆의 글이나 aria-label 이 말한다 */
export function icon(cls: string, glyph: string): HTMLSpanElement {
  const n = node('span', cls, glyph);
  n.setAttribute('aria-hidden', 'true');
  return n;
}

/** 동작 줄이기: 부를 때마다 본다 (판 도중에 기기의 설정을 바꿔도 다음 창부터 따른다) */
export const calmNow = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
