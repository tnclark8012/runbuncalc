import {readFileSync} from 'fs';
import {join} from 'path';
import {decode, encode} from 'jpeg-js';
import {STAMP_MARGIN, stampScreenshot, stampSize, type JpegCodec, type RgbaImage} from './screenshot';

const codec: JpegCodec = {
  decode: async jpeg => decode(jpeg, {useTArray: true}),
  encode: async (image, quality) => new Uint8Array(encode({...image, data: Buffer.from(image.data)}, quality * 100).data),
};

function solidIcon(size: number, alpha: number): RgbaImage {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set([255, 0, 255, alpha], i);
  return {width: size, height: size, data};
}

describe('save-state screenshot stamping', () => {
  const sample = new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'sample.js0')));

  it('keeps the John GBA 240x160 JPEG format and stamps only the bottom-right corner', async () => {
    const loadIcon = jest.fn(async (size: number) => solidIcon(size, 255));
    const stamped = await stampScreenshot(sample, loadIcon, codec);
    expect(loadIcon).toHaveBeenCalledWith(stampSize(160));
    expect([stamped[0], stamped[1], stamped.at(-2), stamped.at(-1)]).toEqual([0xFF, 0xD8, 0xFF, 0xD9]);
    const before = decode(sample, {useTArray: true});
    const after = decode(stamped, {useTArray: true});
    expect([after.width, after.height]).toEqual([240, 160]);
    const pixel = (image: typeof after, x: number, y: number) => Array.from(image.data.slice((y * 240 + x) * 4, (y * 240 + x) * 4 + 3));
    const center = 240 - STAMP_MARGIN - stampSize(160) / 2;
    const [r, g, b] = pixel(after, Math.round(center), Math.round(160 - STAMP_MARGIN - stampSize(160) / 2));
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(60);
    expect(b).toBeGreaterThan(200);
    const corner = pixel(before, 10, 10);
    pixel(after, 10, 10).forEach((value, channel) => expect(Math.abs(value - corner[channel])).toBeLessThan(24));
  });

  it('leaves pixels under transparent icon areas visually unchanged', async () => {
    const stamped = await stampScreenshot(sample, async size => solidIcon(size, 0), codec);
    const before = decode(sample, {useTArray: true}).data;
    const after = decode(stamped, {useTArray: true}).data;
    const offset = (150 * 240 + 230) * 4;
    for (let channel = 0; channel < 3; channel++) expect(Math.abs(after[offset + channel] - before[offset + channel])).toBeLessThan(24);
  });
});
