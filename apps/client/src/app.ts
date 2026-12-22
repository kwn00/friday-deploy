/**
 * 앱처럼 쓰기: 첫 화면을 저장해 두는 일(saved-page.ts, public/sw.js)을 언제 할지와, 앱으로 설치하는 버튼.
 * 저장소나 서비스 워커를 쓸 수 없는 브라우저(사생활 보호 모드, 쿠키 막음, http 주소)에서는 아무 일도 하지 않는다: 게임은 예전과 같다.
 */
import { PAGE_CACHE, dropStale, syncPage } from './saved-page';

/** 다 불러온 뒤 이만큼 있다가 시작한다 (첫 화면을 그리는 일과 다투지 않게) */
const START_MS = 1000;
/** 서버가 아직 깨지 않았을 때 다시 물어보는 간격과 횟수 (깨는 데 1분쯤 걸린다) */
const RETRY_MS = 15_000;
const RETRIES = 12;
/** 요청 하나를 기다리는 시간. 잠든 서버 앞단은 서버가 깰 때까지 요청을 붙들고 있다가 답한다 */
const PATIENCE_MS = 90_000;
/** 열어 둔 화면으로 돌아왔을 때, 확인한 지 이만큼 지났으면 새 버전이 있는지 다시 본다 (설치한 앱은 며칠씩 다시 불러오지 않는다) */
const STALE_MS = 30 * 60_000;

export interface SavedPage {
  /** 저장해 둔 첫 화면을 지운다: 그다음에 새로고침하면 반드시 서버의 화면을 받는다 (저장본이 없으면 끝까지 기다린다) */
  forget(): Promise<void>;
  /** 새로고침 버튼: 새 화면이 뜨게 새로고침한다. 새 화면을 저장하지 못해 저장본이 지금 화면 그대로면 먼저 지운다 */
  reload(): Promise<void>;
  /** 열어 둔 화면으로 돌아왔다. 오래됐으면 새 버전이 있는지 조용히 확인한다 */
  back(): void;
}

/** onNew: 지금 떠 있는 것과 다른 새 화면이 서버에 있다 (저장본은 이미 새것이다: 새로고침하면 새 화면이 뜬다) */
export function savePage(onNew: () => void): SavedPage {
  const forget = async (): Promise<void> => {
    try {
      await caches.delete(PAGE_CACHE);
    } catch {
      /* 저장소를 쓸 수 없는 브라우저: 저장본도 없다 */
    }
  };
  // 지금 떠 있는 화면이 쓰는 파일들 (이름의 해시가 버전마다 다르다)
  const running = (): string[] => [...document.querySelectorAll('script[src^="/assets/"], link[href^="/assets/"]')].map((n) => (n.getAttribute('src') ?? n.getAttribute('href'))!);
  let reg: ServiceWorkerRegistration | null = null;
  let busy = false;
  let tries = 0;
  let checkedAt = 0;
  let timer = 0;

  const check = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    window.clearTimeout(timer);
    const got = await syncPage(
      { fetch: (path, init) => fetch(path, { ...init, signal: AbortSignal.timeout?.(PATIENCE_MS) }), open: () => caches.open(PAGE_CACHE) },
      running(),
    );
    busy = false;
    if (got === 'away') {
      if (++tries < RETRIES) timer = window.setTimeout(() => void check(), RETRY_MS);
      return;
    }
    tries = 0;
    checkedAt = Date.now();
    if (got === 'new') onNew();
  };

  const start = async (): Promise<void> => {
    try {
      // 꺼 둔 배포(sw.js 의 OFF): 예전에 설치된 것과 저장본을 치우고 끝낸다
      if (__SW_OFF__) {
        for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        return void (await forget());
      }
      // updateViaCache: sw.js 는 언제나 서버에 바뀌었는지 물어본다
      reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    } catch {
      return; // 서비스 워커를 쓸 수 없다: 꺼내 줄 것이 없으니 저장도 하지 않는다
    }
    await check();
  };
  // 개발 서버(vite dev)에서는 쓰지 않는다: 고친 것이 저장본에 가려진다
  if (import.meta.env.PROD) {
    const later = (): void => void window.setTimeout(() => void start(), START_MS);
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', later, { once: true });
  }

  return {
    forget,
    async reload() {
      try {
        await dropStale(await caches.open(PAGE_CACHE), running());
      } catch {
        /* 저장소를 쓸 수 없는 브라우저: 저장본도 없다 */
      }
      location.reload();
    },
    back() {
      if (!reg || Date.now() - checkedAt < STALE_MS) return;
      reg.update().catch(() => {});
      tries = 0;
      void check();
    },
  };
}

/** 브라우저가 설치를 제안할 수 있을 때 주는 이벤트 (Chrome 계열만. 아이폰은 이 이벤트가 없어 버튼이 나오지 않는다) */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

/** '앱으로 설치' 버튼: 설치할 수 있을 때만 보인다. 이미 앱으로 열었거나 설치돼 있으면 브라우저가 이벤트를 주지 않는다 */
export function offerInstall(btn: HTMLElement): void {
  let ready: InstallPrompt | null = null;
  const show = (e: InstallPrompt | null): void => {
    ready = e;
    btn.classList.toggle('hidden', !e || window.matchMedia('(display-mode: standalone)').matches);
  };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // 브라우저가 띄우는 띠 대신 우리 버튼으로
    show(e as InstallPrompt);
  });
  window.addEventListener('appinstalled', () => show(null));
  btn.addEventListener('click', () => {
    const e = ready;
    show(null); // 이벤트 하나로 한 번만 물어볼 수 있다. 다시 물어볼 수 있게 되면 브라우저가 새로 준다
    e?.prompt().catch(() => {});
  });
}
