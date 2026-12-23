/** 게임 이름은 여기 한 곳에서만 관리한다. */
export const GAME_TITLE = 'FRIDAY DEPLOY';
export const GAME_TAGLINE = '금요일 저녁 배포에서 살아남기';

/**
 * 14 (0.4.0 에서 한 번): 새 영역·투사체 종류(물결 wave, 감시 새 watch), 시작 무기(hello.starter, 대기실의 starter 메시지, roster 의 start)
 * 15 (0.5.0): 야근 수당 (스냅샷의 me.overtimePay, refill 의 overtimePay), 순위표에 오르지 못한 까닭 notBest
 * 16 (0.6.0): 진화한 무기 일곱을 무기 뒤에 붙여 패시브의 통신 번호가 밀렸다 (스냅샷 형식 11)
 * 17 (0.7.0): 화면의 피해 숫자 (맞은 적의 피해·치명타, 쓰러진 적 목록 k), 진화한 무기의 투사체·영역 표시 (스냅샷 형식 12)
 * 18 (0.8.0): 스테이지 (hello.stage, 대기실의 stage 메시지, roster 의 stage), 스테이지별 순위표, 새 적 아홉 (적 번호를 뒤에 붙였다)
 * 19 (0.9.0): 캐릭터 (hello.char, 대기실의 char 메시지, roster 의 char)
 * 20 (1.1.0): 스냅샷은 앞 장과 달라진 것만 보낸다 (스냅샷 형식 13), 진화한 무기 다섯을 무기 뒤에 붙여 패시브의 통신 번호가 밀렸다
 * 21 (1.2.0): 적의 예고 공격(스냅샷의 d), 고른 결정(me.adr), 쓰러진 동료 살리기의 게이지(p 줄의 맨 뒤) (스냅샷 형식 14).
 *   새 메시지 adr·ticket(서버)과 opened(화면. chest 가 실어 준 상자 번호를 돌려보낸다), 판 끝(over)의 won·report. 적 셋과 필드 아이템 '원인'을 목록 뒤에 붙였다
 */
export const PROTOCOL_VERSION = 21;

export const TICK_RATE = 20; // 서버 시뮬레이션 Hz
export const DT = 1 / TICK_RATE;
/**
 * 화면에 보내는 판의 시간(0.1초 단위). 반올림하지 않고 내린다: 29:59.95 를 30:00 이라고 하면, 화면이 버그가 치워지기 한 장면 전에
 * 30:00 의 일(배포 성공, 알림)을 하고, 이긴 판의 마지막 장면에도 못 이긴 판의 알림이 뜬다. 스냅샷을 푸는 쪽(codec.ts)도 같은 것을 쓴다
 */
export const shownTime = (time: number): number => Math.floor(time * 10 + 1e-6) / 10;

export const MAX_PLAYERS_PER_ROOM = 4;
export const NAME_MAX_LEN = 12;

/** 페어 방 코드. 헷갈리는 글자(I, O, 0, 1)를 뺀 32자 × 6자리 = 약 10억 가지 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LEN = 6;

/**
 * 리더보드 시즌 = 게임 버전(x.y.z)의 메이저(x). 순위표와 아이템 통계를 시즌별로 나눈다.
 * 서로 다른 규칙에서 나온 기록이 한 순위표에 섞이지 않게 하기 위한 것이다.
 * 시즌을 바꾸는 것은 메이저 버전을 올리는 것이고, 그러면 지난 시즌 기록은 기본 순위표에서 빠진다 (지우지는 않는다).
 * 사용자가 분명하게 승인했을 때만 바꾼다 (CLAUDE.md). 버전과 어긋나지 않는지 releases.test.ts 가 확인한다.
 * 1.0.0 에서 시즌 1 로 바꿨다 (사용자 승인). 시즌 0 기록은 DB 에 그대로 있고 순위표의 "시즌 0" 버튼으로 본다.
 */
export const LEADERBOARD_SEASON = 1;
/** 순위표에 보여주는 기록 수 */
export const LEADERBOARD_SIZE = 50;
/** 이보다 짧게 끝난 판은 기록하지 않는다 (시작하자마자 끝난 판으로 순위표가 채워지지 않게) */
export const LEADERBOARD_MIN_SECONDS = 30;

/** 솔로 일시정지 한 번의 최대 길이(초). 넘으면 서버가 자동으로 재개한다. */
export const MAX_PAUSE_SECONDS = 600;

/**
 * 연결이 끊긴 사람의 자리를 지켜 두는 시간(초). 이 안에 돌아오면 하던 그대로 이어서 한다.
 * 혼자 하는 판은 월드를 멈춰 두므로 일시정지가 끝날 때까지(최대 MAX_PAUSE_SECONDS) 더 기다린다.
 */
export const SEAT_HOLD_SECONDS = 120;
/**
 * 클라이언트가 연결이 살아 있는지 확인하려고 ping 을 보내는 간격(ms).
 * 서버는 이보다 넉넉한 시간(STALL) 동안 아무것도 오지 않으면 그 연결이 멈춘 것으로 본다.
 */
export const PING_INTERVAL_MS = 2000;

/** 서버가 각 플레이어에게 보내주는 관심 영역 반경 (그 밖의 정보는 아예 전송하지 않는다) */
export const VIEW_RADIUS = 420;
/**
 * 일반 적과 경험치는 이 반경 안의 것만 보낸다 (화면의 가장 먼 모서리 296px 바로 바깥까지). 적은 300 마리,
 * 경험치는 400 개까지 쌓이므로 전송량을 줄이려고 미니맵용 넓은 반경(VIEW_RADIUS)은 보스와 회복 아이템 등에만 쓴다.
 */
export const ENEMY_VIEW_RADIUS = 304;

export const PLAYER_RADIUS = 6;
export const PLAYER_BASE_SPEED = 70;
export const PLAYER_BASE_HP = 100;
/** 경험치를 줍는 기본 반경. 0.5.0 에서 36 → 44 (멀리 떨어진 경험치를 일일이 밟지 않아도 되게) */
export const PLAYER_BASE_PICKUP = 44;

/**
 * 판을 막 시작한 뒤 OPENING_TIME 초 동안은 적의 최소 수와 나오는 빈도를 OPENING_START 배에서 1배까지 천천히 올린다.
 * 0.4.0 에서는 시작하자마자 버그 12마리가 한꺼번에 나와 6초쯤 둘러쌌다 (처음 하는 사람이 움직이는 법을 익힐 틈이 없었다)
 */
export const OPENING_TIME = 30;
export const OPENING_START = 0.35;

/**
 * 야근 수당: 강화를 모두 마친 뒤(올릴 것이 없을 때) 레벨업할 때마다 모든 무기의 피해량이 OVERTIME_PAY_MIGHT 씩 오른다 (OVERTIME_PAY_MAX 번까지).
 * 0.4.0 까지는 체력만 채워서, 체력이 가득이면 레벨업해도 아무 일이 없었다. 체력은 지금도 함께 가득 채운다
 */
export const OVERTIME_PAY_MIGHT = 0.02;
export const OVERTIME_PAY_MAX = 25;

/**
 * 스프린트: 쉬지 않고 걸은 만큼 한 번 벨 때 더해지는 고정 피해의 상한 (단계 × 이 값).
 * 기본 속도로 1초 걸을 때 +1 이다 (combat.ts 의 sprint). 메뉴의 가진 아이템 목록도 이 값을 쓴다
 */
export const SPRINT_BONUS_PER_LEVEL = 5;
/**
 * 해커톤(1.1.0, 스프린트의 진화)의 걸은 만큼 더해지는 피해: 기본 속도로 1초 걸을 때 +HACKATHON_BONUS_RATE, 상한은 HACKATHON_BONUS_MAX.
 * 스프린트에서 걸어 온 시간은 진화해도 그대로 이어진다 (sim.ts 의 moveTime)
 */
export const HACKATHON_BONUS_RATE = 2;
export const HACKATHON_BONUS_MAX = 60;
/** 해커톤이 한 줄 베는 폭(px. 스프린트는 10). 서버 판정과 화면 그림이 같이 쓴다 */
export const HACKATHON_WIDTH = 14;

/**
 * 방해 금지 모드(1.1.0, 방화벽의 진화): 버그를 한 번 태울 때마다 DND_HEAL_PER_BURN 씩 모아, 1초에 DND_HEAL_PER_SECOND 까지만 체력으로 준다.
 * 상한이 없으면 버그가 많을수록 많이 차서, 둘러싸일수록 안 죽는 무기가 된다. 상한은 워라밸 3단계와 같다
 */
export const DND_HEAL_PER_BURN = 0.1;
export const DND_HEAL_PER_SECOND = 1.5;

/**
 * 잔디 심기(1.1.0, 커밋 히스토리의 진화): 심은 잔디는 GRASS_STAGE_SECONDS 마다 한 단계 진해지고(GRASS_STAGES 단계까지),
 * 한 단계마다 피해가 처음 피해의 GRASS_GROWTH 배씩 더해진다. 화면(render.ts)도 같은 값으로 진하기를 정한다
 */
export const GRASS_STAGES = 4;
export const GRASS_STAGE_SECONDS = 0.6;
export const GRASS_GROWTH = 0.3;
/** 잔디 한 칸의 간격: 판정 반경의 배수. 판정하는 원이 옆 칸과 조금 겹쳐 버그가 칸 사이로 빠져나가지 않는다 (화면의 네모는 칸보다 조금 작다) */
export const GRASS_CELL = 1.7;

/** 코드 프리즈 광선의 폭(px). 서버 판정(combat.ts)과 화면 그림(render.ts)이 같이 쓴다 */
export const FREEZE_BEAM_WIDTH = 16;

/**
 * 관전(페어 방에서 쓰러졌거나, 관전으로 합류한 경우): 입력으로 시점만 움직인다. 월드에는 아무 영향이 없다.
 * 살아 있는 캐릭터(최고 105px/s)보다 빨라서 동료를 따라다닐 수 있다.
 */
export const SPECTATOR_SPEED = 160;
/** 관전 시점은 가장 가까운 살아 있는 동료에게서 이 거리보다 멀어질 수 없다 (길을 잃지 않게, 먼 곳을 정찰하는 용도로 쓰지 못하게) */
export const SPECTATOR_LEASH = 360;
/** 그 거리를 넘었을 때(동료가 멀리서 쓰러진 경우 등) 시점을 끌어오는 속도 (px/s). 한 번에 튀지 않고 빠르게 미끄러져 온다 */
export const SPECTATOR_PULL = 900;

/**
 * 경험치(커밋)는 획득 범위 안에 들어오면 그 플레이어에게 끌려가고, 닿으면 획득된다.
 * 처음 속도는 가장 빠른 플레이어(아이스 아메리카노 5단계 = 105px/s)보다 빨라서, 한번 끌리기 시작하면 달아나도 반드시 따라잡는다.
 */
export const GEM_PULL_SPEED = 120;
/** 끌려오는 동안의 가속 (px/s²): 처음엔 천천히, 가까워질수록 빨려 들어오는 느낌 */
export const GEM_PULL_ACCEL = 900;
export const GEM_PULL_MAX = 360;
/** 이 거리 안에 들어오면 닿은 것으로 본다 (px) */
export const GEM_CONTACT = 6;

/** 레벨업 선택지 수 (배포 기도로 가끔 하나 더) */
export const OFFER_COUNT = 3;
/** 레벨업 선택 제한 시간(초). 넘기면 서버가 첫 번째 선택지를 자동 선택한다. 새로고침하면 다시 이 시간부터 센다 */
export const OFFER_TIMEOUT = 20;
/**
 * 한 판을 시작할 때 레벨업 선택지를 새로고침할 수 있는 횟수 (사람마다. 레벨업마다가 아니라 한 판 전체에서).
 * 배포 기도를 고를 때마다(단계마다) 하나씩 더 생긴다 (sim.ts 의 levelUp. 한 판의 최대는 sim.ts 의 MAX_REROLLS).
 * 새로고침하면 지금 보이는 카드를 빼고 같은 규칙으로 다시 뽑는다 (sim.ts 의 rerollOffers)
 */
export const OFFER_REROLLS = 3;

/**
 * 적 수의 상한 (뱀서): 살아 있는 적이 300 이상이면 주기적인 스폰을 멈추고, 보스·이벤트는 500 까지만 나온다.
 * 사람 수와 상관없이 같다 (무료 서버의 CPU). 함께 하면 웨이브의 최소 수와 한 번에 나오는 수만 늘어난다.
 */
export const MAX_ENEMIES_REGULAR = 300;
export const MAX_ENEMIES_ALL = 500;
/** 땅에 있을 수 있는 경험치 수 (뱀서 400). 넘으면 새 경험치는 빨간 경험치 하나에 모인다 */
export const MAX_GEMS = 400;
/** 땅에 남아 있을 수 있는 보물상자 수 (넘으면 가장 오래된 것이 사라진다) */
export const MAX_CHESTS = 20;
/** 한 대 맞은 뒤, 레벨업을 고른 뒤, 상자를 연 뒤 무적인 시간(초) (뱀서 Invulnerability Time 240ms) */
export const INVULN_SECONDS = 0.24;
/**
 * 처음 EARLY_TIME 초 동안은 맞은 뒤의 무적이 EARLY_INVULN 초로 길다 (1.2.0. hazards.ts 의 hitInvuln).
 * 처음 온 사람은 버그 떼에 닿은 채로 0.24초마다 맞다가 까닭을 모르고 쓰러졌다
 */
export const EARLY_TIME = 180;
export const EARLY_INVULN = 0.5;
/** 레벨업·결정을 고른 뒤 무적인 시간(초) (1.2.0. hazards.ts 의 pickInvuln). 창을 닫자마자 예고해 둔 공격이 터지지 않게 */
export const PICK_INVULN_SECONDS = 0.6;
/** 못 이긴 판: 30:00 에 적이 모두 사라진 뒤 월요일 아침이 오기까지의 시간(초) (1.2.0. sim.ts 의 spawnEnemies) */
export const MONDAY_GRACE = 6;
/**
 * 혼자 하는 판에서 보물상자를 열면 이만큼(초) 월드가 멈춰 상자 창을 보여 준다 (1.2.0. sim.ts 의 openChest, Player.opening).
 * 화면이 다 봤다고 알리면(opened) 바로, 알리지 않아도 이 시간이 지나면 저절로 이어진다
 */
export const CHEST_OPENING_SECONDS = 6;
/** 투사체·소환물(고양이) 수의 상한. 넘으면 새로 쏘지 않는다 (서버 CPU 와 전송량을 묶어 둔다) */
export const MAX_SHOTS = 320;
/** 피해를 주는 바닥 영역(웅덩이, 발자국) 수의 상한 */
export const MAX_ZONES = 200;
/** 보이기만 하는 짧은 영역(베기, 번개, 폭발 등) 수의 상한. 피해는 생길 때 이미 줬다 */
export const MAX_FLASHES = 200;

/**
 * 회복 아이템(야근 피자): 처치 시 낮은 확률로 떨어지고, 한 번 떨어지면 한동안 다시 떨어지지 않는다.
 * 수치는 봇 실험으로 골랐다: 원을 그리며 걷기만 하는 봇의 생존 시간 중앙값이 138초 → 190초로 늘어나는 정도.
 * (처음 시도한 5% / 14초 / 25% 는 764초가 되어 게임이 너무 쉬워졌다)
 */
export const HEAL_DROP_CHANCE = 0.03;
export const HEAL_DROP_COOLDOWN = 25;
export const MAX_HEALS = 4;

/**
 * 필드 아이템: 적을 잡지 않아도 시간에 따라 맵에 저절로 놓이는 아이템 (종류와 비중은 content.ts 의 FIELD_ITEMS).
 * 아주 조금만 나온다: 평균 FIELD_ITEM_INTERVAL 초에 하나.
 * 처음에는 75초로 잡았는데, 봇으로 재 보니 아이템을 찾아다니는 플레이의 생존 시간이 중앙값 +27%(상위 25% 는 +47%)
 * 늘어서 110초로 늦췄다 (같은 측정에서 약 +8%). 간격을 줄이려면 다시 재 볼 것.
 */
export const FIELD_ITEM_INTERVAL = 110;
/** 실제 간격은 평균의 (1 - 이 값) ~ (1 + 이 값) 배 사이에서 무작위 (언제 나올지 맞힐 수 없게) */
export const FIELD_ITEM_JITTER = 0.4;
/** 맵에 동시에 있을 수 있는 개수. 가득 차 있으면 그 차례는 건너뛴다 */
export const MAX_FIELD_ITEMS = 3;
/** 줍지 않으면 사라지기까지의 시간(초) */
export const FIELD_ITEM_TTL = 90;
/** 사라지기 전 이 시간(초) 동안은 곧 사라진다는 표시가 붙는다 (화면에서 깜빡인다) */
export const FIELD_ITEM_FADE = 10;
/** 살아 있는 플레이어 한 명에게서 이 거리 범위에 놓인다 (화면 밖. 기본 속도로 걸어서 7~11초) */
export const FIELD_ITEM_MIN_DIST = 500;
export const FIELD_ITEM_MAX_DIST = 800;

/**
 * 자석: 주우면 맵의 경험치가 거리와 상관없이 모두 주운 사람에게 끌려온다 (뱀서 Vacuum).
 * 다른 필드 아이템(피자·LGTM·백업)과 따로 센다: 평균 MAGNET_INTERVAL 초에 하나 (간격은 FIELD_ITEM_JITTER 만큼 흔들린다).
 * 놓이는 거리와 수명은 다른 필드 아이템과 같다. 다른 아이템의 수(MAX_FIELD_ITEMS)에 세지 않아서, 자석 때문에 피자·LGTM 이 줄지 않는다
 */
export const MAGNET_INTERVAL = 180;
/** 맵에 동시에 있을 수 있는 자석 수. 이미 있으면 그 차례는 건너뛴다 */
export const MAX_MAGNETS = 1;

/** 부활(백업): 한 번에 가질 수 있는 개수 */
export const MAX_REVIVES = 1;
/** 되살아날 때의 체력 (최대 체력 대비) */
export const REVIVE_HP_FRACTION = 0.5;
/** 되살아난 직후 피해를 받지 않는 시간(초) */
export const REVIVE_SHIELD_SECONDS = 2;
/** 되살아나는 순간 이 반경 안의 적을 반경 밖으로 밀어낸다 (둘러싸인 채 바로 다시 쓰러지지 않게) */
export const REVIVE_BLAST_RADIUS = 90;
