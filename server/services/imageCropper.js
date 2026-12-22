const sharp = require('sharp');

/**
 * Returns EXIF-normalized image metadata and optional JPEG buffer.
 */
async function getNormalizedImageStream(imagePath) {
  const pipeline = sharp(imagePath).rotate();
  const metadata = await pipeline.metadata();
  const buffer = await pipeline.jpeg({ quality: 92 }).toBuffer();
  return {
    buffer,
    width: metadata.width,
    height: metadata.height,
  };
}

async function getImageDimensions(imagePath) {
  const metadata = await sharp(imagePath).rotate().metadata();
  return {
    width: metadata.width || 0,
    height: metadata.height || 0,
  };
}

/**
 * Crops a normalized [0..1] bounding box from the EXIF-rotated scan image
 * and returns a clean PNG buffer ready for local OCR.
 */
async function cropRegionToPng(imagePath, box, rotation = 0) {
  const base = sharp(imagePath).rotate();
  const meta = await base.metadata();

  const imgW = meta.width || 0;
  const imgH = meta.height || 0;
  if (!imgW || !imgH) {
    throw new Error('Unable to determine image dimensions');
  }

  const nx = Math.max(0, Math.min(1, Number(box.x) || 0));
  const ny = Math.max(0, Math.min(1, Number(box.y) || 0));
  const nw = Math.max(0, Math.min(1 - nx, Number(box.width) || 0));
  const nh = Math.max(0, Math.min(1 - ny, Number(box.height) || 0));

  const left = Math.max(0, Math.floor(nx * imgW));
  const top = Math.max(0, Math.floor(ny * imgH));
  const width = Math.max(4, Math.min(imgW - left, Math.round(nw * imgW)));
  const height = Math.max(4, Math.min(imgH - top, Math.round(nh * imgH)));

  // Add slight padding (4px) around the selection to help text-line detection
  const pad = 4;
  const padLeft = Math.max(0, left - pad);
  const padTop = Math.max(0, top - pad);
  const padWidth = Math.min(imgW - padLeft, width + (left - padLeft) + pad);
  const padHeight = Math.min(imgH - padTop, height + (top - padTop) + pad);

  const normalizedRot = ((Number(rotation) || 0) % 360 + 360) % 360;
  const validRot =
    normalizedRot === 90 || normalizedRot === 180 || normalizedRot === 270
      ? normalizedRot
      : 0;

  let cropPipeline = sharp(imagePath)
    .rotate()
    .extract({
      left: padLeft,
      top: padTop,
      width: padWidth,
      height: padHeight,
    });

  let uprightHeight = padHeight;
  if (validRot !== 0) {
    const croppedBuf = await cropPipeline.png().toBuffer();
    cropPipeline = sharp(croppedBuf).rotate(validRot);
    uprightHeight = validRot === 90 || validRot === 270 ? padWidth : padHeight;
  }

  // Upscale small text regions so OCR detection/recognition stays accurate
  if (uprightHeight < 64) {
    cropPipeline = cropPipeline.resize({
      height: Math.min(256, uprightHeight * 2),
      kernel: sharp.kernel.lanczos3,
    });
  }

  return cropPipeline.png().toBuffer();
}

module.exports = {
  getNormalizedImageStream,
  getImageDimensions,
  cropRegionToPng,
};
