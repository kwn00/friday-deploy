/**
 * 게임이 화면에 쓰는 글자를 모은다: 코드의 문자열(주석은 빼고), index.html 의 글, style.css 의 content.
 * 픽셀 글꼴을 자를 때(subset-font.py)와, 자른 글꼴에 빠진 글자가 없는지 보는 테스트(src/font.test.ts)가 함께 쓴다.
 *
 *   npx tsx apps/client/tools/game-text.ts > 글자목록.txt
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const at = (path: string): URL => new URL(`../../../${path}`, import.meta.url);
/** 서버의 문자열은 넣지 않는다: 화면에 보이는 문구는 모두 화면 쪽과 shared 에 있다 (서버는 종류만 보낸다) */
const SOURCES = ['apps/client/src/', 'packages/shared/src/'];

/** 코드 한 파일의 문자열과 템플릿 글자들. 정규식으로 주석을 지우면 문자열 속의 // 에 속으므로 TypeScript 로 읽는다 */
function stringsOf(file: URL): string {
  let out = '';
  const walk = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) out += n.text;
    ts.forEachChild(n, walk);
  };
  walk(ts.createSourceFile(file.pathname, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022));
  return out;
}

/** 게임이 쓰는 글자들의 글 (겹치는 글자도 그대로: 뒤에 붙는 이모지 표시(U+FE0F)를 보고 이모지를 가린다) */
export function gameText(): string {
  let text = '';
  for (const dir of SOURCES)
    for (const f of readdirSync(at(dir)).sort()) if (f.endsWith('.ts') && !f.endsWith('.test.ts')) text += `${stringsOf(new URL(f, at(dir)))}\n`;
  text += readFileSync(at('apps/client/index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of readFileSync(at('apps/client/src/style.css'), 'utf8').matchAll(/content:\s*'([^']*)'/g)) text += m[1];
  return text;
}

/**
 * 글꼴에 있어야 하는 글자들. 이모지는 기기의 이모지 글꼴이 그린다: 픽셀 글꼴에 ☕·⚡ 같은 것이 흑백으로 들어 있으므로
 * 자를 때도 빼야 색이 있는 그림으로 나온다
 */
export function fontChars(text = gameText()): string[] {
  const plain = text.replace(/\p{Emoji}\uFE0F|\p{Emoji_Presentation}|[\p{Emoji_Modifier}\u200D\uFE0F]/gu, '');
  return [...new Set(plain)].filter((c) => c > ' ' && c !== '\u007F').sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(fontChars().join(''));
