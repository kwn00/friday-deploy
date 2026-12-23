"""
픽셀 글꼴을 굽는다: 갈무리11 (https://galmuri.quiple.dev, SIL OFL 1.1) 에서 게임에 쓰는 글자만 남긴다.

구운 파일을 저장소에 함께 둔다: 빌드할 때 돌지 않고, 파이썬도 필요 없다. 게임 문구에 새 글자가 생겨
src/font.test.ts 가 빠진 글자를 알려 줄 때만 다시 돌린다 (저장소 맨 위에서):

  python3 -m venv /tmp/font && /tmp/font/bin/pip install fonttools==4.69.1 brotli==1.2.1
  npm pack galmuri@2.40.3 --pack-destination /tmp/font && tar xzf /tmp/font/galmuri-2.40.3.tgz -C /tmp/font
  npx tsx apps/client/tools/game-text.ts > /tmp/font/chars.txt
  /tmp/font/bin/python apps/client/tools/subset-font.py /tmp/font/package/dist /tmp/font/chars.txt

만드는 것 (같은 입력이면 언제나 같은 파일이다)
  apps/client/src/fonts/friday-pixel.woff2       보통체: KS X 1001 의 한글 2,350자와 낱자(ㅋ), 게임 글자 (닉네임도 거의 다 여기서 나온다)
  apps/client/src/fonts/friday-pixel-bold.woff2  굵은체: 게임 글자만 (로고와 창 제목에만 쓴다)
  apps/client/public/fonts/OFL.txt               라이선스 전문. 화면과 함께 나간다 (/fonts/OFL.txt)

이름을 바꾸는 까닭: 자른 글꼴은 고친 글꼴이고, 꾸러미의 galmuri.css 가 "Galmuri" 를 예약된 글꼴 이름으로 적었다 (OFL 3항).
"""
import sys
import unicodedata
from pathlib import Path

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

FAMILY = 'Friday Pixel'
CLIENT = Path(__file__).resolve().parent.parent
PIXEL = 100  # 글꼴의 한 픽셀 (1em = 1200 = 12픽셀)

# 갈무리에 없는 글자: 닫기(✕)와 이룬 업적(✓). 맨 아랫줄이 글자의 밑줄에서 bottom 픽셀 위
EXTRA = {
    '✕': (1, ['#.......#', '.#.....#.', '..#...#..', '...#.#...', '....#....', '...#.#...', '..#...#..', '.#.....#.', '#.......#']),
    '✓': (1, ['........#', '.......#.', '......#..', '#....#...', '.#..#....', '..##.....', '...#.....']),
}
EXTRA_BOLD = {
    '✕': (1, ['##.....##', '###...###', '.###.###.', '..#####..', '...###...', '..#####..', '.###.###.', '###...###', '##.....##']),
    '✓': (1, ['.......##', '......###', '.....###.', '##..###..', '######...', '.####....', '..##.....']),
}


def ksx1001(*rows):
    """KS X 1001 의 줄(구)들. 4: 한글 낱자, 16~40: 한글 2,350자"""
    out = set()
    for row in rows:
        for cell in range(1, 95):
            try:
                out.add(bytes([0xA0 + row, 0xA0 + cell]).decode('euc-kr'))
            except UnicodeDecodeError:
                pass
    return out


ASCII = {chr(c) for c in range(0x20, 0x7F)}


def draw(font, char, bottom, rows):
    """점으로 적은 글자를 글꼴에 더한다 (가로로 이어진 점은 네모 하나로)"""
    pen = TTGlyphPen(None)
    for i, row in enumerate(rows):
        y = (bottom + len(rows) - 1 - i) * PIXEL
        x = 0
        while x < len(row):
            end = x
            while end < len(row) and row[end] == '#':
                end += 1
            if end > x:
                a, b = (x + 1) * PIXEL, (end + 1) * PIXEL
                for k, p in enumerate([(a, y), (a, y + PIXEL), (b, y + PIXEL), (b, y)]):
                    pen.lineTo(p) if k else pen.moveTo(p)
                pen.closePath()
            x = end + 1
    add(font, char, pen.glyph(), (len(rows[0]) + 2) * PIXEL)


def add(font, char, glyph, width):
    name = f'uni{ord(char):04X}'
    font.setGlyphOrder([*font.getGlyphOrder(), name])
    glyph.recalcBounds(font['glyf'])
    font['glyf'][name] = glyph
    font['hmtx'][name] = (width, glyph.xMin)
    for t in font['cmap'].tables:
        if t.isUnicode():
            t.cmap[ord(char)] = name


def bake(source, chars, extra, style, out, spare=None):
    font = TTFont(source, recalcTimestamp=False)
    font['head'].macStyle = 1 if style == 'Bold' else 0
    font['glyf'].glyphs  # 글자를 더하기 전에 모두 읽어 둔다
    for char, (bottom, rows) in extra.items():
        draw(font, char, bottom, rows)
    cmap = font.getBestCmap()
    # 굵은체에 없는 글자(↻ 등)는 보통체의 것을 그대로 쓴다: 제목 한가운데에 다른 글꼴이 섞이지 않게
    if spare:
        other = spare.getBestCmap()
        for c in sorted(chars):
            if ord(c) not in cmap and ord(c) in other:
                add(font, c, spare['glyf'][other[ord(c)]], spare['hmtx'][other[ord(c)]][0])
        cmap = font.getBestCmap()
    # 닉네임의 낱자(ㅋㅋ)는 서버가 NFKC 로 고쳐 첫소리 낱자가 된다: 같은 그림을 쓴다.
    # 가운뎃소리와 끝소리는 두지 않는다: 셋이 다 있으면 글꼴에 없는 글자(뷁)를 브라우저가 낱자로 풀어 쓴다 (ㅂㅞㄺ)
    for c in chars & ksx1001(4):
        joined = unicodedata.normalize('NFKC', c)
        if '\u1100' <= joined <= '\u1112' and ord(c) in cmap:
            for t in font['cmap'].tables:
                if t.isUnicode():
                    t.cmap[ord(joined)] = cmap[ord(c)]
            chars = chars | {joined}

    options = Options()
    options.layout_features = ['kern', 'tnum']  # tnum: 시간과 처치 수가 바뀔 때 글자가 좌우로 떨리지 않게
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 13, 14]
    options.recalc_timestamp = False
    options.flavor = 'woff2'
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=[ord(c) for c in chars])
    subsetter.subset(font)

    name = font['name']
    postscript = f'{FAMILY.replace(" ", "")}-{style}'
    for i, text in {
        1: FAMILY,
        2: style,
        3: f'{postscript};from Galmuri11 2.40.3',
        4: f'{FAMILY} {style}',
        6: postscript,
        10: 'A subset of Galmuri11 2.40.3 with two glyphs added, made for the web game FRIDAY DEPLOY.',
    }.items():
        name.setName(text, i, 3, 1, 0x409)
    font.flavor = 'woff2'
    font.save(out)
    lost = sorted(c for c in chars if ord(c) not in font.getBestCmap() and c in GAME)
    print(f'{out.relative_to(CLIENT)}: {len(font.getBestCmap())}자, {out.stat().st_size:,}바이트' + (f', 갈무리에 없는 글자 {" ".join(lost)}' if lost else ''))


dist = Path(sys.argv[1])
GAME = set(Path(sys.argv[2]).read_text('utf8'))
fonts = CLIENT / 'src/fonts'
bake(dist / 'Galmuri11.woff2', ASCII | GAME | ksx1001(4, *range(16, 41)), EXTRA, 'Regular', fonts / 'friday-pixel.woff2')
bake(dist / 'Galmuri11-Bold.woff2', ASCII | GAME, EXTRA_BOLD, 'Bold', fonts / 'friday-pixel-bold.woff2', TTFont(dist / 'Galmuri11.woff2'))

(CLIENT / 'public/fonts/OFL.txt').write_text(
    'Friday Pixel 은 갈무리11 2.40.3 (https://galmuri.quiple.dev) 에서 게임에 쓰는 글자만 남기고, 두 글자(✓ ✕)를 더하고, 이름을 바꾼 글꼴입니다.\n'
    '원래 글꼴과 같은 라이선스를 따릅니다.\n\n'
    'Friday Pixel is a modified version of Galmuri11 2.40.3: subset, two glyphs added, renamed.\n'
    'The original lists "Galmuri" as a Reserved Font Name in its galmuri.css.\n\n'
    + (dist / 'LICENSE.txt').read_text('utf8'),
    'utf8',
)
