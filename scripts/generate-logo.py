#!/usr/bin/env python3
"""Generate every FlatMate logo asset from the same geometry.

The mark is deliberately simple: a roof and two rounded forms, one for each
flatmate. It is drawn at 4× and downsampled so the edges stay crisp at
launcher sizes.

Usage
    python3 -m pip install --user pillow
    python3 scripts/generate-logo.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "images"

# Brand palette.
CORAL = (247, 165, 165, 255)  # #F7A5A5 — app primary
INK = (15, 15, 17, 255)       # #0F0F11 — app background
WHITE = (255, 255, 255, 255)

SIZE = 1024
SS = 4  # supersampling factor

# Mark geometry in the 1024 coordinate space.
ROOF = [(180, 490), (512, 194), (844, 490)]
ROOF_WIDTH = 84
ARCHES = [
    (312, 590, 484, 840, 86),
    (528, 590, 700, 840, 86),
]


def draw_mark(ink: tuple[int, int, int, int], background: tuple[int, int, int, int] | None):
    """Return the mark at 1024², either on a colour or on transparency."""
    canvas = Image.new(
        "RGBA",
        (SIZE * SS, SIZE * SS),
        background if background is not None else (0, 0, 0, 0),
    )
    draw = ImageDraw.Draw(canvas)

    pts = [(x * SS, y * SS) for x, y in ROOF]
    draw.line(pts, fill=ink, width=ROOF_WIDTH * SS, joint="curve")
    radius = ROOF_WIDTH * SS / 2
    for x, y in (pts[0], pts[-1]):
        draw.ellipse(
            [x - radius, y - radius, x + radius, y + radius],
            fill=ink,
        )

    for x0, y0, x1, y1, r in ARCHES:
        draw.rounded_rectangle(
            [x0 * SS, y0 * SS, x1 * SS, y1 * SS],
            radius=r * SS,
            fill=ink,
        )

    return canvas.resize((SIZE, SIZE), Image.LANCZOS)


def scaled(mark: Image.Image, factor: float) -> Image.Image:
    """Scale the mark as a whole and centre it on a transparent canvas."""
    size = round(SIZE * factor)
    small = mark.resize((size, size), Image.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    offset = (SIZE - size) // 2
    canvas.alpha_composite(small, (offset, offset))
    return canvas


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    # App icon: coral field, near-black mark. iOS/Android fallback icon.
    icon = draw_mark(INK, CORAL)
    icon.save(OUT / "icon.png")

    # Android adaptive icon: the launcher supplies the coral background.
    # Scale to ~76% so the roof ends stay inside the circular safe zone.
    foreground = scaled(draw_mark(INK, None), 0.76)
    foreground.save(OUT / "android-icon-foreground.png")

    # Themed (monochrome) icon: Android tints the alpha silhouette itself.
    monochrome = scaled(draw_mark(WHITE, None), 0.76)
    monochrome.save(OUT / "android-icon-monochrome.png")

    # Splash: coral mark on the dark splash background (#0F0F11).
    splash = scaled(draw_mark(CORAL, None), 0.96)
    splash.save(OUT / "splash-logo.png")

    # Web favicon: the app icon at tab size.
    icon.resize((64, 64), Image.LANCZOS).save(OUT / "favicon.png")

    for name in (
        "icon.png",
        "android-icon-foreground.png",
        "android-icon-monochrome.png",
        "splash-logo.png",
        "favicon.png",
    ):
        path = OUT / name
        print(f"{name:32} {path.stat().st_size / 1024:6.1f} KB")


if __name__ == "__main__":
    main()
