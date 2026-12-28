// Making bytes smaller with what the browser has for it: for ZIP files, saved games and the pet on a web page.
type Part = Uint8Array<ArrayBuffer>;
type Way = 'gzip' | 'deflate-raw';

/** The parts one after the other, packed as one. null: this browser cannot pack. */
export async function packed(parts: readonly Part[], way: Way): Promise<Part[] | null> {
  if (!globalThis.CompressionStream) return null;
  try {
    const out: Part[] = [], reader = new Blob([...parts]).stream().pipeThrough(new CompressionStream(way)).getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) return out; out.push(value as Part); }
  } catch { return null; }
}
/** Only where there is a DecompressionStream; it throws when the bytes are damaged. */
export const unpackedBy = async (bytes: Part, way: Way): Promise<Part> => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(way))).arrayBuffer());

/** One after the other. */
export function inOne(parts: readonly Uint8Array[]): Part {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
