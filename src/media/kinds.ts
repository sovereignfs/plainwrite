/**
 * **A file's kind is judged by its bytes, never by its name or what the browser said** (DESIGN.md §9, AGENTS.md): a name is a person's word
 * and a content type a request's. Phase 1's library holds images, and only an image is ever shown inline. SVG is not among them: it is a
 * document that can carry script, and a browser that is shown one inline runs it. Pure.
 */
export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'avif';

export const IMAGE_TYPES: Readonly<Record<ImageKind, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** The extension a kind is saved under. */
export const EXTENSIONS: Readonly<Record<ImageKind, string>> = {
  png: 'png',
  jpeg: 'jpg',
  gif: 'gif',
  webp: 'webp',
  avif: 'avif',
};

const startsWith = (bytes: Uint8Array, at: number, text: readonly number[]): boolean =>
  text.every((byte, index) => bytes[at + index] === byte);

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0));

/** The kind of image these bytes are, or nothing where they are not one the library takes. */
export function imageKind(bytes: Uint8Array): ImageKind | undefined {
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, 0, ascii('GIF87a')) || startsWith(bytes, 0, ascii('GIF89a'))) return 'gif';
  if (startsWith(bytes, 0, ascii('RIFF')) && startsWith(bytes, 8, ascii('WEBP'))) return 'webp';
  if (
    startsWith(bytes, 4, ascii('ftyp')) &&
    (startsWith(bytes, 8, ascii('avif')) || startsWith(bytes, 8, ascii('avis')))
  ) {
    return 'avif';
  }
  return undefined;
}

/** What a file name's extension says it is. Only for listing a folder, where no bytes have been read: the bytes decide what is served. */
export function kindOfName(name: string): ImageKind | undefined {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'jpeg';
  return (Object.keys(IMAGE_TYPES) as ImageKind[]).find((kind) => kind === extension);
}
