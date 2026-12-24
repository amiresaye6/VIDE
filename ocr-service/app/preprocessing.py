from __future__ import annotations

from PIL import Image, ImageOps

from .schemas import PreprocessOptions


def preprocess_image(image: Image.Image, opts: PreprocessOptions) -> Image.Image:
    """Apply lightweight, deterministic preprocessing before passing image to an OCR provider."""
    rgb = image.convert("RGB")
    if not opts.enabled:
        return rgb

    work = rgb
    if opts.grayscale:
        work = ImageOps.grayscale(work).convert("RGB")

    if opts.normalize_contrast:
        work = ImageOps.autocontrast(work, cutoff=1)

    if opts.min_height > 0 and work.height < opts.min_height and work.height > 0:
        scale = opts.min_height / float(work.height)
        new_w = max(1, int(round(work.width * scale)))
        work = work.resize((new_w, opts.min_height), Image.Resampling.LANCZOS)

    if opts.pad_px > 0:
        work = ImageOps.expand(work, border=opts.pad_px, fill=(255, 255, 255))

    return work
