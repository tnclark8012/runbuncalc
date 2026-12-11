import type {SaveAccessPlugin} from '../storage/save-access.contracts';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface JpegCodec {
  decode(jpeg: Uint8Array): Promise<RgbaImage>;
  encode(image: RgbaImage, quality: number): Promise<Uint8Array>;
}

export const STAMP_MARGIN = 4;
export const STAMP_QUALITY = 0.9;

/** The icon's square edge for a screenshot height: about a third of the screen. */
export function stampSize(height: number): number {
  return Math.max(1, Math.round(height / 3));
}

/** Alpha-blends the icon into the bottom-right corner of the screenshot in place. */
export function overlayIcon(screen: RgbaImage, icon: RgbaImage): void {
  const left = screen.width - icon.width - STAMP_MARGIN;
  const top = screen.height - icon.height - STAMP_MARGIN;
  for (let y = 0; y < icon.height; y++) {
    for (let x = 0; x < icon.width; x++) {
      const sx = left + x;
      const sy = top + y;
      if (sx < 0 || sy < 0 || sx >= screen.width || sy >= screen.height) continue;
      const source = (y * icon.width + x) * 4;
      const target = (sy * screen.width + sx) * 4;
      const alpha = icon.data[source + 3] / 255;
      for (let channel = 0; channel < 3; channel++) {
        screen.data[target + channel] = Math.round(icon.data[source + channel] * alpha + screen.data[target + channel] * (1 - alpha));
      }
      screen.data[target + 3] = 255;
    }
  }
}

/** Re-encodes the John GBA .js# screenshot (a JPEG) with the app icon stamped in its corner. */
export async function stampScreenshot(
  jpeg: Uint8Array, loadIcon: (size: number) => Promise<RgbaImage>, codec: JpegCodec,
): Promise<Uint8Array> {
  const screen = await codec.decode(jpeg);
  overlayIcon(screen, await loadIcon(stampSize(screen.height)));
  return codec.encode(screen, STAMP_QUALITY);
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable.');
  return {element, context};
}

export const canvasJpegCodec: JpegCodec = {
  async decode(jpeg) {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(jpeg)], {type: 'image/jpeg'}));
    const {context} = canvas(bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
  },
  async encode(image, quality) {
    const {element, context} = canvas(image.width, image.height);
    context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
    const blob = await new Promise<Blob | null>(resolve => element.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('Cannot encode the screenshot.');
    return new Uint8Array(await blob.arrayBuffer());
  },
};

export async function loadIconFromUrl(url: string, size: number): Promise<RgbaImage> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The app icon is unavailable.');
  const bitmap = await createImageBitmap(await response.blob());
  const {context} = canvas(size, size);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  return context.getImageData(0, 0, size, size);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Stamps the screenshot paired with the selected snapshot. Requires an APK with preview access. */
export async function stampSelectedScreenshot(
  access: Pick<SaveAccessPlugin, 'readSelectedPreview' | 'writeSelectedPreview'>,
  snapshotUri: string, loadIcon: (size: number) => Promise<RgbaImage>, codec: JpegCodec = canvasJpegCodec,
): Promise<void> {
  const preview = await access.readSelectedPreview({expectedUri: snapshotUri});
  const stamped = await stampScreenshot(base64ToBytes(preview.dataBase64), loadIcon, codec);
  await access.writeSelectedPreview({
    expectedUri: snapshotUri, expectedPreviewUri: preview.document.uri, dataBase64: bytesToBase64(stamped),
  });
}
