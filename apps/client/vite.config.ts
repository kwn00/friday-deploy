import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

const SERVER = process.env.SERVER_URL ?? 'http://localhost:8787';
/** 링크 미리보기(og:url, og:image)는 전체 주소여야 한다. 다른 주소에 올리면 빌드할 때 VITE_PUBLIC_URL 로 바꾼다 */
const PUBLIC_URL = 'https://friday-deploy.onrender.com';

/** index.html 의 %PUBLIC_URL% 을 운영 주소로 바꾼다 */
function publicUrl(): Plugin {
  let url = PUBLIC_URL;
  return {
    name: 'public-url',
    configResolved(c) {
      url = (c.env.VITE_PUBLIC_URL || PUBLIC_URL).trim().replace(/\/+$/, '');
    },
    transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%PUBLIC_URL%', url) },
  };
}

/**
 * 화면 파일을 미리 압축해 둔다 (.br, .gz). 서버는 받는 쪽이 풀 수 있는 것을 골라 그대로 보낸다 (apps/server/src/static.ts):
 * 요청마다 압축하면 0.1 CPU 서버가 게임을 돌릴 시간을 뺏는다. PNG 와 글꼴(woff2)은 이미 압축된 형식이라 뺀다.
 */
function precompress(): Plugin {
  let dir = '';
  return {
    name: 'precompress',
    apply: 'build',
    configResolved(c) {
      dir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      if (!existsSync(dir)) return;
      for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        if (!/\.(html|js|css|svg|webmanifest)$/.test(f)) continue;
        const file = path.join(dir, f);
        const raw = readFileSync(file);
        const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
        const gz = gzipSync(raw, { level: 9 });
        // 아주 작은 파일은 압축하면 오히려 커질 수 있다
        if (br.length < raw.length) writeFileSync(`${file}.br`, br);
        if (gz.length < raw.length) writeFileSync(`${file}.gz`, gz);
      }
    },
  };
}

export default defineConfig({
  plugins: [publicUrl(), precompress()],
  // 서비스 워커를 끄는 스위치는 public/sw.js 의 OFF 하나다. 화면 쪽(app.ts)도 같은 것을 따른다
  define: { __SW_OFF__: /^const OFF = true;/m.test(readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8')) },
  server: {
    host: true,
    proxy: {
      '/api': SERVER,
      '/ws': { target: SERVER.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: { target: 'es2022', sourcemap: false },
});
