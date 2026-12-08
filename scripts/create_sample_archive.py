"""Generates realistic sample contract scan JPEGs and .jpgx chapter dividers for testing."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent / "sample_archive"

def load_font(size: int):
    for candidate in [
        "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/tahoma.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
    ]:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size=size)
    return ImageFont.load_default()

def make_scan(path: Path, lines: list[tuple[str, tuple[int, int]]]):
    img = Image.new("RGB", (1240, 1754), color=(250, 249, 245))
    draw = ImageDraw.Draw(img)
    font_lg = load_font(42)
    font_md = load_font(30)

    # Border frame
    draw.rectangle([40, 40, 1200, 1714], outline=(30, 41, 59), width=3)
    draw.line([40, 160, 1200, 160], fill=(100, 116, 139), width=2)

    for idx, (text, pos) in enumerate(lines):
        font = font_lg if idx == 0 else font_md
        draw.text(pos, text, fill=(15, 23, 42), font=font)

    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="JPEG", quality=92)

def main():
    film1 = ROOT / "Contract_2026_Alpha" / "1"
    # Chapter 1: 0001.jpg, 0002.jpg + divider 0002.jpgx
    make_scan(
        film1 / "0001.jpg",
        [
            ("ENGINEERING CONTRACT RECORD - ARCHIVE SCAN", (90, 80)),
            ("Project ID: PRJ-2026-104", (100, 240)),
            ("Project Name: Cairo Metro Phase 4", (100, 320)),
            ("Engineer Name: Eng. Ahmed Hassan", (100, 400)),
            ("Project Date: 2026-03-15", (100, 480)),
            ("Chapter 1 - Cover Sheet (Page 1)", (100, 620)),
        ],
    )
    make_scan(
        film1 / "0002.jpg",
        [
            ("TECHNICAL APPENDIX - CHAPTER 1", (90, 80)),
            ("Approved Structural Drawings Attached", (100, 240)),
            ("Chapter 1 - Last Page (Page 2)", (100, 340)),
        ],
    )
    (film1 / "0002.jpgx").write_bytes((film1 / "0002.jpg").read_bytes())

    # Chapter 2: 0003.jpg, 0004.jpg + divider 0004.jpgx
    make_scan(
        film1 / "0003.jpg",
        [
            ("ENGINEERING CONTRACT RECORD - ARCHIVE SCAN", (90, 80)),
            ("Project ID: PRJ-2026-209", (100, 240)),
            ("Project Name: Nile Bridge Rehabilitation", (100, 320)),
            ("Engineer Name: Eng. Sara Mahmoud", (100, 400)),
            ("Project Date: 2026-04-02", (100, 480)),
            ("Chapter 2 - Cover Sheet (Page 3)", (100, 620)),
        ],
    )
    make_scan(
        film1 / "0004.jpg",
        [
            ("INSPECTION LOG - CHAPTER 2", (90, 80)),
            ("Final Inspection Sign-Off", (100, 240)),
            ("Chapter 2 - Last Page (Page 4)", (100, 340)),
        ],
    )
    (film1 / "0004.jpgx").write_bytes((film1 / "0004.jpg").read_bytes())

    # Film 2
    film2 = ROOT / "Contract_2026_Alpha" / "2"
    make_scan(
        film2 / "0001.jpg",
        [
            ("FILM 2 - CONTRACT SUMMARY", (90, 80)),
            ("Project ID: PRJ-2026-315", (100, 240)),
            ("Project Name: Delta Water Substation", (100, 320)),
            ("Engineer Name: Eng. Omar Khaled", (100, 400)),
            ("Project Date: 2026-05-19", (100, 480)),
        ],
    )
    (film2 / "0001.jpgx").write_bytes((film2 / "0001.jpg").read_bytes())

    print(f"Sample archive created at: {ROOT}")

if __name__ == "__main__":
    main()
