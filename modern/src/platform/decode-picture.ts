// Pictures that the game cannot read by itself are read by the browser: JPEG, behind scenes that players made.
import type { TrueColours } from '@/sim/rooms/own-pictures';

/** What a file of this kind begins with. */
const JPEG = [0xff, 0xd8, 0xff];
const LARGEST = 8192;

export async function decodePicture(file: Uint8Array): Promise<TrueColours | null> {
  if (JPEG.some((b, i) => file[i] !== b)) return null;
  const picture = await createImageBitmap(new Blob([file.slice()], { type: 'image/jpeg' }));
  try {
    const { width: w, height: h } = picture;
    if (w > LARGEST || h > LARGEST) return null;
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), to = canvas.getContext('2d');
    if (!to) return null;
    to.drawImage(picture, 0, 0);
    return { w, h, rgba: to.getImageData(0, 0, w, h).data };
  } finally { picture.close(); }
}
