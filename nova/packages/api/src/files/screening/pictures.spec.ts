import { deflateSync } from 'node:zlib';
import {
  PICTURE_MAX_COUNT,
  PictureCollector,
  pictureBatches,
  screenablePicture,
  PICTURE_MAX_BYTES,
} from './pictures';
import {
  png,
  WEBP,
  JPEG,
  pngChunk,
  jpegWith,
  riffChunk,
  jpegSegment,
  extendedWebp,
} from './pictureFixtures.helper';
import { MAX_GUARDRAIL_IMAGES, MAX_GUARDRAIL_TOTAL_IMAGE_BYTES } from '~/guardrails/images';
import { UnscreenableFileError } from './text';

async function refusal(promise: Promise<unknown>): Promise<UnscreenableFileError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(UnscreenableFileError);
    return error as UnscreenableFileError;
  }
  throw new Error('expected a refusal');
}

const text = (keyword: string, value: string) =>
  pngChunk('tEXt', Buffer.from(`${keyword}\u0000${value}`, 'latin1'));

describe('screenablePicture', () => {
  test.each([
    ['PNG', png({ width: 3, height: 2 }), 'png', 3, 2],
    ['interlaced PNG', png({ width: 9, height: 9 }), 'png', 9, 9],
    ['JPEG', JPEG, 'jpeg', 2, 2],
    ['WebP', WEBP, 'webp', 2, 2],
    [
      'extended WebP with a profile',
      extendedWebp(0x20, riffChunk('ICCP', Buffer.alloc(3))),
      'webp',
      2,
      2,
    ],
  ] as const)(
    'accepts a plain %s with its dimensions',
    async (_label, data, format, width, height) => {
      const lines: string[] = [];
      await expect(screenablePicture(data, format, lines)).resolves.toEqual({
        format,
        data,
        width,
        height,
      });
      expect(lines).toEqual([]);
    },
  );

  test('reads the text a picture carries, so it is screened with the File', async () => {
    const lines: string[] = [];
    const compressed = (value: string) => deflateSync(Buffer.from(value));
    await screenablePicture(
      png({
        chunks: [
          text('Software', 'matplotlib version3.10'),
          pngChunk(
            'zTXt',
            Buffer.concat([Buffer.from('Comment\u0000\u0000'), compressed('Zipped SECRET')]),
          ),
          pngChunk(
            'iTXt',
            Buffer.concat([
              Buffer.from('Title\u0000\u0001\u0000fr\u0000Titre\u0000'),
              compressed('Rapport protégé'),
            ]),
          ),
        ],
      }),
      'png',
      lines,
    );
    await screenablePicture(
      jpegWith(
        jpegSegment(0xfe, Buffer.from('JPEG comment SECRET')),
        jpegSegment(
          0xe1,
          Buffer.from(
            'http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:title xmlns:dc="d">XMP title</dc:title></x:xmpmeta>',
          ),
        ),
      ),
      'jpeg',
      lines,
    );
    expect(lines).toEqual([
      'Software',
      'matplotlib version3.10',
      'Comment',
      'Zipped SECRET',
      'Title',
      'fr',
      'Titre',
      'Rapport protégé',
      'JPEG comment SECRET',
      'XMP title',
    ]);
  });

  test.each([
    ['another format than the name declares', png(), 'jpeg', 'picture_type'],
    ['a JPEG named as a PNG', JPEG, 'png', 'picture_type'],
    ['a truncated PNG', png().subarray(0, -12), 'png', 'picture'],
    [
      'bytes after the PNG ends',
      png({ trailing: Buffer.from('PK\u0005\u0006') }),
      'png',
      'picture',
    ],
    [
      'data hidden after the image data',
      png({ imageDataSuffix: Buffer.from('PK\u0005\u0006') }),
      'png',
      'picture',
    ],
    [
      'image data shorter than its header declares',
      png({ width: 4, height: 4 }).fill(0, 16, 20),
      'png',
      'picture',
    ],
    [
      'a corrupt chunk checksum',
      Buffer.concat([png().subarray(0, -5), Buffer.from([0])]),
      'png',
      'picture',
    ],
    [
      'an unknown critical chunk',
      png({ chunks: [pngChunk('ABCD', Buffer.alloc(1))] }),
      'png',
      'picture',
    ],
    ['a truncated JPEG', JPEG.subarray(0, -2), 'jpeg', 'picture'],
    ['a JPEG without a frame', Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'jpeg', 'picture'],
    [
      'a WebP whose size field disagrees',
      Buffer.concat([WEBP, Buffer.alloc(2)]),
      'webp',
      'picture',
    ],
    ['an empty File', Buffer.alloc(0), 'png', 'picture'],
  ] as const)('refuses %s as unreadable', async (_label, data, format, detail) => {
    const error = await refusal(screenablePicture(Buffer.from(data), format, []));
    expect(error).toMatchObject({ reason: 'unreadable', detail });
  });

  test.each([
    [
      'EXIF data, which may hold a thumbnail',
      png({ chunks: [pngChunk('eXIf', Buffer.alloc(8))] }),
      'png',
    ],
    ['animation frames', png({ chunks: [pngChunk('acTL', Buffer.alloc(8))] }), 'png'],
    ['a private chunk', png({ chunks: [pngChunk('prVt', Buffer.from('PK\u0003\u0004'))] }), 'png'],
    [
      'binary data posing as text',
      png({ chunks: [text('Comment', 'PK\u0003\u0004\u0000\u0001')] }),
      'png',
    ],
    [
      'a JPEG EXIF segment',
      jpegWith(jpegSegment(0xe1, Buffer.from('Exif\u0000\u0000II*\u0000'))),
      'jpeg',
    ],
    ['a JPEG multi-picture segment', jpegWith(jpegSegment(0xe2, Buffer.from('MPF\u0000'))), 'jpeg'],
    [
      'a JFIF thumbnail',
      jpegWith(
        jpegSegment(
          0xe0,
          Buffer.from(
            'JFIF\u0000\u0001\u0001\u0000\u0000\u0001\u0000\u0001\u0001\u0001\u0000\u0000\u0000',
          ),
        ),
      ),
      'jpeg',
    ],
    ['a second picture after the JPEG ends', Buffer.concat([JPEG, JPEG]), 'jpeg'],
    ['an animated WebP', extendedWebp(0x02), 'webp'],
    ['WebP EXIF data', extendedWebp(0x00, riffChunk('EXIF', Buffer.alloc(8))), 'webp'],
  ] as const)('refuses a picture carrying %s', async (_label, data, format) => {
    const error = await refusal(screenablePicture(data, format, []));
    expect(error).toMatchObject({ reason: 'content', detail: 'picture_extra' });
  });

  test("refuses a picture beyond the image evaluation's bounds, before parsing it", async () => {
    const large = Buffer.concat([png(), Buffer.alloc(PICTURE_MAX_BYTES)]);
    expect(await refusal(screenablePicture(large, 'png', []))).toMatchObject({
      reason: 'limit',
      detail: 'picture_limit',
    });
    expect(
      await refusal(screenablePicture(png({ width: 7_201, height: 1 }), 'png', [])),
    ).toMatchObject({
      reason: 'limit',
      detail: 'picture_limit',
    });
  });
});

describe('PictureCollector', () => {
  test('accepts only the formats it was given', () => {
    const office = new PictureCollector(['png', 'jpeg']);
    expect(office.formatOf('word/media/image1.PNG')).toBe('png');
    expect(office.formatOf('ppt/media/image2.jpg')).toBe('jpeg');
    expect(office.formatOf('ppt/media/image3.webp')).toBeNull();
    expect(office.formatOf('word/media/image4.emf')).toBeNull();
  });

  test('bounds the pictures of one File by count and total size', async () => {
    const count = new PictureCollector(['png']);
    for (let i = 0; i < PICTURE_MAX_COUNT; i++) {
      await count.add(png(), 'png', []);
    }
    expect(await refusal(count.add(png(), 'png', []))).toMatchObject({
      reason: 'limit',
      detail: 'picture_count',
    });

    // Stored rows: about 3.9 MB each, so the ninth exceeds 32 MiB.
    const large = png({ width: 1_000, height: 1_300, level: 0 });
    const size = new PictureCollector(['png']);
    for (let i = 0; i < 8; i++) {
      await size.add(large, 'png', []);
    }
    expect(await refusal(size.add(large, 'png', []))).toMatchObject({
      reason: 'limit',
      detail: 'picture_total',
    });
  });
});

describe('pictureBatches', () => {
  test("splits pictures into evaluations within the service's image bounds", async () => {
    const small = await screenablePicture(png(), 'png', []);
    const batches = pictureBatches(Array.from({ length: MAX_GUARDRAIL_IMAGES + 1 }, () => small));
    expect(batches.map((batch) => batch.length)).toEqual([MAX_GUARDRAIL_IMAGES, 1]);
    expect(batches[0][0]).toEqual({
      dataUrl: `data:image/png;base64,${png().toString('base64')}`,
      offset: 0,
    });

    const large = await screenablePicture(
      png({ width: 1_000, height: 1_300, level: 0 }),
      'png',
      [],
    );
    const bySize = pictureBatches(Array.from({ length: 8 }, () => large));
    for (const batch of bySize) {
      const bytes = batch.reduce(
        (total, { dataUrl }) => total + Buffer.from(dataUrl.split(',')[1], 'base64').length,
        0,
      );
      expect(bytes).toBeLessThanOrEqual(MAX_GUARDRAIL_TOTAL_IMAGE_BYTES);
    }
    expect(bySize.flat()).toHaveLength(8);
    expect(bySize.length).toBeGreaterThan(1);
  });
});
