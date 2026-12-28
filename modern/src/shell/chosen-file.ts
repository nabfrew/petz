// A picture that the player chose among the files of the device.

/** Whether the browser can show it. */
export async function isPicture(file: Blob): Promise<boolean> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}
/** null: it cannot be read. */
export const bytesOf = async (file: Blob): Promise<Uint8Array | null> => file.arrayBuffer().then((b) => new Uint8Array(b), () => null);
