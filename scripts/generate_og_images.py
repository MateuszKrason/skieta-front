"""Generates one Open Graph preview image per article into public/og/<slug>.jpg.

Every article shared the site's single og-image.png, so a run of posts all
looked identical in a feed. These carry the article's own title, which is the
part that makes someone stop scrolling.

Written as baseline JPEG rather than PNG: Facebook rejected the PNGs as
"Corrupted Image" even though they were structurally valid, served with the
right content type, and byte-identical between disk and CDN. JPEG is the
format its image pipeline handles most reliably, and the changed extension
also gives every card a URL the crawler has no cached verdict for.

One-off local tool, not part of the build: run it after adding an article, or
leave it - `_redirects` falls back to the generic image for any slug without a
file here, so a missing image degrades rather than breaks.

    python scripts/generate_og_images.py

Reads the live article list, so titles always match what's published, plus
og_scheduled_titles.json for articles that have a publication date still ahead.
"""

import json
import pathlib
import urllib.request

from PIL import Image, ImageDraw, ImageFont

API = 'https://api.skieta.com/api/content/articles/'
# Cards sit at the root of public/ as og-<slug>.jpg rather than in an og/
# subdirectory. /og-image.png - the one image Facebook has always processed
# without complaint - lives there, and a card under /og/ was rejected no matter
# the format, the headers, or the redirect rules. Same shape as the file that
# works is the last difference left to remove.
OUT_DIR = pathlib.Path(__file__).resolve().parent.parent / 'public'
PREFIX = 'og-'

# Articles that are written but not public yet. A batch is released over
# several weeks (see backend content/article_batches), and the live list does
# not include an article before its date - so without this its card would not
# exist on the day it goes out, and regenerating would delete it if it did.
# slug -> title; an entry is harmless once the article is live, the API wins.
SCHEDULED_TITLES = pathlib.Path(__file__).resolve().parent / 'og_scheduled_titles.json'

# Cards for pages that are not articles, rendered on every run alongside them
# so the stale-card cleanup below never leaves them missing. name -> title.
PAGE_CARDS = {
    # Preview of every /wspolne/<token> link (netlify/edge-functions/split-meta.ts).
    'wspolne': 'Wspólne wydatki: kto komu ile oddaje?',
    # /kalkulator/podzial-czynszu (netlify/edge-functions/page-meta.ts), posted in flat chats.
    'podzial-czynszu': 'Ile płaci każdy współlokator? Podział czynszu według metrażu',
    # /kalkulator/kto-komu-ile, posted in trip group chats.
    'kto-komu-ile': 'Kto komu ile? Rozliczenie wyjazdu ze znajomymi bez konta',
}

WIDTH, HEIGHT = 1200, 630
MARGIN = 84

# Matches the app's dark surface and its emerald accent (see index.css).
BG = (13, 21, 18)
CARD = (22, 33, 29)
ACCENT = (5, 150, 105)
ACCENT_LIGHT = (52, 211, 153)
TEXT = (233, 240, 235)
MUTED = (124, 141, 132)

FONT_DIR = pathlib.Path('C:/Windows/Fonts')


def load_font(names, size):
    for name in names:
        path = FONT_DIR / name
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def wrap(draw, text, font, max_width):
    lines, current = [], ''
    for word in text.split():
        candidate = f'{current} {word}'.strip()
        if draw.textlength(candidate, font=font) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def render(title: str, path: pathlib.Path) -> None:
    image = Image.new('RGB', (WIDTH, HEIGHT), BG)
    draw = ImageDraw.Draw(image)

    # Inset panel, so the image reads as a card rather than a flat colour block
    # once a feed scales it down to a thumbnail.
    draw.rounded_rectangle([28, 28, WIDTH - 28, HEIGHT - 28], radius=28, fill=CARD)
    draw.rectangle([28, 28, 40, HEIGHT - 28], fill=ACCENT)

    max_width = WIDTH - 2 * MARGIN

    # Longer titles step down through sizes until they fit in four lines, so a
    # short headline stays large and a long one stays inside the card.
    for size in (68, 60, 54, 48, 42):
        font = load_font(['arialbd.ttf', 'Arial_Bold.ttf', 'arial.ttf'], size)
        lines = wrap(draw, title, font, max_width)
        if len(lines) <= 4:
            break

    line_height = int(size * 1.24)
    block_height = line_height * len(lines)
    y = (HEIGHT - block_height) // 2 - 24
    for line in lines:
        draw.text((MARGIN, y), line, font=font, fill=TEXT)
        y += line_height

    wordmark = load_font(['arialbd.ttf', 'arial.ttf'], 34)
    draw.text((MARGIN, HEIGHT - MARGIN - 24), 'skieta', font=wordmark, fill=ACCENT_LIGHT)

    tagline_font = load_font(['arial.ttf'], 26)
    tagline = 'finanse osobiste bez arkusza kalkulacyjnego'
    draw.text(
        (MARGIN + draw.textlength('skieta', font=wordmark) + 20, HEIGHT - MARGIN - 20),
        tagline,
        font=tagline_font,
        fill=MUTED,
    )

    # Baseline (not progressive) and no subsampling: the widest-compatibility
    # settings, since the point of moving off PNG was to stop tripping over
    # decoder quirks.
    image.save(path, 'JPEG', quality=90, optimize=True, progressive=False, subsampling=0)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(API, timeout=30) as response:
        articles = json.load(response)

    live = {article['slug'] for article in articles}
    if SCHEDULED_TITLES.exists():
        scheduled = json.loads(SCHEDULED_TITLES.read_text(encoding='utf-8'))
        articles += [{'slug': slug, 'title': title} for slug, title in scheduled.items() if slug not in live]

    # Only the generated cards, never og-image.png, which is a hand-made asset.
    for stale in OUT_DIR.glob(f'{PREFIX}*.jpg'):
        stale.unlink()

    cards = [(article['slug'], article['title']) for article in articles] + list(PAGE_CARDS.items())
    for name, title in cards:
        path = OUT_DIR / f'{PREFIX}{name}.jpg'
        render(title, path)
        print(f'{path.name}  ({path.stat().st_size // 1024} KB)')

    print(f'\n{len(cards)} grafik w {OUT_DIR}')


if __name__ == '__main__':
    main()
