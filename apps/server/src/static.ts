import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync, type ReadStream } from 'node:fs';
import type { OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream';

/** 받는 쪽이 푼다고 한 압축 (Accept-Encoding) 가운데 우리가 미리 만들어 두는 것, 작은 것부터 */
function encodings(accept: string | undefined): ('br' | 'gzip')[] {
  const q = new Map<string, number>();
  for (const part of (accept ?? '').toLowerCase().split(',')) {
    const [name = '', ...params] = part.split(';').map((s) => s.trim());
    const weight = params.find((p) => p.startsWith('q='));
    if (name) q.set(name, weight ? Number(weight.slice(2)) || 0 : 1);
  }
  return (['br', 'gzip'] as const).filter((e) => (q.get(e) ?? q.get('*') ?? 0) > 0);
}

/** 파일마다의 내용 해시. 배포가 바뀌면 프로세스도 새로 뜨지만, 개발 중에는 다시 빌드될 수 있어 고친 시각과 크기도 본다 */
const tags = new Map<string, { mtimeMs: number; size: number; tag: string }>();
function tagOf(file: string, st: { mtimeMs: number; size: number }): string {
  const known = tags.get(file);
  if (known && known.mtimeMs === st.mtimeMs && known.size === st.size) return known.tag;
  const tag = createHash('sha256').update(readFileSync(file)).digest('base64url').slice(0, 22);
  tags.set(file, { mtimeMs: st.mtimeMs, size: st.size, tag });
  return tag;
}

export interface StaticFile {
  /** 실제로 보낼 파일 (압축해 둔 것이 있으면 그것) */
  file: string;
  /** 내용에 관한 응답 머리: ETag, Vary, Content-Length, Content-Encoding */
  headers: OutgoingHttpHeaders;
  /** 받는 쪽이 이미 가지고 있다: 304 로 답하고 내용은 보내지 않는다 */
  fresh: boolean;
}

/**
 * 보낼 파일을 고른다. 빌드할 때 옆에 미리 압축해 둔 것(.br, .gz. client/vite.config.ts)이 있고 받는 쪽이 풀 수 있으면 그것을 보낸다:
 * 요청마다 압축하면 0.1 CPU 서버가 게임을 돌릴 시간을 뺏긴다. 압축본이 없으면(개발 중) 원본을 그대로 보낸다.
 * ETag 는 내용의 해시라서, 다시 배포해도 바뀌지 않은 파일은 304 로 끝난다.
 */
export function chooseFile(file: string, accept: string | undefined, ifNoneMatch: string | undefined): StaticFile {
  const st = statSync(file);
  const tag = tagOf(file, st);
  const packed = { br: statSync(`${file}.br`, { throwIfNoEntry: false }), gzip: statSync(`${file}.gz`, { throwIfNoEntry: false }) };
  const enc = encodings(accept).find((e) => packed[e]);
  // 같은 내용이라도 압축이 다르면 다른 바이트다: 꼬리표를 달리하고, 중간의 캐시가 섞지 않게 Vary 를 붙인다
  const headers: OutgoingHttpHeaders = { ETag: `"${tag}${enc ? `-${enc}` : ''}"` };
  if (packed.br || packed.gzip) headers.Vary = 'Accept-Encoding';
  // 앞단이 압축을 바꾸면서 약한 꼬리표(W/)로 고쳐 보내기도 한다. 내용이 같으면 되므로 압축 표시와 W/ 는 떼고 견준다
  const have = (ifNoneMatch ?? '').split(',').map((s) => s.trim().replace(/^W\//, '').replace(/^"|"$/g, '').replace(/-(br|gzip)$/, ''));
  const fresh = have.includes(tag) || ifNoneMatch?.trim() === '*';
  if (!fresh) {
    headers['Content-Length'] = enc ? packed[enc]!.size : st.size;
    if (enc) headers['Content-Encoding'] = enc;
  }
  return { file: enc ? `${file}.${enc === 'br' ? 'br' : 'gz'}` : file, headers, fresh };
}

/**
 * 파일 하나를 200 응답으로 보낸다 (화면 파일: index.html, assets/*).
 *
 * - 파일을 연 뒤에 응답 머리를 쓴다. 열지 못하면(파일이 없음, 열린 파일이 너무 많음 등) 아직 머리를 보내지 않았으므로
 *   fail(404 또는 500)로 답한다. 읽기 스트림의 오류는 반드시 여기서 받는다: 받지 않으면 'error' 이벤트 하나가
 *   프로세스(= 모든 방)를 죽인다.
 * - 보내는 도중에 상대가 끊거나 읽기가 실패하면 양쪽을 함께 닫는다 (pipeline). `.pipe()` 는 응답이 먼저 닫혀도
 *   읽기 스트림을 닫지 않아서, 다운로드가 끊길 때마다 열린 파일(fd)이 하나씩 남았다. 쌓여서 한도에 닿으면 새 파일을 열지 못한다.
 * - 파일이 열리기 전에 상대가 끊었으면 열리는 대로 닫는다.
 *
 * 돌려주는 읽기 스트림은 테스트가 파일이 닫혔는지 확인하는 데 쓴다.
 */
export function sendFile(res: ServerResponse, file: string, headers: OutgoingHttpHeaders, fail: (status: 404 | 500) => void): ReadStream {
  const src = createReadStream(file);
  const abort = (): void => void src.destroy();
  const early = (err: NodeJS.ErrnoException): void => {
    res.off('close', abort);
    console.error('[error] static', err.code ?? err.message);
    if (res.headersSent || res.destroyed) res.destroy();
    else fail(err.code === 'ENOENT' ? 404 : 500);
  };
  res.once('close', abort);
  src.once('error', early);
  src.once('open', () => {
    src.off('error', early);
    res.off('close', abort);
    // 열리는 사이에 상대가 끊었다 (abort 가 이미 닫는 중이다)
    if (src.destroyed || res.destroyed) return void src.destroy();
    res.writeHead(200, headers);
    pipeline(src, res, (err) => {
      // 상대가 받는 도중에 끊은 것은 흔한 일이다 (화면을 닫음, 통신 끊김). 그 밖의 읽기 오류만 남긴다
      if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[error] static', err.code ?? err.message);
    });
  });
  return src;
}
