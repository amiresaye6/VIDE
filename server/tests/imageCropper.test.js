const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sharp = require('sharp');
const { cropRegionToPng } = require('../services/imageCropper');

const SAMPLE_IMG = path.resolve(
  __dirname,
  '..',
  '..',
  'sample_archive',
  'Contract_2026_Alpha',
  '1',
  '0001.jpg'
);

test('cropRegionToPng rotates cropped output when rotation is 90 or 270', async () => {
  const box = { x: 0.1, y: 0.1, width: 0.4, height: 0.15 };

  const buf0 = await cropRegionToPng(SAMPLE_IMG, box, 0);
  const meta0 = await sharp(buf0).metadata();

  const buf90 = await cropRegionToPng(SAMPLE_IMG, box, 90);
  const meta90 = await sharp(buf90).metadata();

  const buf270 = await cropRegionToPng(SAMPLE_IMG, box, 270);
  const meta270 = await sharp(buf270).metadata();

  assert.equal(meta90.width, meta0.height);
  assert.equal(meta90.height, meta0.width);
  assert.equal(meta270.width, meta0.height);
  assert.equal(meta270.height, meta0.width);
});
