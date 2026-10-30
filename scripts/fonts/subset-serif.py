"""Build the site's heading typeface: Noto Serif SC SemiBold, cut down to the
characters the site and the studio actually write.

    pip install fonttools brotli
    python scripts/fonts/subset-serif.py "<path to NotoSerifSC[wght].ttf>"

The variable font comes from github.com/google/fonts (ofl/notoserifsc), SIL
Open Font License 1.1 (apps/web/assets/fonts/OFL-NotoSerifSC.txt). The output,
apps/web/assets/fonts/NotoSerifSC-SemiBold-site.woff2, is committed; run this
again after changing headings or official theme names. Characters that are not
in the subset (a community theme's name, say) fall back to the system serif
named after it in site.css, so nothing breaks, it only looks a little different.
"""
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'apps/web/assets/fonts/NotoSerifSC-SemiBold-site.woff2'
CJK = re.compile(r'[㐀-鿿　-〿＀-￯]')
SOURCES = [
    *ROOT.glob('apps/web/**/*.html'),
    ROOT / 'apps/studio/index.html',
    *ROOT.glob('apps/web/assets/*.js'),
    *ROOT.glob('apps/web/shared/*.js'),
    *ROOT.glob('apps/studio/src/*.js'),
    ROOT / 'apps/web/data/official.json',
    ROOT / 'apps/web/data/demo-works.json',
    *ROOT.glob('themes/*/manifest.json'),
]


def characters() -> str:
    seen = set()
    for path in SOURCES:
        seen.update(CJK.findall(path.read_text(encoding='utf-8')))
    latin = ''.join(chr(c) for c in range(0x20, 0x7F)) + ''.join(chr(c) for c in range(0xA0, 0x100))
    marks = '—–‘’“”…·•→←↗↘×◆◇№'
    return ''.join(sorted(seen)) + latin + marks


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    font = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {'wght': 600})
    options = subset.Options()
    options.flavor = 'woff2'
    options.layout_features = ['kern', 'liga', 'palt', 'halt', 'vert']
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.hinting = False
    options.desubroutinize = True
    text = characters()
    sub = subset.Subsetter(options)
    sub.populate(text=text)
    sub.subset(font)
    font.flavor = 'woff2'
    font.save(OUT)
    print(f'{OUT.relative_to(ROOT)}: {len(text)} characters, {OUT.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
