import {
  ADR_TIMES,
  APP_VERSION,
  ENEMY_IDS,
  FIELD_ITEMS,
  FIELD_ITEM_KINDS,
  GAME_TITLE,
  LEADERBOARD_MIN_SECONDS,
  LEADERBOARD_SIZE,
  MAX_PAUSE_SECONDS,
  MONDAY_GRACE,
  MAX_REROLLS,
  PASSIVE_IDS,
  PASSIVE_SLOTS,
  RELEASES,
  ROOM_CODE_LEN,
  STAGE_TIME,
  UPGRADES,
  WEAPON_IDS,
  evolutionOf,
  normalizeRoomCode,
  sanitizeName,
  themeAt,
  unseenReleases,
  weaponSlotsOf,
  type AdrId,
  type BoardId,
  type FieldItemKind,
  type GameMode,
  type Offer,
  type RosterPlayer,
  type RunResult,
  type ServerMsg,
  type Snapshot,
  type UnrankedReason,
  type UpgradeId,
} from '@friday-deploy/shared';
import { offerInstall, savePage } from './app';
import { applyTheme } from './apply-theme';
import { Sound } from './audio';
import { magnetPeerText, magnetText, noticeRank, refillText } from './alerts';
import { Toasts, type ToastFn, type ToastKind, type ToastOptions } from './toasts';
import { STAMP_MS, stampCard } from './adr-screen';
import { BEST_KEY, bestLine, goalsOf, noteBest, type Goal } from './best';
import { BossCard } from './boss-card';
import { chestText, type ChestMsg } from './chest';
import { ChestScreen } from './chest-screen';
import { endSceneFor, type EndFacts, type EndScene } from './end-scene';
import { FinaleView } from './finale-scene';
import { Haptics, hasVibration } from './haptics';
import { adrWindow, columnsOf, levelupWindow, paintOffer, type OfferWindow } from './offer-card';
import { calmNow } from './dom';
import { SETTINGS_KEY, audible, defaultsFor, readSettings, toggleMute, volumeOf, writeSettings, type Settings } from './settings';
import { paintInvited } from './invited';
import { sceneKey } from './move-keys';
import { moodOf } from './music-mood';
import { ownName, randomName } from './names';
import { RaiseView } from './raise-draw';
import type { SfxId } from './sounds';
import { fellAt, parseReport } from './report';
import { ReportScreen } from './report-screen';
import { SettingsScreen } from './settings-screen';
import { TicketView } from './ticket-draw';
import { newlyReady, readyMaterials, readyText } from './evolve';
import { EvolveView } from './evolve-draw';
import { newsOnVisit } from './first-visit';
import { CHAIN_MS, OFFER_GUARD_MS, freshKey, guardUntil, offerKeyOf } from './focus-nav';
import { Input } from './input';
import { sendInvite, takeInvite, type InviteData } from './invite';
import { keptOnRestart, resultHead, resultRows } from './result';
import { shareText } from './result-share';
import { Leaderboard } from './leaderboard';
import { loadoutOf, type LoadoutItem } from './loadout';
import { DANGER_DONE_KEY, DangerTip, GUIDE_DONE_KEY, Guide } from './guide';
import { ReleaseNotes } from './notes';
import { CodexScreen } from './codex-screen';
import { AchievementsScreen } from './achv-screen';
import { CODEX_KEY, mergeCodex, parseCodex, recordAdrs, recordEnemies, recordUpgrades, serializeCodex } from './codex';
import { Minimap } from './minimap';
import { CLOSE_DESYNC, CLOSE_TIMEOUT, ConnectError, Net } from './net';
import { STARTER_STORE, readStarter, rosterStarter, starterLine, starterOptions, starterTip } from './starter';
import { starterIndex, type StarterId } from '@friday-deploy/shared';
import { STAGE_STORE, readStage, rosterStage, stageBrief, stageIndex, stageLine, stageOptions, stageTip } from './stage';
import { CHARACTER_STORE, characterBrief, characterLabel, characterLine, characterOptions, characterTip, readCharacter, rosterCharacter } from './character';
import {
  ACHIEVEMENTS,
  ACHIEVEMENTS_KEY,
  achievementEntries,
  achievementSummary,
  achievementText,
  grandfather,
  mergeProgress,
  parseProgress,
  nextGoal,
  recordRun,
  serializeProgress,
  type AchievementId,
  type RunFacts,
} from './achievements';
import { characterIndex, type CharacterId } from '@friday-deploy/shared';
import { STAGES, boardFor, boardKind, boardStage, isBoardId, type StageId } from '@friday-deploy/shared';
import { RESTART_REASON } from '@friday-deploy/shared';
import type { Box } from './edge';
import { Renderer } from './render';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const el = {
  canvas: $<HTMLCanvasElement>('game'),
  hud: $('hud'),
  title: $('screen-title'),
  lobby: $('screen-lobby'),
  levelup: $('screen-levelup'),
  pause: $('screen-pause'),
  over: $('screen-over'),
  name: $<HTMLInputElement>('name-input'),
  code: $<HTMLInputElement>('code-input'),
  solo: $<HTMLButtonElement>('btn-solo'),
  create: $<HTMLButtonElement>('btn-create'),
  join: $<HTMLButtonElement>('btn-join'),
  retry: $<HTMLButtonElement>('btn-retry'),
  home: $<HTMLButtonElement>('btn-home'),
  status: $('status-text'),
  pickDesc: $('pick-desc'),
  lobbyCode: $('lobby-code'),
  lobbyPlayers: $('lobby-players'),
  lobbyStatus: $('lobby-status'),
  invite: $<HTMLButtonElement>('btn-invite'),
  start: $<HTMLButtonElement>('btn-start'),
  leave: $<HTMLButtonElement>('btn-leave'),
  pauseBtn: $<HTMLButtonElement>('btn-pause'),
  pauseTitle: $('pause-title'),
  pauseSub: $('pause-sub'),
  pauseCode: $('pause-code'),
  pauseItems: $('pause-items'),
  resume: $<HTMLButtonElement>('btn-resume'),
  minimapBtn: $<HTMLButtonElement>('btn-minimap'),
  settingsBtn: $<HTMLButtonElement>('btn-settings'),
  titleSettings: $<HTMLButtonElement>('btn-title-settings'),
  soundBtn: $<HTMLButtonElement>('btn-sound'),
  quit: $<HTMLButtonElement>('btn-quit'),
  minimap: $<HTMLCanvasElement>('minimap'),
  reconnect: $('screen-reconnect'),
  reconnectSub: $('reconnect-sub'),
  reconnectQuit: $<HTMLButtonElement>('btn-reconnect-quit'),
  levelupScreen: $('screen-levelup'),
  chestScreen: $('screen-chest'),
  spectate: $('spectate-text'),
  spectateRaise: $('spectate-raise'),
  fx: $('stage-fx'),
  levelupPanel: $('levelup-panel'),
  lobbyPanel: $('lobby-panel'),
  levelupTitle: $('levelup-title'),
  levelupBadge: $('levelup-badge'),
  levelupSub: $('levelup-sub'),
  toast: $('toast-text'),
  guide: $('guide-text'),
  bossCard: $('boss-card'),
  banner: $('hud-banner'),
  version: $('btn-version'),
  offers: $('offers'),
  offerTimer: $('offer-timer'),
  offerSlots: $('offer-slots'),
  reroll: $<HTMLButtonElement>('btn-reroll'),
  rerollLeft: $('reroll-left'),
  result: $('result'),
  place: $('result-place'),
  resultHint: $('result-hint'),
  resultGone: $('result-gone'),
  overBody: $('over-body'),
  overTitle: $('over-title'),
  overSub: $('over-sub'),
  resultBoard: $<HTMLButtonElement>('btn-result-board'),
  share: $<HTMLButtonElement>('btn-share'),
  shareLabel: $('share-label'),
  boardBtn: $<HTMLButtonElement>('btn-board'),
  codexBtn: $<HTMLButtonElement>('btn-codex'),
  achvBtn: $<HTMLButtonElement>('btn-achv'),
  resultAchv: $('result-achv'),
  hpFill: $('hp-fill'),
  hpText: $('hp-text'),
  xpFill: $('xp-fill'),
  lvText: $('lv-text'),
  time: $('time-text'),
  kills: $('kill-text'),
  loadout: $('loadout'),
};

document.title = GAME_TITLE;
$('title-text').textContent = GAME_TITLE;

// 방향키·WASD 는 판이 진행 중이고 겹친 화면(메뉴, 선택창, 다시 연결 중, 순위표, 새 소식)이 없을 때만 이동으로 받는다.
// 그 밖에는 브라우저에 맡긴다 (순위표·새 소식 목록을 방향키로 스크롤하는 등). 판 중에 겹친 화면이 떠 있으면 무엇이 눌려 있는지만
// 기억해서, 닫히면 누르고 있던 방향으로 바로 이어서 움직인다 (move-keys.ts 의 KeyMode)
const input = new Input(el.canvas, () => {
  if (phase !== 'playing') return 'off';
  const covered = menuOpen || !el.levelup.classList.contains('hidden') || chest.isOpen || settingsScreen.isOpen || ending !== null || reconnecting || board.isOpen || notes.isOpen || codexScreen.isOpen || achvScreen.isOpen;
  return covered ? 'hold' : 'move';
});
// 여기까지 왔으면 게임 코드는 다 받았다: 이제 픽셀 글꼴을 받는다 (style.css 의 :root.pixel)
document.documentElement.classList.add('pixel');
const renderer = new Renderer(el.canvas, input);
const minimap = new Minimap(el.minimap);
// 계절·행사 테마 (색, 바닥, 눈, 캐릭터 장식, 타이틀 문구). 날짜로 고른다: packages/shared/src/theme.ts 의 THEME_SCHEDULE
// (보이는 것만 바꾸므로 브라우저 시계를 쓴다. 기간이 끝나면 다음에 불러올 때 다음 기간의 테마나 기본 화면)
// 효과음과 배경음악 (소리 파일 없이 브라우저가 만든다. audio.ts). 테마가 음악을 바꿀 수 있다
const sound = new Sound();
applyTheme(themeAt(Date.now()), [renderer, sound]);
const haptics = new Haptics();
renderer.onCue = (cue) => {
  sound.cue(cue);
  haptics.cue(cue);
};
sound.playMusic('title');
// 순위표가 열려 있는 동안 뒤 화면은 포커스를 받지 않는다
const board = new Leaderboard([el.title, el.over, el.lobby]);
const notes = new ReleaseNotes([el.title, el.over, el.lobby]);
const codexScreen = new CodexScreen([el.title, el.over, el.lobby]);
const achvScreen = new AchievementsScreen([el.title, el.over, el.lobby]);

/* ───────────── 1.2.0 의 새 화면들 ─────────────
 * 저마다 다른 파일에 있고, 여기서는 만들고 부르기만 한다. 넘기는 것(host)의 뜻은 그 파일에 적혀 있다.
 * 월드 위에 그리는 것은 렌더러의 층으로 등록한다 (layers.ts. 그리는 차례 = 등록한 차례) */
const say: ToastFn = (text, kind, opts) => toast(text, kind, opts);
/** 창과 보스 화면의 소리는 진동과 함께 (어떤 소리에 울리는지는 haptics.ts) */
const ring = (id: SfxId, pitch?: number): void => {
  sound.play(id, pitch);
  haptics.play(id);
};
const finaleView = new FinaleView({ count: $('finale-count'), banner: el.banner, toast: say, play: ring, renderer });
// 쓰러져 있으면 티켓 알림과 화살표가 없다: 소리와 진동만 나면 나를 부르는 소리로 들린다
const tickets = new TicketView({ toast: say, play: (id: SfxId, pitch?: number) => void (myAlive && ring(id, pitch)) });
const raises = new RaiseView({ toast: say, nameOf: (pid) => roster.find((p) => p.id === pid)?.name });
const evolves = new EvolveView();
for (const layer of [finaleView, tickets, raises, evolves]) renderer.addLayer(layer);
const bossCard = new BossCard({ edge: $('boss-edge'), card: el.bossCard, bar: $('boss-bar'), banner: el.banner, toast: say, drop: dropToast, play: ring });
/** 가장 최근에 연 상자 (창을 띠로 바꿀 때 쓴다) */
let lastChest: ChestMsg | null = null;
const chest = new ChestScreen({
  root: el.chestScreen,
  strip: $('chest-strip'),
  play: ring,
  tick: () => haptics.tick(),
  owned: () => myUp,
  // 도감에 이미 있으면 본 것이다. 상자 소식은 그 틱의 스냅샷보다 먼저 와서, 이번에 처음 이룬 것은 아직 없다
  seen: (id) => codex.u.has(id),
  closed: (no) => {
    net.sendOpened(no);
    windowShutAt = performance.now();
    resumeUntil = performance.now() + RESUME_GRACE_MS;
  },
});
const reportScreen = new ReportScreen($('result-why'), $('result-report'));
const settingsScreen = new SettingsScreen([el.pause, el.title], { change: changeSettings, vibration: hasVibration });

type Phase = 'title' | 'connecting' | 'lobby' | 'playing' | 'over';
let phase: Phase = 'title';
let mode: GameMode = 'solo';
let roomCode = '';
let myId = -1;
let hostId = -1;
let roster: RosterPlayer[] = [];
let gotResult = false;
let lastError = '';
let menuOpen = false;
/** 서버가 확인해 준 솔로 일시정지가 시작된 시각 (선택 제한 시간 표시를 그만큼 미루는 데 쓴다) */
let pausedSince = 0;
/**
 * 혼자 하는 판에서 내가 방금 게임을 다시 움직이게 했다(선택지를 골랐거나 메뉴를 닫았다): 이 시각까지는 서버의 답을 기다리지 않고
 * 내 캐릭터를 바로 움직여 그린다. 함께 하는 판에서는 쓰지 않는다 (다른 사람이 고르는 중이면 월드가 계속 멈춰 있다).
 */
let resumeUntil = 0;
const RESUME_GRACE_MS = 600;
let offerDeadline = 0;
let loadoutKey = '';
/** 마지막 스냅샷의 내 강화 단계 (레벨업 선택지에 진화 안내를 붙일 때, 메뉴의 가진 아이템 목록에 쓴다) */
let myUp: Partial<Record<UpgradeId, number>> = {};
/** 마지막 스냅샷의 내 부활 수 (백업 + 스냅샷. 메뉴의 가진 아이템 목록에 쓴다) */
let myRevives = 0;
let myOvertimePay = 0;
/** 마지막 스냅샷의 내 결정 (고른 순서. 메뉴와 업적에 쓴다) */
let myAdr: readonly AdrId[] = [];
/** 지금 떠 있는 선택지 카드와 그 강화 (진화 안내를 새 스냅샷에 맞춰 다시 쓴다) */
let offerCards: { offer: Offer; btn: HTMLElement }[] = [];
/** 지금 떠 있는 창의 카드들 (레벨업이든 결정이든. 키보드로 고를 때 쓴다) */
let offerBtns: readonly HTMLButtonElement[] = [];
/** 카드를 이미 골랐다: 도장이 찍히는 동안 다른 카드를 또 고르지 않게 (창이 닫히면 0) */
let stampTimer = 0;
/** 이 브라우저의 첫 판인지: 레벨업 카드의 진화 안내를 셋째 레벨업부터 보인다 */
let firstRun = false;
/** 이번 판에 '다음 보물상자에서 진화' 를 이미 알린 진화들 */
const toldReady = new Set<UpgradeId>();
/**
 * 새로고침을 보내고 새 선택지를 기다리는 중. 그동안에는 카드를 누를 수 없다: 서버는 받은 순서대로 처리하므로,
 * 기다리는 사이에 누른 카드의 번호는 아직 보지 못한 새 선택지에 쓰인다. 'key' 면 버튼에 초점을 두고 눌렀다 (답이 오면 초점을 되돌린다).
 * 'hot' 이면 R 키로 눌렀다 (초점은 창에 둔다)
 */
let rerollWait: false | 'pointer' | 'key' | 'hot' = false;
/** 지금 떠 있는 창의 열쇠: 레벨업은 레벨, 결정은 1000 + 번호 (서버가 보낸 값. 새로고침할 때 그대로 돌려보낸다) */
let offerKey = 0;
/**
 * 카드가 새로 뜬 뒤(창이 떴을 때, 이어서 다음 레벨이 떴을 때, 새로고침으로 바뀌었을 때, 창을 덮던 메뉴가 닫혔을 때) 잠깐은
 * 카드와 새로고침을 받지 않는다: 두 번 누르기(두 번 탭)의 두 번째가 아직 보지 못한 새 카드에 쓰이거나, 창이 뜨는 순간
 * 화면을 누르던 손가락이 카드를 골라 버리지 않게. 그동안은 카드를 흐리게 둔다 (style.css 의 .levelup--guard)
 */
let offersReadyAt = 0;
/** 막기 시작한 때. 막는 동안 또 누르면 받는 때가 조금씩 미뤄지는데 (focus-nav.ts 의 guardUntil), 여기서부터 세어 끝이 있다 */
let guardedAt = 0;
/** 그렇게 미루는 창인지: 앞의 창(상자, 고르기, 메뉴)에 바로 이어서 뜬 창과 결과 창만. 그 밖에는 언제나 0.4초 */
let guardChain = false;
/** 앞의 창이 닫힌 때 */
let windowShutAt = -Infinity;
/** 지금 화면을 누르고 있는 손가락들과, 그 가운데 카드가 뜨기 전부터 누르고 있던 것 */
const pressing = new Set<number>();
const pressedBefore = new Set<number>();
function guardOffers(): void {
  guardedAt = performance.now();
  guardChain = guardedAt - windowShutAt < CHAIN_MS;
  offersReadyAt = guardedAt + OFFER_GUARD_MS;
  for (const id of pressing) pressedBefore.add(id);
  el.levelup.classList.add('levelup--guard');
}
// 조이스틱을 잡고 가만히 있던 손가락은 창이 뜨고 한참 뒤에 떼어도 그 자리의 카드를 누른 것이 된다 (떼는 순간 누르기가 온다): 그 한 번은 받지 않는다
window.addEventListener(
  'pointerdown',
  (e) => {
    pressing.add(e.pointerId);
    pressedBefore.delete(e.pointerId);
    offersReadyAt = guardUntil(guardedAt, offersReadyAt, performance.now(), offerKey >= 1000 && !el.levelup.classList.contains('hidden'), guardChain);
  },
  { capture: true, passive: true },
);
for (const type of ['pointerup', 'pointercancel'] as const) {
  window.addEventListener(
    type,
    (e) => {
      pressing.delete(e.pointerId);
      if (pressedBefore.delete(e.pointerId)) offersReadyAt = Math.max(offersReadyAt, performance.now() + 100);
    },
    { capture: true, passive: true },
  );
}
/** 방금 끝난 판이 오른 순위표 (결과 화면의 "순위표 보기" 버튼이 이 순위표를 연다) */
let resultBoard: BoardId | null = null;

/** 이 탭에서만 유지되는 저장소 (새로고침해도 남고, 탭을 닫으면 사라진다) */
const tab = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      /* 사생활 보호 모드 등: 새로고침 뒤 이어하기만 안 된다 */
    }
  },
  remove(key: string): void {
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* 위와 같다 */
    }
  },
};

const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // 사생활 보호 모드 등
    }
  },
  /** 저장에 성공했는지 돌려준다 (사생활 보호 모드 등에서는 실패할 수 있다) */
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
};

/* 도감 (0.6.0): 가져 본 무기·진화·패시브와 마주친 버그. 이 브라우저에만 남는다 (서버로 보내지 않는다). 새로 적은 것이 있을 때만 저장한다.
 * 저장하기 직전에 저장된 값을 다시 읽어 합친다: 다른 탭이 그사이 적은 것을 덮어써 지우지 않게 (업적도 같다) */
const codex = parseCodex(store.get(CODEX_KEY));
function noteCodex(me: Snapshot['me'], enemies: Snapshot['e']): void {
  const a = recordUpgrades(codex, me.up);
  const b = recordEnemies(codex, enemies);
  const c = recordAdrs(codex, me.adr);
  if (!a && !b && !c) return;
  mergeCodex(codex, parseCodex(store.get(CODEX_KEY)));
  store.set(CODEX_KEY, serializeCodex(codex));
}

/* 업적과 해금 (0.9.0): 도감처럼 이 브라우저에만 남는다. 업적을 이루면 캐릭터나 스테이지가 열린다 (achievements.ts) */
const progress = parseProgress(store.get(ACHIEVEMENTS_KEY));
// 0.9.0 전에 이미 지하실을 해 본 브라우저는 지하실을 그대로 열어 둔다
if (grandfather(progress, codex, store.get('stage'))) store.set(ACHIEVEMENTS_KEY, serializeProgress(progress));
/** 이번 판에서 내 캐릭터가 한 번이라도 살아 있었는지 (관전만 한 판은 업적에 세지 않는다) */
let runHadBody = false;
/** 이번 판에 새로 이룬 업적 (결과 화면에 보여 준다. 새 판이 시작되면 비운다) */
let runAchievements: AchievementId[] = [];
/** 마지막으로 업적을 확인할 때의 이번 판 (결과 화면의 다음 목표에 쓴다) */
let runFacts: RunFacts | null = null;
/** 마지막으로 업적을 확인한 시각 (화면 시계, ms) */
let achvAt = -Infinity;

/** 업적 보상의 이름: "🧓 시니어 개발자", "🕯️ 레거시 지하실" */
function rewardName(u: { char?: CharacterId; stage?: StageId }): string {
  if (u.char) return characterLabel(u.char);
  if (u.stage) return `${STAGES[u.stage].icon} ${STAGES[u.stage].name}`;
  return '';
}

/** 이번 판의 내 캐릭터 (서버가 사람 목록에 실어 준 것. 아직 모르면 내가 고른 것) */
const runCharacter = (): CharacterId => rosterCharacter(roster.find((p) => p.id === myId)?.char)?.id ?? myCharacter;

/** 지금 판의 사실로 업적을 확인한다. 새로 이룬 것이 있으면 저장하고 알리고, 잠금 표시를 다시 그린다 */
function noteAchievements(facts: Omit<RunFacts, 'stage' | 'coop' | 'char' | 'adr' | 'raises'>): void {
  // 판이 끝났으면 다른 탭에서 적은 것을 먼저 합친다 (여러 판에 걸쳐 모으는 업적: 올스타 팀)
  let merged = facts.ended && mergeProgress(progress, parseProgress(store.get(ACHIEVEMENTS_KEY)));
  runFacts = { ...facts, stage: roomStage, coop: mode === 'coop', char: runCharacter(), adr: myAdr, raises: raises.raises };
  const found = recordRun(progress, runFacts, codex);
  // 판을 끝낸 캐릭터만 적힌 경우에도 저장한다 (recordRun 은 업적만 돌려준다)
  if (found.length === 0 && !facts.ended) return;
  const stored = parseProgress(store.get(ACHIEVEMENTS_KEY));
  merged = mergeProgress(progress, stored) || merged;
  store.set(ACHIEVEMENTS_KEY, serializeProgress(progress));
  if (found.length > 0 || merged) refreshLocks();
  // 다른 탭에서 이미 이룬 것은 새 업적이 아니다
  const fresh = found.filter((id) => !stored.a.has(id));
  runAchievements.push(...fresh);
  // 판이 끝나면서 이룬 것은 바로 결과 화면에 나온다 (showNewAchievements)
  if (facts.ended) return;
  for (const id of fresh) {
    const u = (ACHIEVEMENTS[id] as { unlocks?: { char?: CharacterId; stage?: StageId } }).unlocks;
    toast(achievementText(id, u ? rewardName(u) : undefined), 'item', { pinned: true });
  }
}

/** 다른 탭이 적은 업적과 도감을 이 탭에도 합친다. 업적이 늘었으면 잠금 표시를 다시 그린다 */
function takeStored(achievements: string | null, codexRaw: string | null): void {
  const stored = parseProgress(achievements);
  const storedCodex = parseCodex(codexRaw);
  mergeCodex(codex, storedCodex);
  const more = mergeProgress(progress, stored);
  // 1.0.0 화면을 띄워 둔 탭은 합치지 않고 덮어쓴다: 이 탭이 더 많이 알고 있으면 되살린다.
  // 읽지 못한 값(비었거나 모르는 형식)은 건드리지 않는다: 형식이 다른 두 버전의 탭이 서로 끝없이 고쳐 쓰지 않게
  if (stored.a.size > 0 && mergeProgress(stored, progress)) store.set(ACHIEVEMENTS_KEY, serializeProgress(progress));
  if (storedCodex.u.size > 0 && mergeCodex(storedCodex, codex)) store.set(CODEX_KEY, serializeCodex(codex));
  if (!more) return;
  refreshLocks();
  // 대기실의 스테이지는 방장만 고를 수 있다: 새로 만든 타일에도 그 표시를 다시 한다
  if (phase === 'lobby') renderLobby();
}
// 다른 탭이 저장하면 바로 온다 (이 탭이 저장한 것은 오지 않는다). 쉬고 있던 탭은 받지 못할 수 있어 화면으로 돌아올 때도 읽는다 (onBack)
window.addEventListener('storage', (e) => {
  if (e.key === ACHIEVEMENTS_KEY || e.key === CODEX_KEY) takeStored(store.get(ACHIEVEMENTS_KEY), store.get(CODEX_KEY));
});

/* 주의: 서버에서 온 문자열은 전부 textContent 로만 넣는다 (innerHTML 금지 → XSS 차단) */
function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const mmss = (sec: number): string => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

const ERRORS: Record<string, string> = {
  room_not_found: '그 코드의 방이 없어요. 코드를 다시 확인해주세요.',
  room_full: '방이 가득 찼거나 이미 끝난 방이에요.',
  server_full: '서버가 가득 찼어요. 잠시 후 다시 시도해주세요.',
  version_mismatch: '새 버전이 배포됐어요.', // 뒤에 새로고침 버튼이 붙는다 (setStatus)
  bad_session: '세션이 만료됐어요. 다시 시도해주세요.',
  lobby_idle: '대기실이 오래 비어 있어서 닫혔어요.',
  idle: '오랫동안 입력이 없어서 연결이 끊겼어요.',
  replaced: '다른 창에서 이 게임을 이어서 하고 있어요.',
  timeout: '인터넷이 불안정해서 연결이 끊겼어요. 연결을 확인하고 다시 시작해 주세요.',
  [RESTART_REASON]: '서버가 다시 시작돼서 연결이 끊겼어요. 아마 누가 금요일에 배포했나 봐요. 잠시 뒤 다시 시작해 주세요.',
  restart_lobby: '서버가 다시 시작돼서 방이 사라졌어요. 아마 누가 금요일에 배포했나 봐요. 한 사람이 새 방을 만들고 코드를 알려 주세요.',
  unstable: '인터넷이 불안정해서 연결이 자꾸 끊겨요. 연결을 확인하고 다시 시작해 주세요.',
  desync: '게임 화면을 이어 받지 못했어요. 다시 시작해 주세요.',
};

/** 타이틀 화면 아래의 안내 줄. 화면이 낮아 가려져 있으면 보이는 곳으로 스크롤한다. info: 오류가 아닌 진행 안내 */
function setStatus(text: string, info = false): void {
  el.status.textContent = text;
  // 새 버전 안내에는 새로고침 버튼을 붙인다: 앱으로 설치해서 열면 브라우저의 새로고침이 없다
  if (text === ERRORS.version_mismatch) {
    const btn = node('button', 'status__btn', '🔄 새로고침');
    btn.type = 'button';
    btn.addEventListener('click', () => void savedPage.reload());
    el.status.append(' ', btn);
  }
  el.status.classList.toggle('status--info', info);
  if (text) el.status.scrollIntoView({ block: 'nearest' });
}

function setPhase(next: Phase): void {
  if (next === 'playing' && phase !== 'playing') sound.play('start');
  phase = next;
  // 판이 끝나면 음악을 멈추고 끝나는 소리만 (결과 화면은 조용히). 그 밖에는 타이틀 곡
  sound.playMusic(next === 'playing' ? 'game' : next === 'over' ? null : 'title');
  // 순위표는 타이틀과 결과 화면에서만 연다. 판이 시작되거나 대기실로 넘어가면(페어에서 방장이 시작한 경우 등) 닫는다.
  if (next !== 'title' && next !== 'over') board.close();
  if (next !== 'title') notes.close();
  if (next !== 'title') codexScreen.close();
  if (next !== 'title') achvScreen.close();
  el.title.classList.toggle('hidden', next !== 'title' && next !== 'connecting');
  el.lobby.classList.toggle('hidden', next !== 'lobby');
  el.over.classList.toggle('hidden', next !== 'over');
  el.hud.classList.toggle('hidden', next !== 'playing' && next !== 'over');
  el.fx.classList.toggle('hidden', next !== 'playing');
  if (next !== 'playing') {
    // 판이 끝나거나 나가면 떠 있던 알림과 기다리던 알림, 누르고 있던 이동 입력도 치운다
    toasts.clear();
    drawToast();
    input.reset();
    hideLevelup();
    hideMenu();
    cancelEnding();
    chest.reset();
    bossCard.reset();
    settingsScreen.close();
    // 일시정지한 채로 판을 떠나면 "재개" 알림이 오지 않는다. 남겨 두면 다음 판의 선택 시간 표시가 틀어진다.
    pausedSince = 0;
  }
  // 결과 창 뒤의 Ⅱ 버튼으로 Tab 이 빠져나가지 않게
  el.hud.inert = next === 'over';
  if (next === 'over') guardResult();
  // 누른 버튼이 사라진 뒤에 초점이 아무 데도 없으면 Tab 이 처음부터 시작한다 (시작 버튼이 아니라 창에: 누르고 있던 Enter 로 시작되지 않게)
  if (next === 'lobby') el.lobbyPanel.focus({ preventScroll: true });
  if (next === 'title') showTitleBest();
  el.solo.disabled = el.create.disabled = el.join.disabled = next === 'connecting';
  offerReload();
}

/** 서버에 지금 화면과 다른 새 버전이 있다 (app.ts 가 조용히 확인했다) */
let newVersion = false;
/** 타이틀에 있을 때만 알리고, 다른 안내가 떠 있으면 덮지 않는다. 새로고침은 스스로 누르게 둔다 (닉네임을 적는 중일 수 있다) */
function offerReload(): void {
  if (newVersion && phase === 'title' && !el.status.textContent) setStatus(ERRORS.version_mismatch!, true);
}
const savedPage = savePage(() => {
  newVersion = true;
  offerReload();
});
offerInstall($('btn-install'));

/* ───────────── HUD ───────────── */

/**
 * 첫 판 안내 (guide.ts). 다 본 적이 없으면 새 판마다 처음부터 보여 주고, 다 보면 브라우저에 기억한다.
 * 선택창·메뉴로 멈춰 있거나 쓰러져 있는 동안은 흐르지 않는다. 문구는 textContent 로만 넣는다
 */
let guide = new Guide(true);
let myLevel = 1;
let myXp = 0;
let myAlive = true;
/** 내가 쓰러진 장면의 틱 (일어나면 다시 바뀐다). 판이 끝난 까닭이 방금 쓰러진 나인지 가리는 데 쓴다 */
let fellTick = -1;
/** 그때의 게임 시간(초)과, 내가 살아 있는 것을 마지막으로 본 때. 쓰러진 뒤에 새로고침했거나 끊긴 사이에 쓰러졌으면 언제인지 모르는 것이다 (null) */
let fellTime: number | null = null;
let aliveTime = -Infinity;
/** 붉은 자리(예고 공격)를 처음 만났을 때 한 번만. 1.1.1 까지 하던 사람에게도 처음 보는 것이라 첫 판 안내와 따로 센다 */
let dangerTip = new DangerTip(true);
function startGuide(): void {
  guide = new Guide(store.get(GUIDE_DONE_KEY) === '1', window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  firstRun = !guide.done && progress.a.size === 0;
  dangerTip = new DangerTip(store.get(DANGER_DONE_KEY) === '1');
  toldReady.clear();
  pizzaTold = false;
  achvAt = -Infinity;
  myLevel = 1;
  myXp = 0;
  myAlive = true;
  fellTick = -1;
  fellTime = null;
  aliveTime = -Infinity;
  el.guide.classList.add('hidden');
}
function stepGuide(real: number): void {
  // 보스 이름표와 띠는 같은 자리에 잠깐 뜬다: 겹치지 않게 그동안은 비켜 있고, 읽을 시간도 세지 않는다
  const headline = !el.bossCard.classList.contains('hidden') || !el.banner.classList.contains('hidden');
  const running = phase === 'playing' && myAlive && !menuOpen && pausedSince === 0 && el.levelup.classList.contains('hidden') && !chest.isOpen && !ending && !headline;
  if (!guide.done && phase === 'playing') {
    const moving = !menuOpen && (input.dx !== 0 || input.dy !== 0);
    if (guide.update({ dt: running ? real : 0, moving, level: myLevel, xp: myXp })) store.set(GUIDE_DONE_KEY, '1');
  }
  if (phase === 'playing' && dangerTip.update(running ? real : 0, renderer.danger)) store.set(DANGER_DONE_KEY, '1');
  // 붉은 자리는 지금 피해야 하는 것이라 차례를 기다리지 않고 먼저 말한다
  const text = phase === 'playing' && myAlive ? (dangerTip.text ?? guide.text) : null;
  if (text === null) {
    if (!el.guide.classList.contains('hidden')) el.guide.classList.add('hidden');
    return;
  }
  if (el.guide.textContent !== text) el.guide.textContent = text;
  el.guide.classList.toggle('hidden', !running);
}

function updateHud(s: Snapshot): void {
  const me = s.me;
  myLevel = me.level;
  myXp = me.xp;
  if (myAlive && !me.alive) {
    fellTick = s.tick;
    fellTime = s.time - aliveTime < 2 ? s.time : null;
  }
  if (me.alive) aliveTime = s.time;
  myAlive = me.alive;
  el.hpFill.style.width = `${Math.max(0, (me.hp / me.maxHp) * 100)}%`;
  el.hpText.textContent = `HP ${me.hp}/${me.maxHp}`;
  el.xpFill.style.width = `${Math.min(100, (me.xp / me.xpNext) * 100)}%`;
  el.lvText.textContent = `Lv.${me.level} · coverage ${Math.min(100, Math.floor((me.xp / me.xpNext) * 100))}%`;
  el.time.textContent = mmss(s.time);
  el.kills.textContent = `🐛 ${me.kills}`;
  // 관전 안내와 알림은 같은 자리에 뜬다. 쓰러지면 아이템 알림은 치운다 (주울 수도 없다).
  // 동료의 연결 소식은 관전 중에도 잠깐 관전 안내 대신 보여준다 (관전하는 사람이 동료를 가장 열심히 본다)
  const now = performance.now();
  if (!me.alive && toasts.dropItems(now)) drawToast();
  const peerNote = toasts.at(now)?.kind === 'peer';
  // 페어에서 쓰러졌거나(또는 누군가 쓰러진 뒤에 들어와서) 이번 판을 관전 중일 때
  el.spectate.classList.toggle('hidden', me.alive || mode !== 'coop' || phase !== 'playing' || peerNote);
  // 관전 안내의 둘째 줄: 쓰러진 나를 동료가 살리는 중인지, 살릴 수 있는지 (raise-draw.ts). 다시 일어날 길이 없으면 다음 판을 기다린다
  const raising = (!me.alive && mode === 'coop' && raises.spectateText(s)) || '이 판이 끝나면 다시 참가해요';
  if (el.spectateRaise.textContent !== raising) el.spectateRaise.textContent = raising;
  myUp = me.up;
  myAdr = me.adr;
  noteCodex(me, s.e);
  if (me.alive) runHadBody = true;
  // 업적은 1초에 한 번만 본다 (스냅샷은 1초에 20번 온다). 판이 끝날 때 over 에서 한 번 더 보므로 놓치지 않는다
  if (phase === 'playing' && runHadBody && now - achvAt >= 1000) {
    achvAt = now;
    noteAchievements({ time: s.time, kills: me.kills, level: me.level, up: me.up, overtimePay: me.overtimePay, tickets: tickets.closed, ended: false, watched: false });
  }
  myRevives = me.revives;
  myOvertimePay = me.overtimePay;
  const key = `${JSON.stringify(me.up)}|${me.revives}|${me.overtimePay}|${me.adr.join()}`;
  if (key !== loadoutKey) {
    loadoutKey = key;
    // 선택지가 스냅샷보다 먼저 왔을 수 있다 (새로 고친 뒤 이어하기, 같은 틱에 상자로 진화): 진화 안내를 지금 단계로 다시 쓴다
    refreshOfferHints();
    // 메뉴를 열어 둔 채로 강화가 바뀌었다 (함께 하기는 메뉴를 열어도 게임이 계속된다: 레벨업 선택, 보물상자): 목록도 다시 그린다
    if (menuOpen) renderPauseItems();
    // 보물상자를 열면 진화할 무기 (재료가 모두 갖춰졌다. 1개짜리 상자는 진화 하나만 하므로 여럿이면 차례로)
    const ready = readyMaterials(me.up);
    if (phase === 'playing' && me.alive) for (const id of newlyReady(me.up, toldReady)) toast(readyText(id), 'item', { pinned: true, key: `ready:${id}` });
    // 무기 칸, 패시브 칸을 따로 묶는다 (각각 최대 6개). 좁은 화면에서는 묶음마다 줄을 바꿔 무기와 패시브가 섞이지 않게 한다
    const chip = (id: UpgradeId, level: number): HTMLElement => {
      const def = UPGRADES[id];
      const evolved = evolutionOf(id) !== undefined;
      const c = node('span', `chip chip--${def.kind}${evolved ? ' chip--evolved' : ''}${ready.has(id) ? ' chip--ready' : ''}`);
      // 진화한 무기는 단계 대신 별 (더 오르지 않는다)
      c.append(node('span', 'chip__icon', def.icon), node('b', '', evolved ? '★' : String(level)));
      c.title = evolved ? `${def.name} (진화)` : ready.has(id) ? `${def.name} Lv.${level} · 보물상자를 열면 진화해요` : `${def.name} Lv.${level}`;
      return c;
    };
    const weapons = WEAPON_IDS.filter((id) => (me.up[id] ?? 0) > 0).map((id) => chip(id, me.up[id]!));
    const passives = PASSIVE_IDS.filter((id) => (me.up[id] ?? 0) > 0).map((id) => chip(id, me.up[id]!));
    showSlots(weapons.length, passives.length);
    // 가지고 있는 백업(부활): 패시브 뒤에 눈에 띄게
    if (me.revives > 0) {
      const c = node('span', 'chip chip--revive');
      c.append(node('span', 'chip__icon', FIELD_ITEMS.revive.icon), node('b', '', String(me.revives)));
      c.title = `되살아날 수 있는 횟수 ${me.revives}번 (백업·스냅샷)`;
      passives.push(c);
    }
    const groups: HTMLElement[] = [];
    for (const list of [weapons, passives]) {
      if (list.length === 0) continue;
      const g = node('span', 'loadout__group');
      g.append(...list);
      groups.push(g);
    }
    el.loadout.replaceChildren(...groups);
  }
  noticeItems(s);
  tellPizza(s);
}

/* ───────────── 아이템 알림 ───────────── */

/** 알림의 차례 (toasts.ts): 업적·진화·30분 경고·동료의 연결 소식은 덮이지 않고 차례로 뜬다 */
const toasts = new Toasts();
let toastTimer = 0;
/** 결전의 원인이 놓여 있다: 그동안 가벼운 알림과 다른 아이템의 알림은 띄우지 않는다 (지금 할 일이 묻히지 않게) */
let causeOut = false;
function toast(text: string, kind: ToastKind = 'item', opts: ToastOptions = {}): void {
  // 쓰러져 있는 동안에는 아이템·업적 소식을 띄우지 않는다: 그 자리는 관전 안내와 동료 소식의 것이다 (새 업적은 결과 화면에 나온다)
  if (kind === 'item' && !myAlive) return;
  if (opts.minor && causeOut) return;
  toasts.push(text, kind, opts, performance.now());
  drawToast();
}
/** 이미 지난 말이 된 알림을 치운다 */
function dropToast(key: string): void {
  toasts.drop(key, performance.now());
  drawToast();
}
/** 지금 차례인 알림을 그리고, 바뀔 때 다시 그린다 */
function drawToast(): void {
  window.clearTimeout(toastTimer);
  // 창에 가려진 동안에는 치워 두고 시계도 세운다 (holdToasts)
  const cur = toastsHeld ? null : toasts.at(performance.now());
  el.toast.classList.toggle('hidden', cur === null);
  if (!cur) return;
  if (el.toast.textContent !== cur.text) el.toast.textContent = cur.text;
  toastTimer = window.setTimeout(drawToast, Math.ceil(cur.left) + 1);
}

/**
 * 혼자 하는 판에서 창(상자, 레벨업, 결정, 메뉴)이 떠 있으면 알림은 어두운 배경 뒤에서 읽히지 않고 지나간다: 창이 닫힌 뒤에 보여 준다 (첫 진화로 열린 캐릭터의 소식이
 * 그렇게 사라졌다). 월드도 멈춰 있어서 늦은 말이 되지 않는다. 함께 하는 판은 창이 떠 있어도 판이 가므로 그대로 흐른다
 */
let toastsHeld = false;
/** 창이 닫히고 이만큼 지나야 알림을 다시 보여 준다(ms): 다음 창은 서버를 다녀와야 떠서, 이어지는 창과 창 사이의 틈마다 알림이 깜빡였다 */
const TOAST_BACK_MS = 300;
let toastsHeldUntil = 0;
function holdToasts(on: boolean): void {
  if (on === toastsHeld) return;
  toastsHeld = on;
  toasts.hold(on, performance.now());
  drawToast();
}

/** 이번 판에서 이미 알린 필드 아이템들, 그리고 직전의 내 백업 수 (새 판이 시작되면 비운다) */
const knownItems = new Set<number>();
let lastRevives = 0;
/** 직전의 스냅샷(패시브) 단계: 스냅샷을 골라서 부활이 늘어난 것은 백업을 주운 것으로 알리지 않는다 */
let lastSnapshotLv = 0;
/** 이번 판에서 30분(월요일 아침)을 이미 알렸는지 */
let overtimeNoticed = false;
function resetItemNotices(): void {
  knownItems.clear();
  lastRevives = 0;
  lastSnapshotLv = 0;
  overtimeNoticed = false;
  toasts.clear();
  drawToast();
}

/** 새로 놓인 필드 아이템, 백업을 주웠을 때와 썼을 때를 짧게 알려준다 (어디 있는지는 미니맵이 보여준다) */
function noticeItems(s: Snapshot): void {
  const me = s.me;
  causeOut = s.i.some((it) => FIELD_ITEM_KINDS[it[1]] === 'cause');
  // 부활 수는 주운 백업과 스냅샷(패시브)으로 받은 것을 합한 값이다. 어느 쪽을 썼는지는 오지 않으므로 쓸 때는 그냥 되살아났다고만 한다
  const snapshotLv = me.up.snapshot ?? 0;
  if (me.revives > lastRevives && snapshotLv === lastSnapshotLv) toast(`${FIELD_ITEMS.revive.icon} 백업 확보! 쓰러져도 한 번 되살아나요`);
  else if (me.revives < lastRevives && me.alive) toast('✨ 되살아났어요!');
  lastRevives = me.revives;
  lastSnapshotLv = snapshotLv;

  let fresh: FieldItemKind | null = null;
  let freshAt: readonly number[] = s.view;
  for (const it of s.i) {
    if (knownItems.has(it[0])) continue;
    knownItems.add(it[0]);
    const kind = FIELD_ITEM_KINDS[it[1]];
    // 한꺼번에 여럿이면 먼저 알릴 것(보물상자 > 백업 > 자석 > LGTM > 피자)을 알린다
    if (kind && (fresh === null || noticeRank(kind) < noticeRank(fresh))) {
      fresh = kind;
      freshAt = [it[2], it[3]];
    }
  }
  if (knownItems.size > 64) for (const id of knownItems) if (!s.i.some((it) => it[0] === id)) knownItems.delete(id);
  if (fresh && me.alive && phase === 'playing' && (fresh === 'cause' || !causeOut)) {
    // 화면 밖에 놓였으면 화면 가장자리에 표시가 뜬다 (미니맵을 꺼 둬도). 화면 안이면 그대로 보인다
    const { w, h } = renderer.viewSize;
    const away = Math.abs(freshAt[0]! - s.view[0]) > w / 2 || Math.abs(freshAt[1]! - s.view[1]) > h / 2;
    if (fresh === 'heal') pizzaTold = true;
    toast(`${FIELD_ITEMS[fresh].icon} ${ITEM_DROPPED[fresh]}${away ? ' · 화면 끝 화살표를 따라가요' : ''}`, 'item', fresh === 'cause' ? { pinned: true, key: 'cause' } : fresh === 'chest' ? { key: 'chest' } : {});
  }
  // 30분: 화면의 버그가 모두 사라지고 1분마다 월요일 아침(닿으면 바로 쓰러진다)이 온다. 그 순간 한 번 알린다
  // (다른 알림보다 먼저: 같은 순간에 이룬 30분 업적은 그 뒤에 이어서 뜬다)
  if (s.time >= STAGE_TIME && !overtimeNoticed && phase === 'playing') {
    overtimeNoticed = true;
    // 이 알림이 뜨고 MONDAY_GRACE 초 뒤에 온다 (전면 장애를 이긴 판은 이 장면이 오기 전에 끝난다)
    if (me.alive) toast(`⏰ ${MONDAY_GRACE}초 뒤에 월요일 아침이 와요! 닿으면 끝이니 도망쳐요`, 'item', { urgent: true });
  }
}

/** 첫 판에서 버그가 떨어뜨린 피자를 이미 알렸는지 (판을 시작할 때 startGuide 가 되돌린다) */
let pizzaTold = false;
/** 첫 판에서 체력이 깎여 있을 때 피자가 처음 화면에 들어오면 한 번: 그림만으로는 무엇에 좋은지 모른다 (가득 차 있으면 주워지지도 않는다) */
function tellPizza(s: Snapshot): void {
  if (!firstRun || pizzaTold || phase !== 'playing' || !s.me.alive || s.me.hp >= s.me.maxHp) return;
  const { w, h } = renderer.viewSize;
  if (!s.h.some((p) => Math.abs(p[1] - s.view[0]) < w / 2 && Math.abs(p[2] - s.view[1]) < h / 2)) return;
  pizzaTold = true;
  toast('🍕 피자를 주우면 체력이 차요');
}

/** 아이템이 놓였을 때의 문구 (이름마다 조사가 달라서 통째로 적는다) */
const ITEM_DROPPED: Record<FieldItemKind, string> = {
  heal: '야근 피자가 떨어졌어요! 주우면 체력이 차요',
  levelup: 'LGTM 이 떨어졌어요! 주우면 레벨 업',
  revive: '백업이 떨어졌어요!',
  chest: '보물상자가 떨어졌어요! 닿으면 열려요',
  magnet: '자석이 떨어졌어요! 주우면 경험치가 모두 끌려와요',
  cause: '장애의 원인이 보여요! 주우면 보스가 크게 다쳐요',
};

let minimapOn = store.get('minimap') !== '0';
function applyMinimap(): void {
  el.minimap.classList.toggle('hidden', !minimapOn);
  el.minimapBtn.textContent = minimapOn ? '🗺 미니맵 끄기' : '🗺 미니맵 켜기';
}
function toggleMinimap(): void {
  minimapOn = !minimapOn;
  store.set('minimap', minimapOn ? '1' : '0');
  applyMinimap();
}
applyMinimap();

/* ───────────── 설정 ─────────────
 * 소리 크기, 흔들림, 번쩍임, 피해 숫자, 진동 (settings.ts). 메뉴와 첫 화면의 ⚙️ 에서 연다. 첫 화면 구석의 🔊 는 소리를 한꺼번에 켜고 끈다.
 * 브라우저에 기억한다. 저장할 수 없는 브라우저에서는 이 탭에서만 */

// function 으로 적은 것은 위(settingsScreen 을 만들 때)에서 먼저 쓰인다. 값은 여기까지 온 뒤에만 바뀐다
const settingsBase = defaultsFor(calmNow(), { sfx: store.get('sfx'), music: store.get('music') });
let settings = readSettings(store.get(SETTINGS_KEY), settingsBase);
function applySettings(): void {
  sound.setVolume(volumeOf(settings, 'sfx') / 10, volumeOf(settings, 'music') / 10);
  // 크기가 0 이면 음을 만들지도 않는다 (소리만 줄이는 것이 아니라. audio.ts)
  sound.setSfx(volumeOf(settings, 'sfx') > 0);
  sound.setMusicOn(volumeOf(settings, 'music') > 0);
  renderer.setLook(settings);
  haptics.on = settings.vibrate;
  document.documentElement.classList.toggle('no-flash', !settings.flash); // 진화 장면의 흰 번쩍 (windows.css)
  const any = audible(settings);
  el.soundBtn.textContent = any ? '🔊' : '🔇';
  el.soundBtn.setAttribute('aria-label', any ? '소리 끄기' : '소리 켜기');
  el.soundBtn.setAttribute('aria-pressed', String(!any));
}
function changeSettings(next: Settings, which: keyof Settings): void {
  settings = next;
  store.set(SETTINGS_KEY, writeSettings(next, settingsBase));
  applySettings();
  // 바꾼 것을 바로 느끼게: 효과음은 한 번 내 보고, 진동은 한 번 울려 본다 (음악은 이미 들리고 있다)
  if (which === 'sfx') sound.play('pick');
  if (which === 'vibrate') haptics.tick(60);
}
applySettings();
el.soundBtn.addEventListener('click', () => changeSettings(toggleMute(settings), 'mute'));
for (const btn of [el.settingsBtn, el.titleSettings]) btn.addEventListener('click', () => settingsScreen.open(settings));
// 브라우저는 화면을 한 번 누르기 전에는 소리를 내지 못하게 한다: 누를 때마다 깨운다 (휴대폰에서 전화 등으로 멈춘 뒤에도)
for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, () => sound.unlock(), { capture: true, passive: true });
// 버튼 누르는 소리 (강화 선택지는 따로 낸다. 카드가 막 떠서 새로고침을 받지 않는 동안에는 새로고침 버튼도 소리를 내지 않는다)
document.addEventListener('click', (e) => {
  const btn = e.target instanceof Element ? e.target.closest('button') : null;
  if (!btn || btn.classList.contains('offer') || (btn === el.reroll && performance.now() < offersReadyAt)) return;
  sound.play('click');
});

/* ───────────── 레벨업 ───────────── */

/** 레벨업 창의 칸 안내: 무기와 패시브를 몇 개까지 가질 수 있는지 (가득 찬 쪽은 새 것이 나오지 않는다) */
function showSlots(weapons: number, passives: number): void {
  const part = (label: string, n: number, max: number): HTMLElement => {
    const span = node('span', n >= max ? 'slots__full' : '', `${label} ${n}/${max}`);
    span.title = n >= max ? `${label} 칸이 가득 찼어요. 가진 것만 강화할 수 있어요` : '';
    return span;
  };
  // 모노레포를 고르면 무기 칸이 줄어든다 (더 가지고 있었으면 그대로 두므로 4/3 이 될 수 있다)
  el.offerSlots.replaceChildren(part('무기', weapons, weaponSlotsOf({ adr: myAdr })), ' · ', part('패시브', passives, PASSIVE_SLOTS));
}

/** 카드 하나를 고른다 (눌렀거나, 숫자 키) */
function pickCard(i: number, adr: boolean): void {
  const btn = offerBtns[i];
  if (!btn || rerollWait || stampTimer || performance.now() < offersReadyAt) return;
  ring(adr ? 'adrStamp' : 'pick');
  net.sendPick(i);
  const done = (): void => {
    hideLevelup();
    if (mode === 'solo') resumeUntil = performance.now() + RESUME_GRACE_MS;
  };
  if (!adr) return done();
  // 결정은 '승인됨' 도장을 잠깐 보여 주고 닫는다. 고른 것은 이미 보냈다: 그사이 연결이 끊겨도 잃지 않는다
  stampCard(btn);
  stampTimer = window.setTimeout(done, STAMP_MS);
}

function showOffers(o: OfferWindow): void {
  input.release();
  offerKey = Number.isInteger(o.key) ? o.key : 0;
  const refocus = rerollWait === 'key';
  const opening = el.levelup.classList.contains('hidden');
  clearStamp();
  rerollWait = false;
  guardOffers();
  // 멈춰 있는 동안 온 선택지는 멈춘 때부터 센다 (다시 움직일 때 멈춘 시간만큼 미루므로, 서버처럼 다시 움직인 때부터 timeout 이 된다)
  offerDeadline = (pausedSince > 0 ? pausedSince : performance.now()) + o.timeout * 1000;
  el.levelup.classList.toggle('levelup--adr', o.adr);
  if (el.levelupTitle.textContent !== o.title) el.levelupTitle.textContent = o.title;
  el.levelupBadge.textContent = o.badge;
  el.levelupBadge.classList.toggle('hidden', !o.badge);
  if (el.levelupSub.textContent !== o.sub) el.levelupSub.textContent = o.sub;
  // 선택지는 보통 3개, 배포 기도로 4개가 되기도 하고, 거의 다 최대 단계면 그보다 적다. 개수에 맞춰 배치한다
  el.offers.dataset.n = String(o.cards.length);
  offerBtns = o.cards;
  o.cards.forEach((btn, i) => {
    btn.setAttribute('aria-keyshortcuts', String(i + 1));
    btn.addEventListener('click', () => pickCard(i, o.adr));
  });
  el.offers.replaceChildren(...o.cards);
  offerCards = o.offers.map((offer, i) => ({ offer, btn: o.cards[i]! }));
  refreshOfferHints();
  showReroll(o.rerolls, o.rerollable);
  el.levelup.classList.remove('hidden');
  if (menuOpen || phase !== 'playing' || settingsScreen.isOpen) return; // 메뉴를 열어 두었으면 메뉴의 초점을 뺏지 않는다
  // 버튼으로 새로고침했으면 그 버튼으로 초점을 되돌린다 (누르는 동안 버튼이 꺼져서 초점을 잃었다). 그 밖에는 카드가 아니라 창에:
  // 누르고 있던 Enter 가 첫 카드를 고르지 않게
  if (refocus && !el.reroll.disabled) el.reroll.focus();
  else if (opening || !el.levelupPanel.contains(document.activeElement)) el.levelupPanel.focus({ preventScroll: true });
}

function clearStamp(): void {
  window.clearTimeout(stampTimer);
  stampTimer = 0;
}

/** 고르는 창에서 누른 키 (focus-nav.ts). 쓰는 키면 true */
function offerKeydown(e: KeyboardEvent): boolean {
  const act = offerKeyOf(e.code, offerBtns.length, offerBtns.indexOf(document.activeElement as HTMLButtonElement), columnsOf(offerBtns));
  // Ctrl+R, Cmd+1 같은 브라우저의 단축키는 막지 않고 넘긴다
  if (!act || e.ctrlKey || e.metaKey || e.altKey) return false;
  // 방향키가 카드 목록을 스크롤하지 않게. 막 떠서 아직 누름을 받지 않는 동안의 키도 여기서 버린다
  e.preventDefault();
  if (!freshKey(e) || rerollWait || stampTimer || performance.now() < offersReadyAt) return true;
  if (act.do === 'pick') pickCard(act.at, el.levelup.classList.contains('levelup--adr'));
  else if (act.do === 'focus') offerBtns[act.at]?.focus();
  else reroll('hot');
  return true;
}

/** 선택창을 닫는다. 새로고침의 답을 기다리던 중이었으면 그것도 잊는다 (답 없이 닫혔다: 시간이 끝났거나, 판이 끝났거나, 다시 연결했다) */
function hideLevelup(): void {
  if (!el.levelup.classList.contains('hidden')) windowShutAt = performance.now();
  el.levelup.classList.add('hidden');
  clearStamp();
  rerollWait = false;
  el.offers.classList.remove('offers--wait');
}

/** 새로고침 버튼: 남은 횟수 (서버가 보낸 값. 모양을 확인하고 쓴다) */
function showReroll(rerolls: number, rerollable: boolean): void {
  // 서버가 줄 수 있는 최대(시작 + 배포 기도 최대 단계)까지만 믿는다
  const left = Number.isInteger(rerolls) ? Math.max(0, Math.min(MAX_REROLLS, rerolls)) : 0;
  el.reroll.disabled = left === 0 || rerollable !== true;
  el.rerollLeft.textContent = left === 0 ? '새로고침을 다 썼어요' : rerollable !== true ? '새 카드가 없어요' : `새로고침 · ${left}번 남음`;
  el.offers.classList.remove('offers--wait');
}

el.reroll.addEventListener('click', (e) => {
  // e.detail > 1: 두 번 누르기의 두 번째 클릭
  if (e.detail > 1 || performance.now() < offersReadyAt) return;
  // 키보드(Enter·Space)로 누른 클릭은 detail 이 0 이다
  reroll(e.detail === 0 ? 'key' : 'pointer');
});
function reroll(by: 'key' | 'pointer' | 'hot'): void {
  if (rerollWait || stampTimer || el.reroll.disabled || el.levelup.classList.contains('hidden')) return;
  rerollWait = by;
  // 초점을 창으로 옮겨 둔다: 초점이 있던 버튼이 꺼지고 카드가 바뀌면 초점이 창 밖으로 나간다
  if (by !== 'pointer') el.levelupPanel.focus({ preventScroll: true });
  el.reroll.disabled = true;
  el.offers.classList.add('offers--wait');
  net.sendReroll(offerKey);
}

// Enter·Space 를 누르고 있으면 브라우저가 누르기를 되풀이한다: 새로고침 버튼에서 누른 채로 있으면 새로 온 카드까지 새로고침하거나
// 첫 카드를 골라 버린다. 되풀이된 것은 받지 않는다 (떼었다 다시 누르면 된다)
el.levelup.addEventListener('keydown', (e) => {
  if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
});

/** 선택지 카드의 진화 안내와 금빛 테두리를 지금 내 강화 단계로 (offer-card.ts) */
function refreshOfferHints(): void {
  // 첫 판의 처음 두 번(2, 3 레벨)은 이름과 효과만: 진화는 가진 것이 셋쯤 된 뒤에 말한다
  for (const { offer, btn } of offerCards) paintOffer(btn, offer, myUp, !firstRun || offerKey > 3);
}

/* ───────────── 일시정지 / 메뉴 ─────────────
 * 솔로: 서버에 일시정지를 요청해 월드가 실제로 멈춘다.
 * 페어: 메뉴만 열리고 게임은 계속된다 (한 사람이 다른 사람의 게임을 멈출 수 없다). */

function hideMenu(): void {
  // 메뉴에 가려져 있던 선택창이 다시 드러난다: '계속하기'를 두 번 누른 두 번째가 그 아래 카드에 쓰이지 않게
  if (menuOpen) {
    windowShutAt = performance.now();
    guardOffers();
  }
  menuOpen = false;
  el.pause.classList.add('hidden');
  settingsScreen.close(); // 메뉴 위에 떠 있던 것 (서버가 스스로 재개했을 때 움직이는 판을 가리지 않게)
  el.levelup.inert = el.chestScreen.inert = false;
  // 메뉴 뒤에 있던 창으로 초점을 돌려준다 (숨은 버튼에 남아 있으면 키보드와 화면 낭독기가 갈 곳을 잃는다)
  const back = chest.isOpen ? el.chestScreen.querySelector<HTMLElement>('.panel') : el.levelup.classList.contains('hidden') ? null : el.levelupPanel;
  back?.focus({ preventScroll: true });
}

/**
 * 메뉴의 가진 아이템 목록 (무기 묶음, 패시브 묶음, 백업). 수치와 문구는 loadout.ts 가 서버 시뮬레이션의 공용 함수로 만든다.
 * 서버가 보낸 내 강화 단계를 보여 주기만 한다. 모든 문자열은 textContent 로 넣는다
 */
function renderPauseItems(): void {
  const lo = loadoutOf(myUp, myRevives, myOvertimePay, runCharacter(), myAdr);
  const parts: HTMLElement[] = [];
  // 고른 결정은 맨 위에 (판의 규칙이 바뀐 것이라 가장 먼저 찾는다)
  if (lo.adr.length > 0) {
    const group = node('section', 'items__group items__group--adr');
    group.append(node('h4', 'items__title', `결정 ${lo.adr.length}/${ADR_TIMES.length}`));
    const list = node('ul', 'items__list');
    for (const a of lo.adr) {
      const li = node('li', 'item item--adr');
      const head = node('p', 'item__head');
      head.append(node('span', 'item__name', a.name));
      li.append(node('span', 'item__icon', a.icon), head, node('p', 'item__desc', `👍 ${a.good}`), node('p', 'item__desc', `${a.downside ? '👎' : '📝'} ${a.cost}`));
      list.append(li);
    }
    group.append(list);
    parts.push(group);
  }
  parts.push(...lo.groups.map((g) => {
    const group = node('section', `items__group items__group--${g.kind}`);
    group.append(node('h4', 'items__title', g.title));
    if (g.items.length === 0) {
      group.append(node('p', 'items__empty', g.empty));
    } else {
      const list = node('ul', 'items__list');
      list.append(...g.items.map(itemRow));
      group.append(list);
    }
    return group;
  }));
  if (lo.revives) parts.push(node('p', 'items__revive', lo.revives));
  if (lo.overtimePay) parts.push(node('p', 'items__revive', lo.overtimePay));
  el.pauseItems.replaceChildren(...parts);
}

/** 가진 아이템 한 줄: 아이콘 · 이름과 단계 · 설명 · 지금 효과 · 다음 단계 · 진화 안내 */
function itemRow(it: LoadoutItem): HTMLElement {
  const li = node('li', `item item--${it.kind}${it.evolved ? ' item--evolved' : ''}${it.ready ? ' item--ready' : ''}`);
  const head = node('p', 'item__head');
  head.append(node('span', 'item__name', it.name), node('em', 'item__lv', it.tag));
  if (it.badge) head.append(node('em', 'item__badge', it.badge));
  li.append(node('span', 'item__icon', it.icon), head, node('p', 'item__desc', it.desc));
  if (it.now.length > 0) {
    const now = node('p', 'item__now');
    now.append(node('em', 'item__tag', '지금'));
    for (const e of it.now) {
      const stat = node('span', 'item__stat', `${e.label} `);
      stat.append(node('b', '', e.value));
      now.append(stat);
    }
    li.append(now);
  }
  if (it.next) {
    const next = node('p', 'item__next');
    next.append(node('em', 'item__tag', it.next.tag), node('span', '', it.next.text));
    li.append(next);
  }
  for (const line of it.evo) li.append(node('p', `item__evo item__evo--${line.tone}`, line.text));
  return li;
}

/** 메뉴 화면만 연다 (서버에 일시정지를 요청하지 않는다) */
function showMenu(): void {
  if (phase !== 'playing' || menuOpen || ending) return;
  menuOpen = true;
  input.release();
  const solo = mode === 'solo';
  el.pauseTitle.textContent = solo ? '⏸ git stash' : '☰ 메뉴';
  el.pauseSub.textContent = solo
    ? `게임을 멈췄어요. 최대 ${Math.round(MAX_PAUSE_SECONDS / 60)}분까지 멈춰 둘 수 있어요.`
    : '페어 모드에서는 게임이 멈추지 않아요. 버그들은 기다려주지 않습니다.';
  el.pause.classList.toggle('screen--live', !solo);
  el.pauseCode.classList.toggle('hidden', solo);
  el.pauseCode.textContent = solo ? '' : `방 코드 ${roomCode}`;
  renderPauseItems();
  el.pause.classList.remove('hidden');
  // 메뉴 뒤에 가려진 선택창(카드, 새로고침)과 상자 창에는 Tab·Enter 가 닿지 않게 한다 (멈춘 채로 고르거나 새로고침하지 않게)
  el.levelup.inert = el.chestScreen.inert = true;
  el.pauseItems.scrollTop = 0;
  el.resume.focus({ preventScroll: true });
}

function openMenu(): void {
  if (phase !== 'playing' || menuOpen || ending) return;
  showMenu();
  if (mode === 'solo') net.sendPause(true);
}

function closeMenu(): void {
  if (!menuOpen) return;
  hideMenu();
  if (mode === 'solo') {
    net.sendPause(false);
    resumeUntil = performance.now() + RESUME_GRACE_MS;
  }
}

/** 스스로 나간다: 서버가 자리를 바로 비우고, 이어받기 열쇠도 버린다 */
function quitToTitle(): void {
  stopReconnect();
  dropSeat();
  renderer.reset();
  setPhase('title');
}

/**
 * 하던 자리를 스스로 비우고 열쇠를 버린다. 연결이 살아 있으면 그 연결로 알리고,
 * 끊겨 있으면(다시 연결하는 중에 그만두기 등) 따로 연결해서 알린다. 알리지 못하면 서버가 시간이 되어 비운다.
 */
function dropSeat(): void {
  if (seat && !net.connected) {
    net.close();
    net.abandon(seat.key);
  } else {
    net.leave();
  }
  forgetSeat();
}

/* ───────────── 시작 무기 ─────────────
 * 타이틀(닉네임 아래)과 대기실에서 고른다. 타일은 네이티브 radio 라 방향키로 옮기고 화면 낭독기가 읽는다.
 * 서버에는 번호만 보낸다 (hello, 대기실의 starter). 실제로 무엇으로 시작하는지는 서버가 정한다. 문자열은 textContent 로만 넣는다 */

/** 내가 고른 시작 무기 (브라우저가 기억한다. 모르는 값이면 기본 무기) */
let myStarter: StarterId = readStarter(store.get(STARTER_STORE));

interface StarterPicker {
  radios: Map<StarterId, HTMLInputElement>;
  /** 고른 무기의 이름과 짧은 설명 한 줄 (대기실은 자리를 아끼려고 두지 않는다: 타일의 title 과 화면 낭독기의 이름으로) */
  desc: HTMLElement | null;
}

/** 무기 타일을 만든다. 타이틀과 대기실의 타일은 서로 다른 radio 묶음이다 (name 이 다르다) */
function buildPicker(rootId: string, onPick: (id: StarterId) => void): StarterPicker {
  const root = $(rootId);
  const tiles = root.querySelector<HTMLElement>('.starter__tiles')!;
  const desc = root.querySelector<HTMLElement>('.starter__desc');
  const radios = new Map<StarterId, HTMLInputElement>();
  for (const o of starterOptions()) {
    const tile = node('label', 'starter__tile');
    // 마우스를 올리면 자세한 설명과 진화 안내도 (화면에는 고른 무기의 짧은 설명 한 줄만)
    tile.title = starterTip(o);
    const radio = node('input', 'starter__radio');
    radio.type = 'radio';
    radio.name = rootId;
    radio.value = o.id;
    radio.addEventListener('change', () => {
      if (radio.checked) onPick(o.id);
    });
    const icon = node('span', 'starter__icon chip__icon', o.icon);
    icon.setAttribute('aria-hidden', 'true');
    tile.append(radio, icon, node('span', 'starter__name', o.name));
    tiles.append(tile);
    radios.set(o.id, radio);
  }
  return { radios, desc };
}

/** 타일에 고른 무기를 표시하고, 그 무기의 이름과 설명을 아래 한 줄에 쓴다 */
function showPicker(p: StarterPicker, id: StarterId): void {
  for (const [rid, radio] of p.radios) {
    const on = rid === id;
    if (on && !radio.checked) radio.checked = true;
    radio.parentElement?.classList.toggle('starter__tile--on', on);
  }
  if (p.desc) p.desc.textContent = starterLine(id);
}

/** 고른 무기를 기억한다 (다음에 와도 같은 무기). 저장할 수 없는 브라우저에서는 이 탭에서만 */
function chooseStarter(id: StarterId): void {
  myStarter = id;
  store.set(STARTER_STORE, id);
  showPicker(titlePicker, id);
  el.pickDesc.textContent = starterLine(id);
}

const titlePicker = buildPicker('starter-title', chooseStarter);
// 대기실: 바꾸면 서버에 알린다. 사람 목록이 돌아오면 서버가 정한 값으로 다시 그린다 (renderLobby)
const lobbyPicker = buildPicker('starter-lobby', (id) => {
  chooseStarter(id);
  showPicker(lobbyPicker, id);
  net.sendStarter(starterIndex(id));
});
showPicker(titlePicker, myStarter);
el.pickDesc.textContent = starterLine(myStarter);

/* ───────────── 고를 수 없는 타일 ─────────────
 * 잠긴 캐릭터·스테이지, 그리고 대기실에서 방장이 아닌 사람의 스테이지. 누르면 고르는 대신 까닭(여는 방법 등)을 보여 준다.
 * radio 를 disabled 로 두면 손가락·마우스·키보드 어느 것으로 눌러도 아무 일이 없으므로, 누를 수는 있게 두고 고르기만 막는다 */

/** 고를 수 없는 radio 와 그 까닭 (화면에 그대로 보여 주는 한 줄) */
const blocked = new Map<HTMLInputElement, string>();

/** why 가 있으면 고를 수 없게, 빈 문자열이면 고를 수 있게 */
function setBlocked(radio: HTMLInputElement, why: string): void {
  if (why) {
    blocked.set(radio, why);
    radio.setAttribute('aria-disabled', 'true');
  } else {
    blocked.delete(radio);
    radio.removeAttribute('aria-disabled');
  }
}

/** 고를 수 있는 것일 때만 pick 을 부르고, 아니면 까닭을 tell 로 알린다 */
function onPickTile(radio: HTMLInputElement, pick: () => void, tell: (why: string) => void): void {
  // 방향키로 옮겨 갈 때도 브라우저가 click 을 보낸다. 취소하면 브라우저가 전에 고른 것으로 되돌리고 change 는 오지 않는다
  radio.addEventListener('click', (e) => {
    const why = blocked.get(radio);
    if (why) {
      e.preventDefault();
      return tell(why);
    }
    // 이미 고른 것을 다시 누르면 change 가 오지 않는다: 설명 줄에 남은 '여는 방법'을 지금 고른 것의 설명으로 되돌린다
    if (!radio.parentElement?.classList.contains('starter__tile--on')) return;
    if (phase === 'lobby') renderLobby();
    else pick();
  });
  radio.addEventListener('change', () => {
    if (radio.checked && !blocked.has(radio)) pick();
  });
}

/** 타이틀에서 고를 수 없는 까닭: 그 고르기의 설명 줄과, 세로가 모자란 화면의 한 줄 (보이는 쪽만 화면 낭독기가 읽는다) */
function tellTitle(desc: HTMLElement | null, why: string): void {
  if (desc) desc.textContent = why;
  el.pickDesc.textContent = why;
}

/** 대기실의 안내 줄. 같은 문구를 다시 쓰지 않는다 (사람 목록이 올 때마다 화면 낭독기가 되풀이해 읽지 않게) */
function lobbySay(text: string): void {
  if (el.lobbyStatus.textContent !== text) el.lobbyStatus.textContent = text;
}

/* ───────────── 스테이지 ─────────────
 * 타이틀(시작 무기 아래)에서 고르고, 함께 하기는 대기실에서 방장이 바꿀 수 있다. 서버에는 번호만 보낸다 (hello, 대기실의 stage).
 * 판의 스테이지는 서버가 사람 목록(roster)에 실어 준다: 바닥은 그것으로 그린다. 문자열은 textContent 로만 넣는다 */

/** 내가 고른 스테이지 (브라우저가 기억한다. 모르는 값이거나 잠긴 스테이지면 첫 스테이지) */
let myStage: StageId = readStage(store.get(STAGE_STORE), progress);
/** 지금 방의 스테이지 (서버가 알려 준 것) */
let roomStage: StageId = myStage;

interface StagePicker {
  radios: Map<StageId, HTMLInputElement>;
  desc: HTMLElement | null;
}

/** 스테이지 타일을 만든다 (아이콘과 이름). 잠긴 스테이지는 고를 수 없다 (업적으로 열린다). tell: 고를 수 없는 것을 눌렀을 때 까닭을 알리는 곳 */
function buildStagePicker(rootId: string, onPick: (id: StageId) => void, tell?: (why: string) => void): StagePicker {
  const root = $(rootId);
  const tiles = root.querySelector<HTMLElement>('.starter__tiles')!;
  const desc = root.querySelector<HTMLElement>('.starter__desc');
  const radios = new Map<StageId, HTMLInputElement>();
  tiles.replaceChildren();
  for (const o of stageOptions(progress)) {
    const tile = node('label', 'starter__tile');
    const radio = node('input', 'starter__radio');
    radio.type = 'radio';
    radio.name = rootId;
    radio.value = o.id;
    onPickTile(radio, () => onPick(o.id), tell ?? ((why) => tellTitle(desc, why)));
    const icon = node('span', 'starter__icon chip__icon');
    icon.setAttribute('aria-hidden', 'true');
    tile.append(radio, icon, node('span', 'starter__name', o.name));
    tiles.append(tile);
    radios.set(o.id, radio);
  }
  const p: StagePicker = { radios, desc };
  paintStageLocks(p);
  return p;
}

/**
 * 스테이지 타일의 잠금 표시. canPick 이 false 면(대기실에서 방장이 아닌 사람) 모두 고를 수 없지만 잠긴 모양은 아니다:
 * 방의 스테이지는 방장이 고르는 것이라, 내가 아직 열지 못한 곳이라도 자물쇠가 아니라 그 스테이지를 보여 준다
 */
function paintStageLocks(p: StagePicker, canPick = true): void {
  for (const o of stageOptions(progress)) {
    const radio = p.radios.get(o.id)!;
    const tile = radio.parentElement!;
    const locked = canPick && o.locked;
    setBlocked(radio, locked ? o.lock : canPick ? '' : '스테이지는 방장이 골라요');
    tile.classList.toggle('starter__tile--locked', locked);
    tile.classList.toggle('starter__tile--view', !canPick);
    tile.title = stageTip(o, locked);
    tile.querySelector('.starter__icon')!.textContent = locked ? '🔒' : o.icon;
    if (locked) radio.setAttribute('aria-label', `${o.name} (잠김: ${o.how})`);
    else radio.removeAttribute('aria-label');
  }
}

function showStagePicker(p: StagePicker, id: StageId): void {
  for (const [rid, radio] of p.radios) {
    const on = rid === id;
    if (on && !radio.checked) radio.checked = true;
    radio.parentElement?.classList.toggle('starter__tile--on', on);
  }
  if (p.desc) p.desc.textContent = stageLine(id, bestLine(store.get(BEST_KEY), id));
}

/** 첫 화면에 왔다: 고른 스테이지의 최고 기록이 있으면 설명 줄에. 세로가 모자란 화면은 한 줄뿐인 자리에 (무엇이든 고르면 그 설명으로 바뀐다) */
function showTitleBest(): void {
  showStagePicker(titleStage, myStage);
  const best = bestLine(store.get(BEST_KEY), myStage);
  if (best) el.pickDesc.textContent = stageBrief(myStage, best);
}

function chooseStage(id: StageId): void {
  myStage = id;
  store.set(STAGE_STORE, id);
  showStagePicker(titleStage, id);
  el.pickDesc.textContent = stageBrief(id, bestLine(store.get(BEST_KEY), id));
}

let titleStage = buildStagePicker('stage-title', chooseStage);
// 대기실: 방장만 바꿀 수 있다. 바꾸면 서버에 알리고, 사람 목록이 돌아오면 서버가 정한 값으로 다시 그린다 (renderLobby)
function pickLobbyStage(id: StageId): void {
  if (myId !== hostId) return showStagePicker(lobbyStage, roomStage);
  chooseStage(id);
  showStagePicker(lobbyStage, id);
  net.sendStage(stageIndex(id));
}
let lobbyStage = buildStagePicker('stage-lobby', pickLobbyStage, lobbySay);
showTitleBest();

/* ───────────── 캐릭터 (0.9.0) ─────────────
 * 타이틀(시작 무기 아래)과 대기실에서 고른다. 서버에는 번호만 보낸다 (hello.char, 대기실의 char).
 * 능력치는 서버가 정한다. 잠긴 캐릭터(업적으로 열린다)는 고를 수 없다. 문자열은 textContent 로만 넣는다 */

/** 내가 고른 캐릭터 (브라우저가 기억한다. 모르는 값이거나 잠긴 캐릭터면 신입 개발자) */
let myCharacter: CharacterId = readCharacter(store.get(CHARACTER_STORE), progress);

interface CharPicker {
  radios: Map<CharacterId, HTMLInputElement>;
  desc: HTMLElement | null;
}

/** 캐릭터 타일을 만든다 (다시 부르면 타일을 새로 만든다: 업적으로 잠금이 풀렸을 때) */
function buildCharPicker(rootId: string, onPick: (id: CharacterId) => void, tell?: (why: string) => void): CharPicker {
  const root = $(rootId);
  const tiles = root.querySelector<HTMLElement>('.starter__tiles')!;
  const desc = root.querySelector<HTMLElement>('.starter__desc');
  const radios = new Map<CharacterId, HTMLInputElement>();
  tiles.replaceChildren();
  for (const o of characterOptions(progress)) {
    const tile = node('label', o.locked ? 'starter__tile starter__tile--locked' : 'starter__tile');
    tile.title = characterTip(o);
    const radio = node('input', 'starter__radio');
    radio.type = 'radio';
    radio.name = rootId;
    radio.value = o.id;
    radio.setAttribute('aria-label', o.locked ? `${o.name} (잠김: ${o.how})` : `${o.name}: ${o.blurb}`);
    setBlocked(radio, o.lock);
    onPickTile(radio, () => onPick(o.id), tell ?? ((why) => tellTitle(desc, why)));
    const icon = node('span', 'starter__icon chip__icon', o.locked ? '🔒' : o.icon);
    icon.setAttribute('aria-hidden', 'true');
    tile.append(radio, icon, node('span', 'starter__name', o.short));
    tiles.append(tile);
    radios.set(o.id, radio);
  }
  return { radios, desc };
}

function showCharPicker(p: CharPicker, id: CharacterId): void {
  for (const [rid, radio] of p.radios) {
    const on = rid === id;
    if (on && !radio.checked) radio.checked = true;
    radio.parentElement?.classList.toggle('starter__tile--on', on);
  }
  if (p.desc) p.desc.textContent = characterLine(id);
}

function chooseCharacter(id: CharacterId): void {
  myCharacter = id;
  store.set(CHARACTER_STORE, id);
  showCharPicker(titleChar, id);
  el.pickDesc.textContent = characterBrief(id);
}

function pickLobbyChar(id: CharacterId): void {
  chooseCharacter(id);
  showCharPicker(lobbyChar, id);
  net.sendChar(characterIndex(id));
}

let titleChar = buildCharPicker('char-title', chooseCharacter);
// 대기실: 바꾸면 서버에 알린다. 사람 목록이 돌아오면 서버가 정한 값으로 다시 그린다 (renderLobby)
let lobbyChar = buildCharPicker('char-lobby', pickLobbyChar, lobbySay);
showCharPicker(titleChar, myCharacter);

/** 업적으로 잠금이 풀리면 타일을 새로 그린다 (잠금은 풀리기만 하므로 고른 것이 잠기는 일은 없다) */
function refreshLocks(): void {
  const focused = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'radio' ? document.activeElement : null;
  blocked.clear();
  titleStage = buildStagePicker('stage-title', chooseStage);
  lobbyStage = buildStagePicker('stage-lobby', pickLobbyStage, lobbySay);
  showStagePicker(titleStage, myStage);
  showStagePicker(lobbyStage, roomStage);
  titleChar = buildCharPicker('char-title', chooseCharacter);
  lobbyChar = buildCharPicker('char-lobby', pickLobbyChar, lobbySay);
  showCharPicker(titleChar, myCharacter);
  showCharPicker(lobbyChar, myCharacter);
  // 방금 열린 것의 '여는 방법'이 남아 있지 않게
  el.pickDesc.textContent = characterBrief(myCharacter);
  // 다른 탭에서 열리면 고르는 도중에도 온다. 타일을 새로 만들면 키보드 초점이 사라지므로 같은 타일로 되돌린다
  if (focused && !focused.isConnected) document.querySelector<HTMLInputElement>(`input[name="${focused.name}"][value="${focused.value}"]`)?.focus({ preventScroll: true });
}

/* ───────────── 대기실 ───────────── */

function inviteUrl(): string {
  return `${location.origin}${location.pathname}?room=${roomCode}`;
}

function renderLobby(): void {
  el.lobbyCode.textContent = roomCode;
  el.lobbyPlayers.replaceChildren(
    ...roster.map((p) => {
      const li = node('li', p.away ? 'players__item players__item--away' : 'players__item', p.name);
      // 각자의 시작 무기 (서버가 보낸 값을 지금의 후보로 확인한 뒤에만. 아이콘과 이름은 우리 목록의 것)
      const start = rosterStarter(p.start);
      if (start) {
        const icon = node('span', 'players__start chip__icon', start.icon);
        icon.title = `시작 무기: ${start.name}`;
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', `시작 무기 ${start.name}`);
        li.prepend(icon);
      }
      // 각자의 캐릭터 (시작 무기 앞에)
      const char = rosterCharacter(p.char);
      if (char) {
        const icon = node('span', 'players__start chip__icon', char.icon);
        icon.title = `캐릭터: ${char.name}`;
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', `캐릭터 ${char.name}`);
        li.prepend(icon);
      }
      if (p.id === hostId) li.append(node('em', '', '방장'));
      if (p.id === myId) li.append(node('em', 'me', '나'));
      if (p.away) li.append(node('em', 'away', '연결 끊김'));
      return li;
    }),
  );
  // 내 시작 무기는 서버가 아는 값으로 (판이 시작되면 이것으로 시작한다). 아직 모르면 내가 고른 것
  showPicker(lobbyPicker, rosterStarter(roster.find((p) => p.id === myId)?.start)?.id ?? myStarter);
  showCharPicker(lobbyChar, rosterCharacter(roster.find((p) => p.id === myId)?.char)?.id ?? myCharacter);
  const host = myId === hostId;
  // 스테이지는 방의 것. 방장이 아니면 보기만 한다 (잠긴 스테이지는 방장이라도 고를 수 없다)
  showStagePicker(lobbyStage, roomStage);
  paintStageLocks(lobbyStage, host);
  const anyAway = roster.some((p) => p.away);
  el.start.classList.toggle('hidden', !host);
  lobbySay(
    host
      ? anyAway
        ? '연결이 끊긴 사람이 있어요. 조금 기다리면 돌아올 수 있어요. 지금 시작하면 그 사람은 빼고 시작해요.'
        : roster.length < 2
          ? '혼자 시작해도 돼요. 나중에 들어온 사람도 같은 코드로 합류할 수 있어요.'
          : '모두 모였으면 시작하세요.'
      : '방장이 시작하기를 기다리는 중…',
  );
}

/** 휴대폰의 공유 창. 그 밖에는 null: 클립보드에 복사한다. 공유 창을 닫기만 했으면 아무 말도 하지 않는다 (invite.ts) */
function shareSheet(): ((data: InviteData) => Promise<void>) | null {
  const useShare = typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return useShare ? (data) => navigator.share(data) : null;
}

async function invite(): Promise<void> {
  const code = roomCode;
  const outcome = await sendInvite(
    { title: GAME_TITLE, text: `${GAME_TITLE} 같이 하자! 방 코드 ${code}`, url: inviteUrl() },
    shareSheet(),
    (text) => navigator.clipboard.writeText(text),
  );
  if (outcome === 'copied') el.lobbyStatus.textContent = '초대 링크를 복사했어요.';
  // 클립보드를 쓸 수 없는 환경: 코드를 직접 알려주면 된다
  else if (outcome === 'failed') el.lobbyStatus.textContent = `링크를 복사하지 못했어요. 코드 ${code} 를 직접 알려주세요.`;
}

/* ───────────── 결과 ───────────── */

/**
 * 결과 창을 띄운다. over 의 restart: 쓰러진 것이 아니라 서버가 다시 시작돼서(배포 등) 여기까지로 끝난 판.
 * cleared: 30분을 버틴 판 (내가 도중에 들어왔어도). won: 전면 장애까지 이겼다. report: 장애 회고 (모양은 report.ts 가 확인한다).
 * played: 끝나는 장면을 보고 왔다
 */
function showResult(over: Extract<ServerMsg, { t: 'over' }>, played = false): void {
  const { result: r, place, unranked } = over;
  const restart = over.restart === true;
  const runCleared = over.cleared === true;
  gotResult = true;
  // 혼자 하는 판은 끝나면 방도 닫힌다: 이어받을 자리가 없다. 서버가 다시 시작되면 함께 하던 방도 사라진다
  if (mode === 'solo' || restart) forgetSeat();
  el.result.replaceChildren(...resultRows(r, unranked === 'watched').flatMap(([k, v]) => [node('dt', '', k), node('dd', '', v)]));
  const placed = showPlace(r, place, unranked);
  // 30분을 버텼으면 성공 화면 (다음 판에서 쓰러지면 원래대로)
  const won = over.won === true;
  const watched = unranked === 'watched';
  const head = resultHead(r.time, watched, runCleared, restart ? { kept: keptOnRestart(placed, unranked) } : undefined, won);
  el.overTitle.textContent = head.title;
  el.overTitle.classList.toggle('panel__title--danger', !head.cleared && !head.restarted);
  el.overTitle.classList.toggle('panel__title--warn', head.restarted);
  el.overSub.textContent = head.sub;
  // 이긴 장면은 배포 성공의 팡파르로 시작한다: 몇 초 만에 한 번 더 내지 않는다
  if (!(won && played)) sound.play(head.cleared ? 'clear' : 'over');
  el.retry.replaceChildren(...(mode === 'coop' ? ['↻ 한 판 더 ', node('small', '', '(대기실로)')] : ['↻ ', node('span', 'btn__cmd', 'git revert && retry '), node('small', '', '다시 하기')]));
  // showPlace 는 위에서 불렀다 (제목이 '기록했는지'를 먼저 알아야 한다)
  showShare(r, won, place, unranked);
  showRoomGone(restart && mode === 'coop');
  showNewAchievements();
  reportScreen.show({ report: parseReport(over.report), result: r, cleared: head.cleared, won, watched, up: myUp, adr: myAdr, goals: watched ? [] : goalLines(r, won, unranked), fell: fellAt(mode === 'solo', fellTime, r.time) });
  setPhase('over');
}

/** 새 기록과 다음 목표. 새 기록이면 이 브라우저에 적는다 (best.ts). 도중에 들어온 판의 시간은 들어온 뒤부터라 견주지 않는다 */
function goalLines(r: RunResult, won: boolean, unranked?: UnrankedReason): Goal[] {
  const board = boardFor(mode, roomStage);
  const run = { time: r.time, kills: r.kills, level: r.level };
  const counted = unranked !== 'late';
  const { best, save } = counted ? noteBest(store.get(BEST_KEY), board, run) : { best: null, save: null };
  if (save) store.set(BEST_KEY, save);
  return goalsOf({ board, run, best, record: save !== null, counted, near: runFacts && nextGoal(progress, runFacts), done: progress.a, won });
}

/**
 * 결과 창이 막 떴을 때: 초점을 '다시 하기'에 두어 키보드로 바로 한 판 더 할 수 있게 하되, 잠깐은 아무 버튼도 받지 않는다.
 * 쓰러지는 순간에는 조이스틱을 잡고 있거나 키를 두드리고 있다: 그 손이 결과를 보기도 전에 버튼을 누르지 않게 (선택창의 guardOffers 와 같다)
 */
function guardResult(): void {
  guardedAt = performance.now();
  offersReadyAt = guardedAt + OFFER_GUARD_MS;
  guardChain = true;
  for (const id of pressing) pressedBefore.add(id);
  el.overBody.scrollTop = 0;
  (el.retry.classList.contains('hidden') ? el.home : el.retry).focus({ preventScroll: true });
}
el.over.addEventListener(
  'click',
  (e) => {
    if (performance.now() >= offersReadyAt) return;
    e.preventDefault();
    e.stopPropagation();
  },
  { capture: true },
);
// 누르고 있던 Enter 의 되풀이로 다음 판이 시작되지 않게
el.over.addEventListener('keydown', (e) => {
  if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
});

/* ───────────── 판이 끝나는 장면 (1.2.0) ─────────────
 * 결과를 받은 순간부터 결과 창이 뜨기까지 (end-scene.ts). 장면이 없으면 예전처럼 바로 뜬다.
 * 도는 동안 온 서버 소식과 연결의 닫힘은 모아 두었다가 결과 창이 뜬 뒤에 차례로 처리한다: 혼자 하는 판은 곧 연결이 닫히고(첫 화면으로
 * 가 버리지 않게), 함께 하는 판은 바로 대기실의 welcome 이 온다 (그리던 장면을 지우지 않게) */
let ending: { scene: EndScene; show: () => void; later: (() => void)[] } | null = null;

/** facts 가 null 이면 장면 없이 (배포로 끝난 판, 다시 붙어서 받은 결과, 관전만 한 판) */
function endRun(facts: EndFacts | null, show: () => void): void {
  const scene = facts && endSceneFor(facts, { canvas: el.canvas, overlay: $('end-scene'), renderer, sound, calm: calmNow() });
  if (!scene) return show();
  if (facts.won) haptics.play('deploy');
  hideLevelup();
  hideMenu();
  chest.reset();
  bossCard.reset();
  input.release();
  ending = { scene, show, later: [] };
}

/** 장면이 끝났거나 넘겼다 */
function finishEnding(): void {
  const e = ending;
  if (!e) return;
  ending = null;
  e.scene.stop();
  e.show();
  for (const job of e.later) job();
}

/** 장면 도중에 나갔다: 결과 창도 띄우지 않는다 */
function cancelEnding(): void {
  ending?.scene.stop();
  ending = null;
}

// 장면은 한 번 누르거나 이동 키가 아닌 키를 누르면 넘어간다 (막 시작했을 때는 장면이 받지 않는다). 그 누르기가 결과 창의 버튼에 쓰이지 않게 여기서 멈춘다.
// 손가락으로 누른 것은 결과 창이 뜬 뒤에 떼어져 그 자리의 버튼을 누른 것이 될 수 있다: 그 한 번은 받지 않는다 (다음에 새로 누른 것부터 받는다)
let skipClick = false;
window.addEventListener(
  'pointerdown',
  (e) => {
    skipClick = false;
    if (!ending) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    skipClick = true;
    if (ending.scene.skip(performance.now())) finishEnding();
  },
  { capture: true },
);
window.addEventListener(
  'click',
  (e) => {
    if (!skipClick && !ending) return;
    skipClick = false;
    e.preventDefault();
    e.stopPropagation();
  },
  { capture: true },
);
window.addEventListener(
  'keydown',
  (e) => {
    const act = ending ? sceneKey(e) : 'pass';
    if (act === 'pass') return;
    e.preventDefault();
    e.stopPropagation();
    if (act === 'skip' && ending?.scene.skip(performance.now())) finishEnding();
  },
  { capture: true },
);

/**
 * 함께 하던 방이 서버와 함께 사라졌으면 돌아갈 대기실이 없다. 모두가 '한 판 더'를 눌러 저마다 새 방을 만들지 않게,
 * 그 버튼을 치우고 처음으로 돌아가 한 사람이 새 방을 만들라고 안내한다
 */
function showRoomGone(gone: boolean): void {
  el.resultGone.classList.toggle('hidden', !gone);
  el.retry.classList.toggle('hidden', gone);
  el.home.classList.toggle('btn--primary', gone);
}

/* 결과 공유 (result-share.ts): 휴대폰은 공유 창, 그 밖에는 글과 주소를 클립보드에. 알림은 버튼 글자로 잠깐 한다 (줄이 늘어 다른 버튼이 밀리지 않게) */
let shareBody = '';
let shareTimer = 0;
function sayShare(text: string): void {
  window.clearTimeout(shareTimer);
  el.shareLabel.textContent = text;
  if (text !== '결과 공유') shareTimer = window.setTimeout(() => sayShare('결과 공유'), 2500);
}

function showShare(r: RunResult, won: boolean, place?: { board: BoardId; rank: number }, unranked?: UnrankedReason): void {
  // 관전만 한 판은 내 결과가 아니다
  el.share.classList.toggle('hidden', unranked === 'watched');
  // 순위는 화면에 보여 준 것만 (모양을 확인한 것. showPlace)
  const rank = place && resultBoard ? { kind: boardKind(resultBoard), rank: place.rank } : null;
  shareBody = shareText({ stage: roomStage, char: runCharacter(), time: r.time, kills: r.kills, level: r.level, place: rank, won });
  sayShare('결과 공유');
}

async function shareResult(): Promise<void> {
  const url = `${location.origin}/`;
  const outcome = await sendInvite({ title: GAME_TITLE, text: shareBody, url }, shareSheet(), (text) => navigator.clipboard.writeText(text), `${shareBody}\n${url}`);
  if (outcome === 'copied') sayShare('복사했어요');
  else if (outcome === 'failed') sayShare('공유 실패');
}

/** 이번 판에 이룬 업적과 그것으로 열린 것 (고정 문자열만 textContent 로). 30분을 채운 판은 1초 안에 끝나서 알림을 볼 틈이 없다: 여기서 알린다 */
function showNewAchievements(): void {
  const { unlocks, others } = achievementSummary(runAchievements, rewardName);
  el.resultAchv.classList.toggle('hidden', runAchievements.length === 0);
  el.resultAchv.replaceChildren(
    node('p', 'newachv__title', `🎖️ 새 업적${runAchievements.length > 1 ? ` ${runAchievements.length}개` : ''}`),
    ...unlocks.map((line) => node('p', 'newachv__unlock', line)),
    ...(others ? [node('p', '', others)] : []),
  );
}

/** 결과 화면의 순위 안내. 서버가 준 값이라도 모양을 확인하고 textContent 로만 넣는다. 순위표에 올랐으면 true */
function showPlace(r: RunResult, place?: { board: BoardId; rank: number }, unranked?: UnrankedReason): boolean {
  const ok = place && isBoardId(place.board) && Number.isInteger(place.rank) && place.rank >= 1 && place.rank <= LEADERBOARD_SIZE;
  resultBoard = ok ? place.board : null;
  el.place.classList.toggle('hidden', !ok);
  el.resultBoard.classList.toggle('hidden', !ok);
  // 순위가 없을 때는 서버가 알려준 이유를 그대로 보여준다. 이유를 모르면 아무 말도 하지 않는다 (틀린 안내보다 낫다).
  const hint = !ok && typeof unranked === 'string' && Object.hasOwn(UNRANKED_HINT, unranked) ? UNRANKED_HINT[unranked] : '';
  el.resultHint.classList.toggle('hidden', !hint);
  el.resultHint.textContent = hint;
  if (ok) {
    el.place.textContent = `🏆 ${STAGES[boardStage(place.board)].name} · ${boardKind(place.board) === 'solo' ? '혼자' : '함께'} 순위표 ${place.rank}위`;
    board.setMine({ board: place.board, rank: place.rank, name: r.name, time: r.time, kills: r.kills, level: r.level });
    return true;
  }
  board.setMine(null);
  return false;
}

const UNRANKED_HINT: Record<UnrankedReason, string> = {
  watched: '이번 판은 관전만 했어요. 다음 판부터 함께 해요.',
  short: `순위표에는 ${LEADERBOARD_MIN_SECONDS}초 이상 버틴 판부터 기록돼요.`,
  late: '도중에 합류한 판이라 순위표에는 이름이 오르지 않아요.',
  outside: `아쉽게도 순위표 ${LEADERBOARD_SIZE}위 안에는 들지 못했어요.`,
  pending: '서버가 저장된 기록을 불러오는 중이라 순위를 아직 알 수 없어요. 잠시 뒤 순위표에서 확인해 주세요.',
  notBest: '순위표에는 같은 이름의 더 좋은 기록이 이미 올라 있어요.',
};

/* ───────────── 서버 메시지 ───────────── */

/** 상자 창이 떠 있으면 알리지 않고 닫는다: 서버가 이미 풀었다 (선택지가 왔다. 함께 하는 판의 띠는 그대로 둔다) */
function closeChestWindow(): void {
  if (chest.isOpen) windowShutAt = performance.now();
  if (chest.isOpen || chest.waiting) chest.reset();
}

function onMessage(msg: ServerMsg): void {
  // 연결이 살아 있다는 표시 (대기실이나 일시정지 중에는 스냅샷이 오지 않으므로 무엇이든 받으면 남긴다)
  touchSeat();
  // 판이 끝나는 장면이 도는 중이면 결과 창이 뜬 뒤에 처리한다. 방장이 벌써 다음 판을 시작했으면 장면을 그만둔다
  if (ending) {
    ending.later.push(() => onMessage(msg));
    if (msg.t === 'roster' && msg.started) finishEnding();
    return;
  }
  switch (msg.t) {
    case 'welcome': {
      // 새 판(또는 같은 방의 다음 판, 또는 끊겼던 자리로 돌아옴). 결과 화면을 보고 있는 중이면 화면은 그대로 둔다.
      const sameRun = msg.resumed === true && msg.id === myId;
      if (reconnecting) {
        resumedAt = performance.now();
        stopReconnect();
      }
      rejoining = false;
      renderer.reset();
      myId = msg.id;
      mode = msg.mode;
      roomCode = msg.code;
      loadoutKey = '';
      // 하던 판으로 돌아온 것이면, 이미 알린 아이템을 새로 떨어진 것처럼 다시 알리지 않는다.
      // 새 판이면 지난 판의 강화도 잊는다 (첫 스냅샷이 오기 전에 메뉴를 열어도 지난 판의 목록이 보이지 않게)
      if (!sameRun) {
        resetItemNotices();
        startGuide();
        myUp = {};
        myRevives = 0;
        myOvertimePay = 0;
        myAdr = [];
        tickets.newRun();
        raises.newRun();
        bossCard.reset();
      }
      if (msg.resumed === true) {
        // 끊겨 있던 동안의 화면 상태(선택창, 상자 창, 메뉴)는 믿을 수 없다. 서버가 지금 상태를 바로 이어서 알려준다
        hideLevelup();
        chest.reset();
        hideMenu();
        pausedSince = 0;
      }
      rememberSeat(msg.key, msg.mode, msg.code);
      // 방에 들어왔다 (초대받은 방이든 다른 판이든): 새로고침해도 초대 코드를 다시 채우지 않는다. 첫 화면의 버튼도 보통으로
      tab.remove(INVITE_STORE);
      paintInvited({ solo: el.solo, join: el.join }, null);
      break;
    }
    case 'roster': {
      const before = new Map(roster.map((p) => [p.id, p]));
      roster = msg.players;
      hostId = msg.host;
      // 판의 스테이지 (모르는 값이면 첫 스테이지로 그린다: 바닥만 달라진다)
      roomStage = rosterStage(msg.stage) ?? 'office';
      renderer.setStage(roomStage);
      renderer.setRoster(msg.players);
      renderLobby();
      // 동료의 연결이 끊겼을 때와 돌아왔을 때 알려준다 (잠깐 화면을 떠난 것은 이름표의 표시로 충분하다)
      if (phase === 'playing' && msg.started) {
        for (const p of msg.players) {
          const was = before.get(p.id);
          if (p.id === myId || !was) continue;
          if (p.away && !was.away) toast(`🔌 ${p.name} 님의 연결이 끊겼어요`, 'peer', { key: `peer${p.id}` });
          else if (!p.away && was.away) toast(`👋 ${p.name} 님이 돌아왔어요`, 'peer', { key: `peer${p.id}` });
        }
      }
      if (msg.started) {
        if (phase !== 'playing') {
          gotResult = false;
          runHadBody = false;
          runAchievements = [];
          setPhase('playing');
        }
      } else if (phase === 'connecting' || phase === 'playing') {
        // playing 인데 시작 전이라면: 자리를 비운 사이에 판이 끝났고 그 결과는 이미 봤다
        setPhase('lobby');
      }
      break;
    }
    case 'snap': {
      renderer.push(msg);
      updateHud(msg);
      const now = performance.now();
      chest.snapshot(msg);
      finaleView.snapshot(msg, now);
      bossCard.snapshot(msg, roomStage, now);
      // 전면 장애가 쓰러진 틱에 바로 열린 상자는 그 스냅샷보다 먼저 온다 (그래서 창을 미뤄 두었다): 이겼으면 띠로, 아니면 이제 창으로
      if (mode === 'solo' && lastChest && (chest.isOpen || chest.waiting) && bossCard.celebrating(now)) {
        chest.show(lastChest, false, now);
        net.sendOpened(lastChest.no);
      } else chest.settle(now);
      if (mode === 'coop') raises.snapshot(msg, now);
      sound.mood(moodOf(msg));
      break;
    }
    case 'levelup':
      closeChestWindow();
      // 선택창이 이미 같은 레벨로 떠 있으면 새로고침의 답이다: 레벨업 소리를 다시 내지 않는다.
      // 레벨이 다르면(시간이 끝나 서버가 대신 고르고 다음 레벨업으로 넘어갔다) 창이 떠 있어도 새 레벨업이다
      if (el.levelup.classList.contains('hidden') || msg.level !== offerKey) sound.play('levelup');
      showOffers(levelupWindow(msg));
      break;
    case 'adr':
      closeChestWindow();
      // 결정(ADR): 레벨업과 같은 창을 쓴다 (모양은 net.ts 가 확인했다)
      if (el.levelup.classList.contains('hidden') || msg.key !== offerKey) sound.play('adrOpen');
      showOffers(adrWindow(msg));
      break;
    case 'ticket':
      if (phase === 'playing') tickets.receive(msg, performance.now());
      break;
    case 'chest':
      // 내가 연 보물상자에서 무엇이 올랐는지 (모양은 net.ts 가 확인했다). 강화 칸은 다음 스냅샷이 고쳐 그린다.
      // 상자 창(또는 띠)이 보여 주면 거기서 끝이고, 아니면 예전처럼 알림 한 줄: 그때는 멈춰 있을 월드를 바로 풀어 준다
      // 상자가 열렸으면 서버에서는 고르던 것이 끝났다: 이쪽 시계가 늦어 남아 있던 선택창은 치운다 (상자 창 아래에 겹치지 않게)
      hideLevelup();
      // '다음 보물상자에서 …로 진화!' 는 그 상자를 열었으니 지난 말이다
      for (const id of msg.items) if (evolutionOf(id)) toasts.drop(`ready:${id}`, performance.now());
      // '보물상자가 떨어졌어요' 도: 뜨자마자 창에 가려졌으면 다 연 뒤에 다시 보였다
      dropToast('chest');
      // 결전을 이긴 직후에는 창이 '롤백 성공'을 덮지 않게 띠로 보여 주고, 멈춰 있을 월드를 바로 풀어 준다
      lastChest = msg;
      const cheer = mode === 'solo' && bossCard.celebrating(performance.now());
      if (cheer) net.sendOpened(msg.no);
      // 결전 중이면 이 상자를 연 틱에 이겼을 수도 있다: 바로 뒤따르는 스냅샷을 보고 창으로 띄울지 정한다 (chest-screen.ts 의 hold)
      if (phase === 'playing' && mode === 'solo' && !cheer && renderer.timeline.newest?.e.some((e) => ENEMY_IDS[e[1]] === 'outage')) chest.hold(msg, performance.now());
      else if (phase === 'playing' && !chest.show(msg, mode === 'solo' && !cheer, performance.now())) {
        if (mode === 'solo') net.sendOpened(msg.no);
        // 진화는 덮이지 않게 (첫 진화는 바로 다음 스냅샷에서 업적 알림이 이어진다)
        const evolved = msg.items.some((id) => evolutionOf(id));
        toast(chestText(msg.items, msg.pay, msg.heal), 'item', { pinned: evolved });
        // 진화했으면 한 번 더 축하한다 (상자 여는 소리는 화면의 상자가 사라질 때 이미 났다)
        if (evolved) ring('evolve');
      }
      break;
    case 'evolved':
      // 동료가 무기를 진화시켰다: 그 캐릭터 위에 잠깐 (모양은 net.ts 가 확인했다)
      if (phase === 'playing' && msg.by !== myId) evolves.add(msg.by, msg.id, performance.now());
      break;
    case 'magnet':
      // 누군가 자석을 주웠다. 나면 몇 개가 끌려오는지 (모양이 맞을 때만 숫자를 쓴다. 주운 소리는 화면의 자석이 사라질 때 이미 났다),
      // 동료면 누가 주웠는지 (함께 하는 판: 내 근처의 경험치도 그쪽으로 날아간다)
      if (phase === 'playing') {
        if (msg.by === myId) toast(magnetText(msg.gems), 'item', { minor: true });
        else toast(magnetPeerText(roster.find((p) => p.id === msg.by)?.name), 'item', { minor: true });
      }
      break;
    case 'refill':
      // 강화를 모두 마친 뒤의 레벨업이나 보물상자: 야근 수당을 받았고 체력이 가득 찼다 (체력과 수당 횟수는 다음 스냅샷이 그린다).
      // 상자의 것은 찾아가서 연 것이라 다른 알림에 묻히지 않게 한다 (상자 여는 소리는 화면의 상자가 사라질 때 이미 났다)
      if (phase === 'playing') {
        toast(refillText(msg.hp, msg.overtimePay, msg.chest), 'item', { minor: msg.chest === undefined });
        sound.play((msg.chest ?? 0) >= 3 ? 'backup' : 'heal');
      }
      break;
    case 'pause':
      if (msg.on) {
        pausedSince = performance.now();
        // 내가 멈춘 것이 아니라 서버가 멈춰 둔 것이면(연결이 끊겼다 돌아왔거나, 한동안 입력이 없었다) 메뉴를 열어 알려준다
        const byServer = !menuOpen && mode === 'solo' && phase === 'playing';
        if (byServer) showMenu();
        // 남은 시간: 1분 넘게 남았으면 분으로, 아니면 초로 (예산 끝무렵에 '1분'이라고 하지 않게)
        const left = msg.max >= 60 ? `${Math.ceil(msg.max / 60)}분이` : `${Math.max(1, msg.max)}초가`;
        // 방금 화면으로 돌아온 것이면 화면을 떠난 사이에 멈춘 것이다. 아니면 화면을 보는 중에 연결이 끊겼던 것이다
        const away = document.hidden || performance.now() - backAt < 20_000;
        const why = away ? '화면을 떠난 사이에 게임을 멈춰 뒀어요.' : '연결이 잠깐 끊겨서 게임을 멈춰 뒀어요.';
        el.pauseSub.textContent = byServer
          ? `${why} ${left} 지나면 자동으로 다시 시작돼요.`
          : `게임을 멈췄어요. ${left} 지나면 자동으로 다시 시작돼요.`;
      } else {
        const wasPaused = pausedSince > 0;
        // 멈춰 있던 시간만큼 선택 제한 시간 표시도 미룬다
        if (wasPaused) offerDeadline += performance.now() - pausedSince;
        pausedSince = 0;
        if (menuOpen && mode === 'solo') {
          if (wasPaused) {
            hideMenu(); // 서버가 스스로 재개했다 (시간 초과)
          } else {
            // 서버가 일시정지를 받아주지 않았다 (이번 판의 일시정지 시간을 다 씀): 메뉴는 그대로 쓰되 사실대로 알린다
            el.pauseTitle.textContent = '☰ 메뉴';
            el.pauseSub.textContent = '이번 판의 일시정지 시간을 모두 썼어요. 게임은 계속 진행돼요.';
            el.pause.classList.add('screen--live');
          }
        }
      }
      break;
    case 'over': {
      // 끊겼다 돌아오면 서버가 지난 결과를 한 번 더 준다 (받지 못했을 수 있어서). 이미 본 판이면 넘어간다
      const run = Number.isInteger(msg.result?.run) ? msg.result.run : 0;
      if (seat && run <= seat.seenRun) break;
      // 하던 판이 눈앞에서 끝났는지 (자리를 비운 사이에 끝나 다시 붙어서 받은 결과면 장면을 틀지 않는다)
      const live = phase === 'playing' && !reconnecting;
      // 혼자 하던 판이 자리를 비운 사이에 끝났다면, 이어받는 대신 결과만 온다
      if (reconnecting) stopReconnect();
      // 이긴 판은 30:00 의 장면이 따로 오지 않는다 (그 틱에 끝난다): 시계만 맞춘다
      if (msg.won === true) el.time.textContent = mmss(STAGE_TIME);
      // 그때는 사람 목록보다 결과가 먼저 온다: 업적과 공유하는 글이 내가 고른 스테이지가 아니라 그 판의 스테이지를 쓰게
      roomStage = rosterStage(msg.stage) ?? roomStage;
      noteAchievements({
        time: msg.result.time,
        kills: msg.result.kills,
        level: msg.result.level,
        up: myUp,
        overtimePay: myOvertimePay,
        ended: true,
        // 쓰러진 뒤 새로고침한 사람은 이 화면이 캐릭터를 본 적이 없다(runHadBody). 관전만 했는지는 서버가 언제나 알려 준다
        watched: msg.unranked === 'watched',
        won: msg.won === true,
        // 도중에 새로고침했으면 이 화면은 그 전에 닫은 티켓을 모른다: 서버가 센 것과 견주어 많은 쪽
        tickets: Math.max(tickets.closed, parseReport(msg.report)?.tickets ?? 0),
      });
      const last = renderer.timeline.newest;
      // 쓰러지는 장면은 마지막으로 쓰러진 사람에게만: 판은 그다음 틱에 끝나므로, 내가 쓰러진 장면이 마지막 장면이다 (그 장면이 밀려서 오지 않았으면 아직 살아 있다).
      // 함께 하는 판에서 먼저 쓰러져 구경하던 사람은 바로 결과로 간다. 이긴 판의 장면은 모두가 본다
      const mine = last !== null && (msg.won === true || last.me.alive || fellTick === last.tick);
      const facts: EndFacts | null =
        live && last && mine && msg.restart !== true && msg.unranked !== 'watched'
          ? { won: msg.won === true, cleared: msg.cleared === true, last, killer: msg.report?.killer, now: performance.now() }
          : null;
      endRun(facts, () => {
        // 본 것으로 적는 것은 결과 창을 띄울 때: 장면 도중에 새로고침하면 결과를 다시 받아 볼 수 있게
        if (seat) {
          seat.seenRun = run;
          saveSeat();
        }
        showResult(msg, facts !== null);
      });
      break;
    }
    case 'error':
      lastError = msg.code;
      // 지금 화면이 서버와 맞지 않는다: 저장해 둔 화면을 지워서, 새로고침하면 반드시 서버의 새 화면이 뜨게 한다
      if (msg.code === 'version_mismatch') void savedPage.forget();
      break;
  }
}

function onClose(reason: string, code: number): void {
  // 판이 끝나는 장면이 도는 중이면 결과 창이 뜬 뒤에 처리한다 (혼자 하는 판은 결과를 보내고 바로 닫힌다)
  if (ending) return void ending.later.push(() => onClose(reason, code));
  const err = lastError;
  lastError = '';
  if (reconnecting) return onResumeClosed(err);
  // 혼자 하는 판이 끝났다: 결과 화면은 그대로 둔다 (다시 하기를 누르면 새로 연결)
  if (gotResult && phase === 'over' && mode === 'solo') return forgetSeat();
  if (phase === 'title') return;
  // 서버가 다시 시작된다고 알리고 닫았다: 자리와 방도 함께 사라졌으니 다시 붙지 않는다
  const restarted = reason === RESTART_REASON;
  // 서버가 내보낸 것이 아니라 통신이 끊긴 것이면 서버가 자리를 지키고 있다: 다시 붙는다.
  // (다시 붙자마자 또 끊기는 일이 거듭되면 그만둔다)
  if (seat && !err && !restarted && resumable(code)) {
    // 스냅샷을 풀지 못해 스스로 끊은 것이면 더 오래 지켜본다: 같은 곳에서 거듭 어긋난다면 다시 붙어도 소용이 없다
    flaps = performance.now() - resumedAt < (code === CLOSE_DESYNC ? 60_000 : 5000) ? flaps + 1 : 0;
    if (flaps < 3) return beginReconnect();
    // 다시 붙자마자 또 끊기기를 거듭한다: 그만두고, 서버가 지키던 자리도 비운다
    return giveUp(code === CLOSE_DESYNC ? ERRORS.desync! : ERRORS.unstable!, true);
  }
  // 하던 방으로 다시 들어가려다 실패했을 때: 치지도 않은 코드를 확인하라고 하지 않는다
  const rejoin = rejoining ? REJOIN_ERRORS[err] : undefined;
  rejoining = false;
  forgetSeat();
  if (gotResult && phase === 'over') {
    // 결과 화면은 그대로 둔다. 방이 서버와 함께 사라졌으면 대기실로 돌아가는 버튼만 바꾼다
    if (restarted && mode === 'coop') showRoomGone(true);
    return;
  }
  const why = restarted && phase === 'lobby' ? 'restart_lobby' : reason;
  // 초대받은 방이 이미 없거나 가득 찼다: 큰 버튼이 못 들어가는 방을 가리키지 않게, 다른 코드를 적을 수 있게 보통 첫 화면으로
  // (코드는 칸에 남아 있다: 자리가 나면 다시 누르면 된다)
  if (err === 'room_not_found' || err === 'room_full') {
    tab.remove(INVITE_STORE);
    paintInvited({ solo: el.solo, join: el.join }, null);
  }
  renderer.reset();
  setPhase('title');
  setStatus(rejoin ?? ERRORS[err] ?? ERRORS[why] ?? `연결이 끊겼어요 (${reason}). 아마 누가 금요일에 배포했나 봐요.`);
}

/** 자리가 없어져서 하던 방에 코드로 다시 들어가려다 실패했을 때 */
const REJOIN_ERRORS: Record<string, string> = {
  room_not_found: '하던 방이 사라졌어요. 새 방을 만들어 주세요.',
  room_full: '하던 방이 가득 차서 다시 들어갈 수 없어요. 자리가 나면 방 코드로 다시 들어와 주세요.',
};

const net = new Net(onMessage, onClose);

/* ───────────── 끊긴 연결 다시 붙기 ─────────────
 * 서버는 통신이 끊긴 사람의 자리를 잠시 지켜 둔다. 서버가 welcome 에 실어 준 열쇠를 내면 같은 캐릭터로 돌아간다.
 * 열쇠는 "어느 자리인지"만 가리킨다. 체력이나 위치 같은 상태는 서버에만 있고, 여기서 보내는 것은 없다. */

interface Seat {
  key: string;
  mode: GameMode;
  code: string;
  /** 이미 결과 화면을 본 판 번호 (서버가 결과를 다시 줄 때 걸러 낸다) */
  seenRun: number;
  /** 마지막으로 연결이 살아 있던 시각 */
  at: number;
}
const SEAT_STORE = 'seat';
/** 초대 링크로 받았지만 아직 참가하지 않은 방 코드 (주소에서는 지운다) */
const INVITE_STORE = 'invite';
/** 이보다 오래 연결이 없었던 자리는 서버에도 남아 있지 않다 (가장 오래 지켜 주는 것이 일시정지 한 번의 길이다) */
const SEAT_STALE_MS = (MAX_PAUSE_SECONDS + 300) * 1000;
/** 화면이 보이는 채로 이만큼 애써도 서버에 닿지 않으면 그만둔다 */
const GIVE_UP_MS = 150_000;

let seat: Seat | null = null;
let reconnecting = false;
/** 시도 하나가 진행 중 (한 번에 하나만 한다) */
let attempting = false;
let retryTimer = 0;
let retryDelay = 500;
let retrySince = 0;
let hintTimer = 0;
let overlayTimer = 0;
/** 다시 연결하는 중 화면이 실제로 떠 있는지 (금방 붙으면 뜨지 않는다) */
let overlayShown = false;
/** 마지막으로 화면에 돌아온 시각 (서버가 멈춰 둔 이유를 맞게 말하려고) */
let backAt = -Infinity;
let resumedAt = -Infinity;
let flaps = 0;
/** 자리가 없어져서, 하던 방에 코드로 다시 들어가는 중 */
let rejoining = false;

/** 통신이 끊긴 것으로 볼 닫힘 코드. 서버가 이유를 대고 내보낸 것(1000, 1008, 4xxx)은 다시 붙지 않는다 */
function resumable(code: number): boolean {
  return code === CLOSE_TIMEOUT || code === CLOSE_DESYNC || code === 1001 || code === 1005 || code === 1006 || (code >= 1011 && code <= 1015);
}

function saveSeat(): void {
  if (!seat) return;
  seat.at = Date.now();
  tab.set(SEAT_STORE, JSON.stringify(seat));
}

/** 연결이 살아 있다는 표시를 가끔 새로 남긴다 (새로고침했을 때, 너무 오래된 자리인지 가리는 데 쓴다) */
function touchSeat(): void {
  if (seat && Date.now() - seat.at > 20_000) saveSeat();
}

function forgetSeat(): void {
  seat = null;
  tab.remove(SEAT_STORE);
}

function rememberSeat(key: unknown, m: GameMode, code: string): void {
  if (typeof key !== 'string' || key.length < 16 || key.length > 64) return;
  seat = { key, mode: m, code, seenRun: seat?.key === key ? seat.seenRun : 0, at: 0 };
  saveSeat();
}

function loadSeat(): Seat | null {
  try {
    const o = JSON.parse(tab.get(SEAT_STORE) ?? 'null') as Partial<Seat> | null;
    if (!o || typeof o.key !== 'string' || o.key.length < 16 || o.key.length > 64) return null;
    if (o.mode !== 'solo' && o.mode !== 'coop') return null;
    if (typeof o.at !== 'number' || !(Date.now() - o.at < SEAT_STALE_MS)) return null;
    const code = o.mode === 'coop' ? normalizeRoomCode(o.code) : '';
    if (code === null) return null;
    return { key: o.key, mode: o.mode, code, seenRun: typeof o.seenRun === 'number' && Number.isInteger(o.seenRun) ? o.seenRun : 0, at: o.at };
  } catch {
    return null;
  }
}

/** 다시 연결하는 동안 뒤 화면은 누르거나 포커스할 수 없다 */
const behindReconnect = [el.title, el.lobby, el.levelupScreen, el.chestScreen, $('screen-settings'), el.pause, el.over, el.hud];

function showReconnect(on: boolean): void {
  window.clearTimeout(hintTimer);
  // 뜬 적이 없으면 건드리지 않는다: 순위표나 새 소식이 막아 둔 뒤 화면을 풀어 버리지 않게
  if (on === overlayShown) return;
  overlayShown = on;
  el.reconnect.classList.toggle('hidden', !on);
  // 순위표와 새 소식은 닫을 때 뒤 화면을 다시 풀어 주므로, 먼저 닫고 나서 막는다
  if (on) {
    board.close();
    notes.close();
    codexScreen.close();
    achvScreen.close();
    settingsScreen.close();
  }
  for (const b of behindReconnect) b.inert = on;
  if (!on) return;
  el.reconnectSub.textContent = '연결이 끊겼어요. 다시 연결하는 중이에요…';
  // 오래 걸리면 왜 그런지 알려준다
  hintTimer = window.setTimeout(() => {
    el.reconnectSub.textContent = '다시 연결하는 중이에요… 인터넷이 불안정하거나 서버가 깨어나는 중일 수 있어요. 1분쯤 걸리기도 해요.';
  }, 8000);
  el.reconnectQuit.focus({ preventScroll: true });
}

function beginReconnect(): void {
  if (reconnecting || !seat) return;
  reconnecting = true;
  attempting = false;
  retryDelay = 500;
  retrySince = performance.now();
  input.release();
  // 금방 다시 붙는 경우가 많다. 그때 안내가 번쩍였다 사라지지 않게 조금 있다가 띄운다
  window.clearTimeout(overlayTimer);
  overlayTimer = window.setTimeout(() => showReconnect(true), 400);
  void tryResume();
}

/** 다시 붙기를 멈춘다 (붙었거나, 그만뒀거나). 화면만 정리하고 연결과 자리는 건드리지 않는다 */
function stopReconnect(): void {
  reconnecting = false;
  attempting = false;
  window.clearTimeout(retryTimer);
  window.clearTimeout(overlayTimer);
  showReconnect(false);
}

async function tryResume(): Promise<void> {
  window.clearTimeout(retryTimer);
  // 화면이 가려져 있는 동안에는 시도하지 않는다. 돌아오면 바로 다시 시도한다
  if (!reconnecting || !seat || attempting || document.hidden) return;
  attempting = true;
  try {
    await net.resume(seat.key);
    // 연결이 열렸고 resume 을 보냈다. 받아들여지면 welcome 이, 아니면 error 와 닫힘이 온다 (그때까지 이 시도는 진행 중이다)
  } catch (err) {
    if (err instanceof ConnectError && err.kind === 'cancelled') return;
    attempting = false;
    // 요청이 너무 많다고 하면 넉넉히 쉰다 (같은 공유기를 쓰는 친구들과 한도를 나눠 쓴다)
    retryLater(err instanceof ConnectError && err.kind === 'rate' ? 3000 : 0);
  }
}

function retryLater(minWait = 0): void {
  if (!reconnecting) return;
  if (performance.now() - retrySince > GIVE_UP_MS) return giveUp('다시 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시작해 주세요.', true);
  const wait = Math.max(minWait, retryDelay);
  retryDelay = Math.min(5000, retryDelay * 2);
  retryTimer = window.setTimeout(() => void tryResume(), wait);
}

/** 다시 붙으려던 연결이 닫혔다. err: 서버가 닫기 전에 알려준 이유 (없으면 통신 문제) */
function onResumeClosed(err: string): void {
  attempting = false;
  if (err === 'resume_failed') return seatGone();
  if (err === 'version_mismatch') return giveUp(ERRORS.version_mismatch!);
  retryLater(err ? 1000 : 0);
}

/**
 * 다시 붙지 못했다. 결과 화면을 보던 중이면 그대로 두고, 아니면 타이틀로 돌아가 이유를 알린다.
 * release: 서버가 아직 자리를 지키고 있을 수 있으면 비워 달라고 알린다 (자리가 없어진 경우에는 필요 없다)
 */
function giveUp(text: string, release = false): void {
  // 새로고침 직후에 조용히 이어 보려던 것이면(connecting) 아무 말 없이 타이틀을 보여준다
  const quiet = phase === 'connecting';
  const key = seat?.key;
  stopReconnect();
  forgetSeat();
  net.close();
  if (release && key) net.abandon(key);
  if (gotResult && phase === 'over') return;
  renderer.reset();
  setPhase('title');
  if (!quiet) setStatus(text);
}

/** 서버가 그 자리는 이제 없다고 했다: 너무 오래 비웠거나, 서버가 새로 시작됐거나, 방이 닫혔다 */
function seatGone(): void {
  const was = seat;
  const quiet = phase === 'connecting';
  giveUp('자리를 너무 오래 비웠거나 서버가 새로 시작돼서, 하던 판을 이어갈 수 없어요.');
  // 함께 하던 방이면 코드로 다시 들어가 본다: 판이 진행 중이면 이번 판은 구경하고, 대기실이면 그대로 함께 한다
  if (quiet || phase !== 'title' || was?.mode !== 'coop' || !was.code) return;
  rejoining = true;
  void start('coop', was.code);
}

async function start(m: GameMode, room?: string): Promise<void> {
  if (phase === 'connecting') return;
  // 새로 시작한다: 하던 자리가 있었다면 비운다
  stopReconnect();
  dropSeat();
  mode = m;
  gotResult = false;
  lastError = '';
  // 비워 두면 재미있는 이름을 지어 준다 (names.ts)
  // 지은 이름은 칸에도 적는다: 내가 누구인지 알고, 다음 판에도 같은 이름이고, 마음에 안 들면 고친다
  if (!ownName(el.name.value)) el.name.value = randomName();
  const name = sanitizeName(el.name.value);
  store.set('name', name);
  setPhase('connecting');
  // 무료 서버는 한동안 접속이 없으면 잠든다. 깨어나는 동안 아무 반응이 없어 보이지 않게 알려준다.
  setStatus('연결 중… 서버가 잠들어 있었다면 1분쯤 걸릴 수 있어요.', true);
  try {
    // 시작 무기는 hello 를 보내는 순간의 것 (잠든 서버가 깨어나는 동안 바꿔도 들어간다)
    // 스테이지도 보내는 순간의 것 (새 방을 만들 때만 쓰인다. 남의 방은 그 방의 스테이지를 따른다)
    await net.connect(name, m, room, () => starterIndex(myStarter), () => stageIndex(myStage), () => characterIndex(myCharacter));
    // 여기까지 오면 연결됐다. 방을 못 찾는 등의 거절은 이 뒤에 서버 메시지로 오고, 그때 다시 안내한다.
    setStatus('', true);
  } catch (err) {
    // 그 사이에 나갔거나 다른 시도가 시작됐다: 화면은 이미 그쪽이 정했다
    if (err instanceof ConnectError && err.kind === 'cancelled') return;
    rejoining = false;
    setPhase('title');
    setStatus(err instanceof Error ? err.message : '연결 실패');
  }
}

/** 입력란에는 코드만이 아니라 초대 링크 전체를 붙여넣을 수도 있다 */
function readCode(raw: string): string | null {
  const fromLink = /[?&]room=([^&#\s]+)/i.exec(raw)?.[1];
  return normalizeRoomCode(fromLink ?? raw);
}

function joinByCode(): void {
  const code = readCode(el.code.value);
  if (!code) {
    setStatus(`방 코드는 ${ROOM_CODE_LEN}자리예요.`);
    el.code.focus({ preventScroll: true });
    return;
  }
  void start('coop', code);
}

el.solo.addEventListener('click', () => void start('solo'));
el.create.addEventListener('click', () => void start('coop'));
el.join.addEventListener('click', joinByCode);
el.code.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinByCode();
});
// 초대 링크를 통째로 붙여넣으면 코드만 남긴다
el.code.addEventListener('input', () => {
  if (el.code.value.length <= ROOM_CODE_LEN) return;
  const code = readCode(el.code.value);
  if (code) el.code.value = code;
});
el.name.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') el.code.value.trim() ? joinByCode() : void start('solo');
});
el.retry.addEventListener('click', () => {
  if (mode === 'solo') return void start('solo');
  // 페어: 방이 살아 있으면 같은 방 대기실로, 닫혔으면 새 방을 만든다
  if (net.connected) {
    renderLobby();
    setPhase('lobby');
  } else {
    void start('coop');
  }
});
el.home.addEventListener('click', quitToTitle);
// 고른 스테이지의 혼자 하기 순위표부터 (다른 스테이지·함께 하기는 순위표 안에서 고른다)
el.boardBtn.addEventListener('click', () => board.open(boardFor('solo', myStage)));
el.codexBtn.addEventListener('click', () => codexScreen.open(codex));
el.achvBtn.addEventListener('click', () => achvScreen.open(achievementEntries(progress, rewardName)));
el.resultBoard.addEventListener('click', () => board.open(resultBoard ?? boardFor('solo', roomStage), true));
el.invite.addEventListener('click', () => void invite());
el.share.addEventListener('click', () => void shareResult());
el.start.addEventListener('click', () => net.sendStart());
el.leave.addEventListener('click', quitToTitle);
el.pauseBtn.addEventListener('click', openMenu);
// 레벨업 선택창이 떠 있는 동안에는 화면의 Ⅱ 버튼이 가려지므로, 선택창 안에도 같은 버튼을 둔다
$('btn-levelup-menu').addEventListener('click', openMenu);
el.resume.addEventListener('click', closeMenu);
el.minimapBtn.addEventListener('click', toggleMinimap);
el.quit.addEventListener('click', quitToTitle);
el.reconnectQuit.addEventListener('click', quitToTitle);

// 상자 창과 고르는 창의 키 (되풀이 입력도 여기서 막아야 해서 아래의 단축키보다 먼저 본다)
window.addEventListener('keydown', (e) => {
  if (phase !== 'playing' || menuOpen || reconnecting || ending || settingsScreen.isOpen) return;
  if (chest.key(e) || el.levelup.classList.contains('hidden')) return;
  offerKeydown(e);
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.repeat) return;
  // 다시 연결하는 동안에는 단축키를 받지 않는다 (뒤 화면을 건드리지 않는다)
  if (reconnecting) return;
  // 설정이 열려 있으면 그 안의 키만 (Esc 로 닫는 것은 settings-screen.ts 가 먼저 받는다. 초점이 창 밖에 있을 때만 여기까지 온다)
  if (settingsScreen.isOpen) {
    if (e.code === 'Escape') {
      e.preventDefault();
      settingsScreen.close();
    }
    return;
  }
  // 새 소식이 열려 있으면 Esc 는 그것만 닫는다
  if (notes.isOpen) {
    if (e.code === 'Escape') {
      e.preventDefault();
      notes.close();
    }
    return;
  }
  // 도감도 같다
  if (codexScreen.isOpen) {
    if (e.code === 'Escape') {
      e.preventDefault();
      codexScreen.close();
    }
    return;
  }
  // 업적도 같다
  if (achvScreen.isOpen) {
    if (e.code === 'Escape') {
      e.preventDefault();
      achvScreen.close();
    }
    return;
  }
  // 순위표가 열려 있으면 Esc 는 순위표만 닫는다 (메뉴/게임 단축키는 건드리지 않는다)
  if (board.isOpen) {
    if (e.code === 'Escape') {
      e.preventDefault();
      board.close();
    }
    return;
  }
  // Ctrl+P(인쇄), Cmd+M(창 내리기) 같은 브라우저의 단축키는 게임의 키가 아니다
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (phase !== 'playing') return;
    e.preventDefault();
    if (menuOpen) closeMenu();
    else openMenu();
  } else if (e.code === 'KeyM' && phase === 'playing') {
    toggleMinimap();
  }
});

/** 화면으로 돌아왔거나 네트워크가 돌아왔다: 연결이 살아 있는지 바로 확인하고, 다시 붙는 중이었으면 바로 시도한다 */
function onBack(): void {
  if (document.hidden) return;
  takeStored(store.get(ACHIEVEMENTS_KEY), store.get(CODEX_KEY));
  if (phase === 'title') savedPage.back();
  if (reconnecting) {
    // 화면을 떠나 있던 시간은 "애쓴 시간"으로 세지 않는다
    retrySince = performance.now();
    retryDelay = 500;
    void tryResume();
  } else {
    net.poke();
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    backAt = performance.now();
    return onBack();
  }
  saveSeat();
  if (phase !== 'playing') return;
  // 화면을 떠나면(전화, 앱 전환 등) 캐릭터를 세운다. 화면이 가려진 동안에는 입력을 보낼 수 없어서,
  // 그대로 두면 누르고 있던 방향으로 계속 달린다
  input.reset();
  sendMove(0, 0, performance.now());
  // 솔로에서는 알아서 멈춘다
  if (mode === 'solo') openMenu();
});
// 뒤로 가기 캐시에서 되살아난 페이지: 연결은 이미 끊겨 있다
window.addEventListener('pageshow', (e) => {
  if (e.persisted) onBack();
});
window.addEventListener('pagehide', saveSeat);
window.addEventListener('online', onBack);

el.name.value = ownName(store.get('name'));

// 버전 표기와 새 소식. 이 버전을 처음 보는 브라우저에는 한 번 자동으로 띄우고, 같은 버전으로 다시 오면 띄우지 않는다.
// "봤다"는 표시를 먼저 남기고 띄운다: 저장할 수 없는 브라우저(사생활 보호 모드 등)에서 올 때마다 뜨는 일이 없게.
el.version.textContent = `v${APP_VERSION}`;
el.version.setAttribute('aria-label', `버전 ${APP_VERSION} · 새 소식 보기`);
el.version.addEventListener('click', () => notes.open(RELEASES.slice(0, 3)));

// 초대 링크(?room=CODE)로 들어온 경우: 코드를 채워 두고 닉네임만 넣으면 되게 한다.
// 읽은 뒤에는 주소에서 room 만 지운다. 남겨 두면 새로고침할 때마다 "초대 링크로 새로 들어왔다"고 보고, 이 탭에서 하던 다른 판을 버린다.
const link = takeInvite(location.href);
if (link) {
  try {
    history.replaceState(history.state, '', link.rest);
  } catch {
    /* 주소를 바꿀 수 없는 환경: 새로고침하면 다시 초대 링크로 본다 (예전과 같다) */
  }
}
const invited = normalizeRoomCode(link?.room);
// 아직 참가하지 않은 초대 코드는 이 탭에 남겨 둔다: 주소에서 지웠으니, 참가하기 전에 새로고침하거나
// 휴대폰이 탭을 다시 불러와도(다른 앱에 다녀오는 사이 등) 코드가 남게. 방에 들어가면 지운다 (welcome)
if (invited) tab.set(INVITE_STORE, invited);
const pendingInvite = invited ?? normalizeRoomCode(tab.get(INVITE_STORE));
if (pendingInvite) {
  el.code.value = pendingInvite;
  paintInvited({ solo: el.solo, join: el.join }, pendingInvite);
  setStatus(`초대받은 방 ${pendingInvite} · 닉네임은 비워도 돼요`, true);
}
// 처음 온 사람에게는 고친 것의 목록을 띄우지 않고, 초대받은 사람에게는 다음에 올 때 띄운다 (first-visit.ts)
const unseen = unseenReleases(store.get('seenVersion'));
const news = newsOnVisit({ seen: store.get('seenVersion'), fresh: progress.a.size === 0 && codex.u.size === 0 && codex.e.size === 0, invited: pendingInvite !== null, unseen: unseen.length });
if ((news === 'open' || news === 'mark') && store.set('seenVersion', APP_VERSION) && news === 'open') notes.open(unseen);

// 새로고침했거나 휴대폰 브라우저가 탭을 다시 불러온 경우: 하던 자리가 남아 있으면 이어서 한다.
// 다른 방의 초대 링크로 들어온 것이면 그 방이 먼저다. 새 버전의 새 소식이 떠 있으면(= 서버가 새로 시작됐다) 시도하지 않는다.
const saved = loadSeat();
if (saved && !notes.isOpen && (!invited || invited === saved.code)) {
  seat = saved;
  mode = saved.mode;
  roomCode = saved.code;
  setPhase('connecting');
  beginReconnect();
} else {
  forgetSeat();
}

// 입력 전송: 값이 바뀌었을 때 + 최대 20Hz (서버 레이트리밋보다 충분히 낮게). 1초에 한 번은 변화가 없어도 보낸다(연결 유지).
let lastSent = { dx: 0, dy: 0, at: 0 };
/** 입력을 보내고, 보냈으면 내 캐릭터 예측에도 알린다 (화면이 보낸 입력과 똑같이 움직이도록) */
function sendMove(dx: number, dy: number, now: number): void {
  const seq = net.sendInput(dx, dy);
  if (!seq) return;
  lastSent = { dx, dy, at: now };
  renderer.predictor.onSent(seq, dx, dy);
}

/** 지금 내 캐릭터가 입력대로 움직일 수 있는지 (서버가 내 캐릭터를 움직이고 있는 상태인지) */
function canMove(now: number): boolean {
  const newest = renderer.timeline.newest;
  if (phase !== 'playing' || !newest || !newest.me.alive) return false;
  // 선택지를 고르는 동안, 혼자 하는 판에서 메뉴를 열어 둔 동안에는 서버가 내 캐릭터를 세워 둔다
  if (!el.levelup.classList.contains('hidden') || (mode === 'solo' && menuOpen) || chest.isOpen || chest.waiting || ending) return false;
  return !newest.paused || now < resumeUntil;
}

function pumpInput(now: number): void {
  if (phase !== 'playing') return;
  // 메뉴가 열려 있는 동안에는 캐릭터를 움직이지 않는다
  const dx = menuOpen ? 0 : Math.round(input.dx * 100) / 100;
  const dy = menuOpen ? 0 : Math.round(input.dy * 100) / 100;
  const changed = dx !== lastSent.dx || dy !== lastSent.dy;
  if ((changed && now - lastSent.at >= 50) || now - lastSent.at >= 1000) {
    // 통신이 막혀 있는 동안에는 보내지지 않는다. 그때는 다음 프레임에 최신 값으로 다시 시도한다
    sendMove(dx, dy, now);
  }
}

/**
 * 화면 가장자리 아이템 표시가 피해 갈 HUD 자리를 잰다 (CSS 픽셀).
 * 글자(시간·체력)가 바뀔 때마다 재면 브라우저가 레이아웃을 자주 다시 계산하므로 0.25초에 한 번만 잰다
 * (화면 크기가 바뀌면 바로). 숨겨진 것(display: none)은 크기가 0 이라 빠진다.
 */
let hudMeasuredAt = -Infinity;
window.addEventListener('resize', () => (hudMeasuredAt = -Infinity));
function measureHud(now: number): void {
  if (now - hudMeasuredAt < 250) return;
  hudMeasuredAt = now;
  const boxes: Box[] = [];
  const brief: Box[] = [];
  const add = (node: Element, to = boxes): void => {
    const r = node.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) to.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
  };
  for (const node of el.hud.children) {
    // 장비 목록은 묶음마다 잰다 (목록 칸은 화면 폭만큼 넓지만 실제로 차지하는 것은 아이콘들뿐이다)
    if (node === el.loadout) for (const group of node.children) add(group);
    else add(node);
  }
  // 보스 막대는 HUD 밖에 있지만(#stage-fx) 보스가 사는 동안 늘 떠 있다
  add($('boss-bar'));
  for (const node of [el.bossCard, el.banner, $('chest-strip'), $('finale-count')]) add(node, brief);
  // 표시가 들어갈 영역 = HUD 의 안쪽 (노치와 바깥 여백을 뺀 자리. HUD 요소들과 같은 여백)
  const hr = el.hud.getBoundingClientRect();
  const cs = getComputedStyle(el.hud);
  const bounds: Box = {
    x0: hr.left + parseFloat(cs.paddingLeft),
    y0: hr.top + parseFloat(cs.paddingTop),
    x1: hr.right - parseFloat(cs.paddingRight),
    y1: hr.bottom - parseFloat(cs.paddingBottom),
  };
  renderer.setHud(bounds.x1 > bounds.x0 && bounds.y1 > bounds.y0 ? bounds : null, boxes, brief);
}

let last = performance.now();
function frame(now: number): void {
  const real = Math.min(1, (now - last) / 1000);
  const dt = Math.min(0.1, real);
  last = now;
  // 멈췄다가 다시 움직이기 시작한 순간에는 입력을 새로 보낸다 (예측이 그 입력부터 다시 센다)
  if (renderer.predictor.advance(real, canMove(now))) lastSent.at = 0;
  pumpInput(now);
  if (phase === 'playing' || phase === 'over') measureHud(now);
  stepGuide(real);
  renderer.draw(now, dt, real);
  // 메뉴나 선택창, 상자 창이 열려 있으면 음악을 줄인다
  const covered = menuOpen || !el.levelup.classList.contains('hidden') || chest.isOpen;
  sound.duck(covered);
  if (minimapOn && phase === 'playing' && renderer.sample) {
    const curr = renderer.sample.curr;
    minimap.draw(curr, renderer.viewSize, now, [...tickets.marks(curr), ...raises.marks(curr)]);
  }
  // 끝나는 장면이 도는 동안에는 이름표·막대·숫자를 그리지 않는다 (장면의 띠와 겹치지 않게)
  if (phase === 'playing' && !ending) {
    // 메뉴를 열어 두었거나 연결이 끊겨 있으면 서버도 상자의 시간을 세지 않는다: 릴도 멈춰 둔다
    chest.frame(now, menuOpen || pausedSince > 0);
    bossCard.frame(now, covered);
    finaleView.frame(now);
  }
  if (phase === 'playing' && mode === 'solo' && covered) toastsHeldUntil = now + TOAST_BACK_MS;
  holdToasts(phase === 'playing' && now < toastsHeldUntil);
  if (ending?.scene.frame(now, dt)) finishEnding();
  if (!el.levelup.classList.contains('hidden')) {
    // 누름을 받기 시작하면 카드를 밝힌다
    if (now >= offersReadyAt) el.levelup.classList.remove('levelup--guard');
    const left = pausedSince > 0 ? offerDeadline - pausedSince : offerDeadline - now;
    // 시간이 끝나면 서버가 첫 번째 것을 대신 고르고 게임을 이어 간다. 선택창을 남겨 두면 화면과 조작을 가린다.
    if (left <= 0) hideLevelup();
    else el.offerTimer.textContent = `(${Math.ceil(left / 1000)}s)`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
