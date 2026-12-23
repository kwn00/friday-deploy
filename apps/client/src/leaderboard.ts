import {
  ADRS,
  DEFAULT_STAGE,
  LEADERBOARD_SIZE,
  STAGES,
  STAGE_IDS,
  STAGE_TIME,
  UPGRADES,
  boardFor,
  boardKind,
  boardStage,
  CHARACTERS,
  evolutionOf,
  type AdrId,
  type BoardId,
  type BoardKind,
  type CharacterId,
  type LeaderboardItem,
  type LeaderboardResponse,
  type StageId,
  type WeaponId,
} from '@friday-deploy/shared';
import { boardCharacters } from './character';
import { LeaderboardError, fetchLeaderboard } from './net';
import { findMine, type MyPlace } from './mine';
import { sharesOf } from './shares';

export type { MyPlace };

/**
 * 순위표 오버레이. 게임 상태와는 무관한 읽기 전용 화면이라 연결(WebSocket)이나 단계(phase)를 건드리지 않는다.
 * 주의: 서버에서 온 문자열(닉네임 등)은 전부 textContent 로만 넣는다 (innerHTML 금지 → XSS 차단).
 */

const KIND_LABEL: Record<BoardKind, string> = { solo: '혼자', coop: '함께' };
/** 화면에 읽어 줄 순위표 이름: '레거시 지하실 혼자' */
const boardLabel = (board: BoardId): string => `${STAGES[boardStage(board)].name} ${KIND_LABEL[boardKind(board)]}`;
/** 같은 순위표를 짧은 시간에 반복해서 받지 않게 하는 보관 시간 (탭을 오가는 것만으로 서버 한도에 걸리지 않도록) */
const CACHE_MS = 15_000;

const mmss = (sec: number): string => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

function shortDate(at: number): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** 한 사람이 가졌던 무기·패시브를 아이콘과 단계로, 그 뒤에 고른 결정(1.2.0)을 도장으로 늘어놓는다. 이름은 서버가 보낸 값이라 텍스트 노드로만 넣는다 */
function itemLine(items: LeaderboardItem[], adrs: readonly AdrId[], who: string | null): HTMLElement {
  const line = node('span', 'row__items');
  // 진화한 무기는 단계 대신 '진화' (단계가 하나뿐이다)
  const label = items.map((it) => `${UPGRADES[it.id].name} ${evolutionOf(it.id) ? '진화' : `${it.level}단계`}`).join(', ');
  const said = [label && `아이템: ${label}`, adrs.length > 0 && `결정: ${adrs.map((id) => ADRS[id].name).join(', ')}`].filter(Boolean).join('. ');
  line.setAttribute('aria-label', who ? `${who}의 ${said}` : said);
  if (who) line.append(node('small', 'row__who', who));
  for (const it of items) {
    const def = UPGRADES[it.id];
    const evolved = evolutionOf(it.id) !== undefined;
    const item = node('span', `row__item row__item--${def.kind}${evolved ? ' row__item--evolved' : ''}`);
    item.title = evolved ? `${def.name} (진화)` : `${def.name} Lv.${it.level}`;
    item.setAttribute('aria-hidden', 'true');
    item.append(node('span', 'chip__icon', def.icon), node('b', '', evolved ? '★' : String(it.level)));
    line.append(item);
  }
  for (const id of adrs) {
    const stamp = node('span', 'row__item row__item--adr');
    stamp.title = `결정: ${ADRS[id].name}`;
    stamp.setAttribute('aria-hidden', 'true');
    stamp.append(node('span', 'chip__icon', ADRS[id].icon));
    line.append(stamp);
  }
  return line;
}

/** 이름 앞의 시작 무기 아이콘 (무기는 net.ts 가 "진화하지 않은 무기 id" 인지 확인했다. 아이콘과 이름은 우리 목록의 것) */
function startIcon(id: WeaponId): HTMLElement {
  const def = UPGRADES[id];
  const icon = node('span', 'row__start chip__icon', def.icon);
  icon.title = `시작 무기: ${def.name}`;
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', `시작 무기 ${def.name}`);
  return icon;
}

/** 이름 앞의 캐릭터 아이콘 (0.9.0 전 기록은 신입) */
function charIcon(id: CharacterId): HTMLElement {
  const def = CHARACTERS[id];
  const icon = node('span', 'row__start chip__icon', def.icon);
  icon.title = `캐릭터: ${def.name}`;
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', `캐릭터 ${def.name}`);
  return icon;
}

export class Leaderboard {
  private readonly root = document.getElementById('screen-board') as HTMLElement;
  private readonly body = document.getElementById('board-body') as HTMLElement;
  private readonly note = document.getElementById('board-note') as HTMLElement;
  private readonly closeBtn = document.getElementById('btn-board-close') as HTMLButtonElement;
  private readonly tabs: Record<BoardKind, HTMLButtonElement> = {
    solo: document.getElementById('tab-board-solo') as HTMLButtonElement,
    coop: document.getElementById('tab-board-coop') as HTMLButtonElement,
  };
  /** 스테이지 고르기 (혼자·함께 탭 위). 스테이지 목록에서 만든다: 스테이지가 늘면 버튼도 는다 */
  private readonly stageRow = document.getElementById('board-stages') as HTMLElement;
  private readonly stageBtns = new Map<StageId, HTMLButtonElement>();
  /** 시즌 고르기 (1.0.0). 서버가 알려 준 시즌이 둘 이상일 때만 보인다 */
  private readonly seasonRow = document.getElementById('board-seasons') as HTMLElement;
  /** 보고 있는 시즌. null 이면 지금 시즌 */
  private season: number | null = null;

  private board: BoardId = 'solo';
  private mine: MyPlace | null = null;
  private seq = 0;
  private abort: AbortController | null = null;
  private cache: Partial<Record<string, { at: number; data: LeaderboardResponse }>> = {};
  private opener: HTMLElement | null = null;
  /** 열려 있는 동안 뒤 화면을 포커스/읽기에서 빼 둔다 (Tab 으로 뒤의 버튼에 닿지 않게) */
  private readonly behind: HTMLElement[];

  constructor(behind: HTMLElement[]) {
    this.behind = behind;
    this.closeBtn.addEventListener('click', () => this.close());
    // 배경(패널 바깥)을 눌러도 닫는다
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    for (const id of ['solo', 'coop'] as const) {
      this.tabs[id].addEventListener('click', () => this.select(boardFor(id, boardStage(this.board)), false));
      this.tabs[id].addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next: BoardKind = id === 'solo' ? 'coop' : 'solo';
        this.select(boardFor(next, boardStage(this.board)), false);
        this.tabs[next].focus();
      });
    }
    for (const id of STAGE_IDS) {
      const def = STAGES[id];
      const btn = node('button', 'stagetab');
      btn.type = 'button';
      btn.append(node('span', 'stagetab__icon', def.icon), node('span', '', def.name));
      btn.title = def.name;
      btn.setAttribute('aria-label', def.name);
      btn.setAttribute('aria-pressed', String(id === DEFAULT_STAGE));
      btn.addEventListener('click', () => this.select(boardFor(boardKind(this.board), id), false));
      this.stageBtns.set(id, btn);
      this.stageRow.append(btn);
    }
    this.root.addEventListener('keydown', (e) => {
      // 오버레이 안에서만 Tab 을 돌린다 (뒤 화면은 inert 이지만 브라우저 주소창으로 빠지는 것도 막는다).
      // 실제로 Tab 이 멈추는 것만 센다: 선택되지 않은 탭은 tabindex=-1 이라 건너뛴다 (화살표 키로 옮긴다).
      if (e.key !== 'Tab') return;
      const items = [this.closeBtn, ...this.stageBtns.values(), this.tabs.solo, this.tabs.coop, ...this.seasonRow.querySelectorAll<HTMLElement>('button'), this.body, ...this.body.querySelectorAll<HTMLElement>('button')].filter(
        (item) => item.tabIndex >= 0,
      );
      const first = items[0]!;
      const lastItem = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** 방금 끝난 판의 순위를 알려 둔다. 열 때 그 줄을 강조한다. */
  setMine(place: MyPlace | null): void {
    this.mine = place;
    if (place) delete this.cache[place.board]; // 새 기록이 올라갔으니 보관해 둔 목록은 낡았다 (지금 시즌의 칸)
  }

  open(board: BoardId, fresh = false): void {
    if (!this.isOpen) {
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.root.classList.remove('hidden');
      for (const b of this.behind) b.inert = true;
      this.season = null; // 열 때는 늘 지금 시즌부터
    }
    this.select(board, fresh);
    this.closeBtn.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.abort?.abort();
    this.seq++;
    this.root.classList.add('hidden');
    for (const b of this.behind) b.inert = false;
    const back = this.opener;
    this.opener = null;
    // 뒤 화면이 그 사이에 사라졌다면(다른 단계로 넘어감) 포커스는 건드리지 않는다
    if (back && back.isConnected && back.offsetParent !== null) back.focus({ preventScroll: true });
  }

  private select(board: BoardId, fresh: boolean): void {
    this.board = board;
    const kind = boardKind(board);
    const stage = boardStage(board);
    for (const [id, btn] of this.stageBtns) {
      const on = id === stage;
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('stagetab--on', on);
    }
    for (const id of ['solo', 'coop'] as const) {
      const on = id === kind;
      this.tabs[id].setAttribute('aria-selected', String(on));
      this.tabs[id].tabIndex = on ? 0 : -1;
      this.tabs[id].classList.toggle('tab--on', on);
    }
    void this.load(fresh);
  }

  private async load(force: boolean): Promise<void> {
    const board = this.board;
    const season = this.season;
    const key = season === null ? board : `${board}@${season}`;
    this.abort?.abort();
    const seq = ++this.seq;
    const hit = this.cache[key];
    if (!force && hit && Date.now() - hit.at < CACHE_MS) {
      this.render(hit.data);
      return;
    }
    this.abort = new AbortController();
    this.note.classList.add('hidden');
    this.body.setAttribute('aria-busy', 'true');
    this.body.replaceChildren(node('p', 'board__msg', '불러오는 중… 서버가 잠들어 있었다면 1분쯤 걸릴 수 있어요.'));
    try {
      const data = await fetchLeaderboard(board, this.abort.signal, season ?? undefined);
      if (seq !== this.seq) return; // 그 사이 다른 탭을 눌렀거나 닫았다
      // 서버가 저장된 기록을 아직 불러오는 중이면 목록이 곧 바뀌므로 보관하지 않는다
      if (data.loading) delete this.cache[key];
      else this.cache[key] = { at: Date.now(), data };
      this.render(data);
    } catch (err) {
      if (seq !== this.seq) return;
      const msg = err instanceof LeaderboardError ? err.message : '순위표를 불러오지 못했어요.';
      const retry = node('button', 'btn board__retry', '↻ 다시 시도');
      retry.type = 'button';
      retry.addEventListener('click', () => void this.load(true));
      this.body.replaceChildren(node('p', 'board__msg board__msg--error', msg), retry);
      this.body.removeAttribute('aria-busy');
    }
  }

  /** 시즌 버튼을 서버가 알려 준 목록으로 다시 만든다 (지금 시즌이 맨 앞, 지난 시즌은 최근 것부터) */
  private renderSeasons(data: LeaderboardResponse): void {
    const list = [data.current, ...data.seasons.filter((n) => n !== data.current).sort((a, b) => b - a)];
    this.seasonRow.classList.toggle('hidden', list.length < 2);
    if (list.length < 2) {
      this.seasonRow.replaceChildren();
      return;
    }
    const viewing = this.season ?? data.current;
    this.seasonRow.replaceChildren(
      ...list.map((n) => {
        const on = n === viewing;
        const btn = node('button', `seasontab${on ? ' seasontab--on' : ''}`, n === data.current ? `시즌 ${n} (지금)` : `시즌 ${n}`);
        btn.type = 'button';
        btn.setAttribute('aria-pressed', String(on));
        btn.addEventListener('click', () => {
          const next = n === data.current ? null : n;
          if (next === this.season) return;
          this.season = next;
          void this.load(false);
          // 다시 만들어진 같은 버튼에 포커스를 둔다 (키보드로 고를 때 자리를 잃지 않게)
          queueMicrotask(() => this.seasonRow.querySelector<HTMLElement>(`[data-season="${n}"]`)?.focus({ preventScroll: true }));
        });
        btn.dataset.season = String(n);
        return btn;
      }),
    );
  }

  private render(data: LeaderboardResponse): void {
    this.body.removeAttribute('aria-busy');
    this.renderSeasons(data);
    const past = data.season !== data.current;
    const note = past
      ? `지난 시즌(시즌 ${data.season}) 기록이에요. 새 기록은 지금 시즌에 올라가요.`
      : !data.persistent
      ? '기록은 서버 메모리에 있어서 서버가 다시 시작되면 사라져요.'
      : data.loading
        ? '저장된 기록을 아직 불러오지 못했어요. 잠시 뒤 다시 열면 목록과 순위가 달라질 수 있어요.'
        : '';
    this.note.classList.toggle('hidden', !note);
    this.note.textContent = note;
    if (data.entries.length === 0) {
      const empty = data.loading
        ? '저장된 기록을 불러오는 중이에요. 잠시 뒤 다시 열어 주세요.'
        : past
          ? '이 시즌에는 이 순위표의 기록이 없어요.'
          : '아직 기록이 없어요. 첫 번째 배포의 주인공이 되어보세요!';
      this.body.replaceChildren(node('p', 'board__msg', empty));
      return;
    }
    const m = this.mine;
    const list = node('ol', 'rows');
    list.setAttribute('aria-label', `${boardLabel(data.board)} 순위표`);
    const mineRank = m && m.board === data.board && !past ? findMine(data.entries, m) : -1;
    let mineRow: HTMLElement | null = null;
    let hasShares = false;
    let hasItems = false;
    let hasStarts = false;
    let hasAdrs = false;
    let hasSev1 = false;
    for (const e of data.entries.slice(0, LEADERBOARD_SIZE)) {
      const li = node('li', 'row');
      const rank = node('span', `row__rank${e.rank <= 3 ? ` row__rank--${e.rank}` : ''}`, String(e.rank));
      // 이름은 서버가 기여도 순으로 보낸다. 기여도가 있으면 이름 옆에 함께 적는다 (문자열은 전부 텍스트 노드로만 넣는다)
      const names = node('span', 'row__names');
      const shares = sharesOf(e.killsBy, e.names.length);
      if (shares) hasShares = true;
      // 시작 무기 (0.4.0 부터 남긴다). 진화하면 아이템 줄에서 사라지므로 이름 앞에 따로 둔다
      const starts = e.startsBy && e.startsBy.length === e.names.length ? e.startsBy : null;
      if (starts) hasStarts = true;
      // 캐릭터 (0.9.0 부터 남긴다. 그 전 기록은 모두 신입이었다)
      const chars = boardCharacters(e.charsBy, e.names.length);
      e.names.forEach((name, i) => {
        if (i > 0) names.append(shares ? ' · ' : ', ');
        names.append(charIcon(chars[i]!));
        if (starts) names.append(startIcon(starts[i]!));
        names.append(name);
        if (shares) names.append(node('small', 'row__share', ` ${shares[i]}%`));
      });
      // 판이 끝날 때(쓰러졌으면 쓰러질 때) 가진 아이템. 이 값을 남기기 전의 기록에는 없어서 비워 둔다
      const items: HTMLElement[] = [];
      const itemsBy = e.itemsBy && e.itemsBy.length === e.names.length ? e.itemsBy : null;
      // 고른 결정 (1.2.0 부터 남긴다. 길이는 net.ts 가 이름 수와 맞는지 확인했다)
      const adrsBy = e.adrsBy ?? null;
      e.names.forEach((name, i) => {
        const list = itemsBy?.[i] ?? [];
        const adrs = adrsBy?.[i] ?? [];
        if (list.length === 0 && adrs.length === 0) return;
        if (list.length > 0) hasItems = true;
        if (adrs.length > 0) hasAdrs = true;
        items.push(itemLine(list, adrs, e.names.length > 1 ? name : null));
      });
      const meta = node('span', 'row__meta');
      for (const t of [`⏱ ${mmss(e.time)}`, `🐛 ${e.kills}`, `Lv.${e.level}`, shortDate(e.at)]) if (t) meta.append(node('span', '', t));
      // 전면 장애를 쓰러뜨리고 끝난 판
      if (e.sev1) {
        hasSev1 = true;
        const badge = node('span', 'row__sev1', '🚨 무중단');
        badge.title = '전면 장애를 쓰러뜨린 판';
        meta.append(badge);
      }
      li.append(rank, names, ...items, meta);
      if (e.rank === mineRank) {
        li.classList.add('row--mine');
        names.append(node('em', '', '내 기록'));
        mineRow = li;
      }
      list.append(li);
    }
    this.body.replaceChildren(list);
    const legend = [
      // 줄 세우는 법 (0.5.0 부터). 서버의 compareRuns·playerKey 와 같은 말
      `${STAGE_TIME / 60}분을 버틴 판은 처치 수로, 나머지는 버틴 시간으로 줄을 세워요`,
      boardKind(data.board) === 'solo' ? '이름마다 가장 좋은 기록 하나만 보여요' : '같은 사람들끼리 한 판은 가장 좋은 기록 하나만 보여요',
      hasStarts ? '이름 앞 아이콘은 캐릭터와 시작 무기예요' : '이름 앞 아이콘은 캐릭터예요',
      hasShares ? '이름 옆 % 는 처치 기여도예요 (기여도가 큰 사람부터)' : '',
      hasItems ? '아이콘은 끝날 때 가진 무기·패시브, 숫자는 단계예요' : '',
      hasAdrs ? '점선 칸은 고른 결정이에요' : '',
      hasSev1 ? '🚨 는 전면 장애를 쓰러뜨린 판이에요' : '',
    ].filter(Boolean);
    if (legend.length > 0) this.body.append(node('p', 'board__legend', legend.join(' · ')));
    this.body.scrollTop = 0;
    // 내 기록이 아래쪽 순위라면 보이는 곳으로 가져온다 (스크롤은 목록 안에서만)
    mineRow?.scrollIntoView({ block: 'nearest' });
  }
}
