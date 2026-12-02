import { describe, expect, it } from 'vitest';
import { imageKind, kindOfName } from './kinds';
import { blobSha } from './library';
import { mediaPathOf, numbered, safeFolder, safeName } from './names';
import { pathReferredTo, referenceTo, styleOf } from './reference';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const bytes = (text: string) => Uint8Array.from(Buffer.from(text, 'latin1'));

describe('a file’s kind, by its bytes', () => {
  it('knows the five image kinds the library takes', () => {
    expect(imageKind(PNG)).toBe('png');
    expect(imageKind(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(imageKind(bytes('GIF89a....'))).toBe('gif');
    expect(imageKind(bytes('GIF87a....'))).toBe('gif');
    expect(imageKind(bytes('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(imageKind(bytes('\0\0\0\x1cftypavif\0\0\0\0'))).toBe('avif');
  });

  it('refuses what is not one, whatever its name says', () => {
    expect(
      imageKind(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')),
    ).toBeUndefined();
    expect(imageKind(bytes('<html><script>alert(1)</script></html>'))).toBeUndefined();
    expect(imageKind(bytes('%PDF-1.7'))).toBeUndefined();
    expect(imageKind(new Uint8Array())).toBeUndefined();
    // A container that is not an image is not taken for one: a RIFF file that is not WebP.
    expect(imageKind(bytes('RIFF\0\0\0\0WAVEfmt '))).toBeUndefined();
  });

  it('reads a listed name’s kind from its extension, for a folder it has not read the bytes of', () => {
    expect(kindOfName('a/photo.JPG')).toBe('jpeg');
    expect(kindOfName('photo.png')).toBe('png');
    expect(kindOfName('photo.svg')).toBeUndefined();
    expect(kindOfName('png')).toBeUndefined();
  });
});

describe('a file’s name made safe', () => {
  it('is lower case, with no spaces or path parts, and the extension its bytes have', () => {
    expect(safeName('My Holiday Photo.PNG', 'png')).toBe('my-holiday-photo.png');
    expect(safeName('../../etc/passwd.png', 'png')).toBe('passwd.png');
    expect(safeName('C:\\Users\\asha\\Pictures\\cat photo.jpeg', 'jpeg')).toBe('cat-photo.jpg');
    expect(safeName('café ☕.gif', 'gif')).toBe('cafe.gif');
  });

  it('takes the kind from the bytes: a script’s name does not survive on an image', () => {
    expect(safeName('x.html', 'png')).toBe('x.png');
    expect(safeName('.htaccess', 'png')).toBe('htaccess.png');
    expect(safeName('', 'webp')).toBe('image.webp');
    expect(safeName('....', 'webp')).toBe('image.webp');
  });

  it('keeps a long stem within a bound', () => {
    expect(safeName(`${'a'.repeat(500)}.png`, 'png')).toBe(`${'a'.repeat(80)}.png`);
  });

  it('numbers a name that is taken, on either branch', () => {
    expect(numbered('photo.png', new Set())).toBe('photo.png');
    expect(numbered('photo.png', new Set(['photo.png']))).toBe('photo-2.png');
    expect(numbered('photo.png', new Set(['photo.png', 'photo-2.png']))).toBe('photo-3.png');
  });
});

describe('where a file goes', () => {
  it('is under the entry’s own folder when the entry has a file name, else in the media folder', () => {
    expect(mediaPathOf('src/assets', 'a.png', { collection: 'blog', entry: 'First Post' })).toBe(
      'src/assets/blog/first-post/a.png',
    );
    expect(mediaPathOf('src/assets', 'a.png', { collection: 'blog' })).toBe('src/assets/a.png');
    expect(mediaPathOf('./src/assets/', 'a.png')).toBe('src/assets/a.png');
  });

  it('never lets a collection or entry name leave its folder', () => {
    const path = mediaPathOf('src/assets', 'a.png', { collection: '..', entry: '../../.github' });
    expect(path).toBe('src/assets/entry/github/a.png');
    expect(safeFolder('///')).toBe('entry');
  });
});

describe('the reference written into an entry', () => {
  it('defaults to relative under src/ and to public elsewhere', () => {
    expect(styleOf({ folder: 'src/assets' })).toBe('relative');
    expect(styleOf({ folder: './src/assets' })).toBe('relative');
    expect(styleOf({ folder: 'public/media' })).toBe('public');
    expect(styleOf({ folder: 'srcs/x' })).toBe('public');
    expect(styleOf({ folder: 'public/media', reference: 'relative' })).toBe('relative');
  });

  it('is a path from the entry’s file when relative', () => {
    expect(referenceTo('relative', 'src/assets/blog/a.png', 'src/content/blog/post.md')).toBe(
      '../../assets/blog/a.png',
    );
    expect(referenceTo('relative', 'src/content/blog/a.png', 'src/content/blog/post.md')).toBe(
      './a.png',
    );
    expect(referenceTo('relative', 'src/assets/a.png', 'src/content/blog/deep/post.md')).toBe(
      '../../../assets/a.png',
    );
  });

  it('has none for an entry with no file yet: it is written at publish', () => {
    expect(referenceTo('relative', 'src/assets/a.png', null)).toBeUndefined();
  });

  it('is an absolute path under public/ when public, and none for a file elsewhere', () => {
    expect(referenceTo('public', 'public/media/a.png', null)).toBe('/media/a.png');
    expect(referenceTo('public', 'src/assets/a.png', null)).toBeUndefined();
  });

  it('is turned back into the file it points at', () => {
    const entry = 'src/content/blog/post.md';
    expect(pathReferredTo('../../assets/blog/a.png', entry)).toBe('src/assets/blog/a.png');
    expect(pathReferredTo('./a.png', entry)).toBe('src/content/blog/a.png');
    expect(pathReferredTo('/media/a.png', entry)).toBe('public/media/a.png');
    expect(pathReferredTo('../../assets/a.png?x=1#y', entry)).toBe('src/assets/a.png');
  });

  it('is not a file when it is an address, or goes out of the repository', () => {
    const entry = 'src/content/blog/post.md';
    expect(pathReferredTo('https://example.com/a.png', entry)).toBeUndefined();
    expect(pathReferredTo('//cdn.example.com/a.png', entry)).toBeUndefined();
    expect(pathReferredTo('data:image/png;base64,AAAA', entry)).toBeUndefined();
    expect(pathReferredTo('../../../../../x.png', entry)).toBeUndefined();
    expect(pathReferredTo('', entry)).toBeUndefined();
  });
});

describe('a file’s blob SHA', () => {
  it('is what git makes of the bytes', () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(blobSha(Buffer.from('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    expect(blobSha(new Uint8Array())).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  });
});
