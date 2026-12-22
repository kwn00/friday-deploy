/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GAME_SERVER_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** 서비스 워커를 꺼 둔 배포인지 (public/sw.js 의 OFF. vite.config.ts 가 빌드할 때 읽어 넣는다) */
declare const __SW_OFF__: boolean;
