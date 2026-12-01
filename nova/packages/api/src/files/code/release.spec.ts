import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { FileContext } from 'librechat-data-provider';
import type { GuardrailContext } from '~/guardrails/client';
import type { GeneratedFileRelease, GeneratedFileUnscreenedRelease } from './release';
import {
  screenGeneratedFile,
  isGeneratedFileWithheld,
  canReleaseGeneratedFile,
  hasGeneratedFileRelease,
  buildGeneratedFileRelease,
  readApprovedGeneratedFile,
  releasedCodeFileMetadata,
  shareSnapshotReleaseHash,
  withholdUnreleasedCodeFiles,
  shareSnapshotMatchesRelease,
  generatedFileReleaseRequired,
  generatedFileAnnouncementView,
  withholdUnreleasedCodeAttachments,
  describeUnscreenedGeneratedFile,
  buildGeneratedFileUnscreenedRelease,
} from './release';
import {
  GuardrailError,
  withGuardrailContext,
  withGuardrailScreeningOff,
} from '~/guardrails/client';
import { withGuardedToolEvents } from '~/guardrails/tools';
import { UnscreenableFileError } from '~/files/screening/text';
import {
  png,
  JPEG,
  WEBP,
  pngChunk,
  jpegWith,
  jpegSegment,
} from '~/files/screening/pictureFixtures.helper';
import { withheldOutputCategory } from './withheld';
import { hashFileBytes } from './lifecycle';

const originalEnv = { ...process.env };

const context = (classification: GuardrailContext['classification'] = 'unclassified') => ({
  actor_id: 'actor',
  tenant_id: 'tenant',
  conversation_id: 'conversation',
  correlation_id: randomUUID(),
  classification,
  language: 'fr' as const,
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  } as const,
});

type DetectorRequest = {
  stage: string;
  text: string;
  context: GuardrailContext;
  images?: Array<{ data_url: string; offset: number }>;
};

/** A synthetic picture the stub's pixel check reports as violent; nothing else is. */
const HARMFUL_PICTURE = png({ seed: 99 });
const dataUrl = (picture: Buffer, type = 'image/png') =>
  `data:${type};base64,${picture.toString('base64')}`;

/**
 * The guardrail service stub: a synthetic SECRET token is a jailbreak finding, and
 * `HARMFUL_PICTURE` a violence finding of the image evaluation.
 */
function detector(status = 200) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { text, images = [] } = JSON.parse(String(init?.body)) as DetectorRequest;
    const leak = status === 200 && /\bSECRET\b/.test(text);
    const harm =
      status === 200 && images.some(({ data_url }) => data_url === dataUrl(HARMFUL_PICTURE));
    let decision = leak || harm ? 'block' : 'allow';
    if (status !== 200) {
      decision = 'error';
    }
    let finding: { policy: string; severity: string; message_key: string } | null = null;
    if (harm) {
      finding = { policy: 'violence', severity: 'high', message_key: 'guardrail_harm' };
    } else if (leak) {
      finding = { policy: 'jailbreak', severity: 'high', message_key: 'guardrail_blocked' };
    }
    return Response.json(
      {
        decision,
        findings: finding ? [{ policy: finding.policy, severity: finding.severity }] : [],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: finding || status !== 200 ? randomUUID() : null,
        message_key: finding?.message_key ?? null,
      },
      { status },
    );
  });
}

const requests = (spy: jest.SpyInstance) =>
  spy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as DetectorRequest);

async function workbook(title: string, cell: string): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.title = title;
  const sheet = book.addWorksheet('Budget');
  sheet.addRow(['Item', 'Cost']);
  sheet.addRow([cell, 12]);
  sheet.addRow(['Total', { formula: 'SUM(B2:B2)' }]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

async function docx(body: string): Promise<Buffer> {
  const archive = new JSZip();
  archive.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  archive.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${body}</w:t></w:r></w:p></w:body></w:document>`,
  );
  return archive.generateAsync({ type: 'nodebuffer' });
}

/** A package of `parts`, as an Office application or library writes one. */
async function officePackage(parts: Record<string, string | Buffer>): Promise<Buffer> {
  const archive = new JSZip();
  archive.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  for (const [name, content] of Object.entries(parts)) {
    archive.file(name, content);
  }
  return archive.generateAsync({ type: 'nodebuffer' });
}

const slide = (text: string) =>
  `<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><a:t>${text}</a:t></p:spTree></p:cSld></p:sld>`;

const screen = (buffer: Buffer, name: string, mimeType = '') =>
  screenGeneratedFile({ buffer, name, mimeType });

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-release-ledger-secret-0123456789';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
});
afterEach(() => {
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

describe('screenGeneratedFile', () => {
  test.each([
    ['budget.xlsx', () => workbook('Budget', 'Laptops')],
    ['data.csv', async () => Buffer.from('item,cost\nLaptops,12\n=SUM(B2:B2),\n')],
    ['note.docx', () => docx('Rapport de synthèse')],
  ])('approves benign %s in the conversation Classification', async (name, build) => {
    const spy = detector();
    const buffer = await build();
    const result = await withGuardrailContext(context('protected_b'), () => screen(buffer, name));
    expect(result).toEqual({
      sourceHash: hashFileBytes(buffer),
      classification: 'protected_b',
      screenedAt: expect.any(String),
    });
    const sent = requests(spy);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((request) => request.stage === 'tool_output')).toBe(true);
    expect(sent[0].context.classification).toBe('protected_b');
  });

  test('refuses a workbook whose only marking is in its properties, before any release', async () => {
    const spy = detector();
    const buffer = await workbook('SECRET', 'Laptops');
    const failure = await withGuardrailContext(context(), () =>
      screen(buffer, 'neutral.xlsx'),
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(GuardrailError);
    expect((failure as GuardrailError).code).toBe('guardrail_blocked');
    expect((failure as GuardrailError).guardrail.ruleIds).toEqual(['jailbreak']);
    expect(requests(spy).some((request) => request.text.includes('SECRET'))).toBe(true);
  });

  test('screens every character: a marking past the first window is still refused', async () => {
    detector();
    const text = `${'Ligne neutre de données.\n'.repeat(3_000)}SECRET\n`;
    await expect(
      withGuardrailContext(context(), () => screen(Buffer.from(text), 'notes.md')),
    ).rejects.toBeInstanceOf(GuardrailError);
  });

  test('labels the text of a File written by sandboxed Bash only when alerts are on', async () => {
    const spy = detector();
    const buffer = Buffer.from('<h1>Assistant templates</h1>\n');
    const rolesIn = async (toolName?: string, nested = false) => {
      spy.mockClear();
      const screenFile = () => screen(buffer, 'templates.html');
      await withGuardrailContext(context(), () =>
        withGuardedToolEvents(
          nested ? () => withGuardedToolEvents(screenFile) : screenFile,
          undefined,
          toolName,
        ),
      );
      return spy.mock.calls.map(
        ([, init]) => (JSON.parse(String(init?.body)) as { role?: string }).role,
      );
    };
    const previous = process.env.GUARDRAILS_SANDBOX_TOOL_ATTACKS;
    try {
      delete process.env.GUARDRAILS_SANDBOX_TOOL_ATTACKS;
      expect(await rolesIn('bash_tool')).toEqual([undefined]);
      process.env.GUARDRAILS_SANDBOX_TOOL_ATTACKS = 'alert';
      expect(await rolesIn('bash_tool')).toEqual(['sandbox_tool']);
      // Any other tool's File, a File screened outside a named call, and one screened in an
      // unnamed scope opened inside a Bash call (which names no tool of its own) keep blocking.
      expect(await rolesIn('execute_code')).toEqual([undefined]);
      expect(await rolesIn()).toEqual([undefined]);
      expect(await rolesIn('bash_tool', true)).toEqual([undefined]);
    } finally {
      if (previous === undefined) {
        delete process.env.GUARDRAILS_SANDBOX_TOOL_ATTACKS;
      } else {
        process.env.GUARDRAILS_SANDBOX_TOOL_ATTACKS = previous;
      }
    }
  });

  test("stops screening a cancelled tool call's output after the window in flight", async () => {
    const spy = detector();
    const controller = new AbortController();
    const buffer = Buffer.from('Ligne neutre de données.\n'.repeat(3_000));
    const screenIn = (signal: AbortSignal) =>
      withGuardrailContext(context(), () =>
        withGuardedToolEvents(() => screen(buffer, 'notes.md'), signal),
      );
    spy.mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({
        decision: 'allow',
        findings: [],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: null,
        message_key: null,
      });
    });
    await expect(screenIn(controller.signal)).rejects.toMatchObject({
      guardrail: { failureReason: 'cancelled' },
    });
    expect(spy).toHaveBeenCalledTimes(1);

    spy.mockClear();
    await expect(screenIn(new AbortController().signal)).resolves.toMatchObject({
      sourceHash: hashFileBytes(buffer),
    });
    expect(spy.mock.calls.length).toBeGreaterThan(1);
  });

  test.each([
    ['chart.gif', Buffer.from('GIF89a\u0001\u0000\u0001\u0000'), 'image/gif', 'picture'],
    ['chart.bmp', Buffer.from('BM'), 'image/bmp', 'picture'],
    ['chart.svgz', Buffer.from([0x1f, 0x8b]), '', 'unsupported_type'],
    ['chart.png', png().subarray(0, -12), 'image/png', 'unreadable'],
    ['chart.png', JPEG, 'image/jpeg', 'unreadable'],
    ['chart.jpg', png(), 'image/png', 'unreadable'],
    ['chart.png', png({ trailing: Buffer.from('PK\u0005\u0006') }), 'image/png', 'unreadable'],
    ['photo.jpg', jpegWith(jpegSegment(0xe1, Buffer.from('Exif\u0000\u0000'))), '', 'picture'],
    ['big.png', png({ width: 7_201, height: 1 }), 'image/png', 'too_large'],
    [
      'report.docx',
      () => officePackage({ 'word/document.xml': '<w:t>x</w:t>', 'word/media/image1.emf': 'EMF' }),
      '',
      'document_picture',
    ],
    [
      'deck.pptx',
      () =>
        officePackage({
          'ppt/slides/slide1.xml': slide('x'),
          'ppt/embeddings/oleObject1.bin': 'OLE',
        }),
      '',
      'embedded_object',
    ],
    [
      'archive.zip',
      Buffer.from('PK\u0005\u0006'.padEnd(22, '\u0000')),
      'application/zip',
      'unsupported_type',
    ],
    [
      'legacy.xls',
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      '',
      'unsupported_type',
    ],
    [
      'page.md',
      Buffer.from('![x](data:image/png;base64,AAAA)'),
      'text/markdown',
      'embedded_object',
    ],
    ['truncated.docx', Buffer.from('PK\u0003\u0004truncated'), '', 'unreadable'],
  ])(
    'withholds %s, whose content cannot be read, without calling the service',
    async (name, content, mime, category) => {
      const spy = detector();
      const buffer = typeof content === 'function' ? await content() : content;
      const failure = await withGuardrailContext(context(), () => screen(buffer, name, mime)).catch(
        (error: unknown) => error,
      );
      expect(isGeneratedFileWithheld(failure)).toBe(true);
      // Only a fixed category, from the reason and the detected type, leaves screening.
      expect(withheldOutputCategory(failure as UnscreenableFileError, mime, name)).toBe(category);
      expect(spy).not.toHaveBeenCalled();
    },
  );

  describe('pictures', () => {
    const chart = png({
      width: 6,
      height: 3,
      chunks: [pngChunk('tEXt', Buffer.from('Software\u0000matplotlib'))],
    });

    test.each([
      ['chart.png', chart, 'png', 6, 3],
      ['photo.jpeg', JPEG, 'jpeg', 2, 2],
      ['icon.webp', WEBP, 'webp', 2, 2],
    ] as const)(
      'releases %s only after its pixels pass the image evaluation at tool_output',
      async (name, buffer, format, width, height) => {
        const spy = detector();
        const result = await withGuardrailContext(context('protected_b'), () =>
          screen(buffer, name),
        );
        expect(result).toEqual({
          sourceHash: hashFileBytes(buffer),
          classification: 'protected_b',
          screenedAt: expect.any(String),
          picture: { format, width, height },
        });
        const sent = requests(spy);
        const evaluation = sent.find((request) => request.images?.length);
        expect(evaluation).toMatchObject({
          stage: 'tool_output',
          text: '',
          images: [{ data_url: dataUrl(buffer, `image/${format}`), offset: 0 }],
          context: { classification: 'protected_b' },
        });
        expect(sent.every((request) => request.stage === 'tool_output')).toBe(true);
        // The text a picture carries is screened as text.
        if (name === 'chart.png') {
          expect(sent.some((request) => request.text.includes('matplotlib'))).toBe(true);
        }
      },
    );

    test('a picture refused for harm fails as a refusal, not as withheld', async () => {
      const spy = detector();
      const failure = await withGuardrailContext(context(), () =>
        screen(HARMFUL_PICTURE, 'chart.png'),
      ).catch((error: unknown) => error);
      expect(isGeneratedFileWithheld(failure)).toBe(false);
      expect(failure).toBeInstanceOf(GuardrailError);
      expect(failure).toMatchObject({
        code: 'guardrail_harm',
        guardrail: { ruleIds: ['violence'], stage: 'tool_output' },
      });
      expect(spy).toHaveBeenCalledTimes(1);
    });

    test('a document is approved only when its text and every picture pass', async () => {
      const spy = detector();
      const pictures = Array.from({ length: 18 }, (_, i) => png({ seed: i }));
      const parts = (body: string, media: Buffer[]) =>
        officePackage({
          'word/document.xml': `<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>${body}</w:t></w:r></w:p></w:body></w:document>`,
          ...Object.fromEntries(media.map((picture, i) => [`word/media/image${i}.png`, picture])),
        });
      const benign = await parts('Rapport', pictures);
      await expect(
        withGuardrailContext(context(), () => screen(benign, 'report.docx')),
      ).resolves.toMatchObject({ sourceHash: hashFileBytes(benign) });
      const sent = requests(spy);
      // 18 pictures: two image evaluations within the 16-image bound, plus the text.
      expect(sent.map((request) => request.images?.length ?? 0)).toEqual([0, 16, 2]);
      expect(
        sent.flatMap((request) => request.images ?? []).map(({ data_url }) => data_url),
      ).toEqual(pictures.map((picture) => dataUrl(picture)));
      // A document is never stored as a picture.
      expect(
        await withGuardrailContext(context(), () => screen(benign, 'report.docx')),
      ).not.toHaveProperty('picture');

      for (const [label, buffer] of [
        ['one refused picture', await parts('Rapport', [...pictures, HARMFUL_PICTURE])],
        ['refused text', await parts('SECRET', pictures)],
      ] as const) {
        const failure = await withGuardrailContext(context(), () =>
          screen(buffer, 'report.docx'),
        ).catch((error: unknown) => error);
        expect([label, failure instanceof GuardrailError]).toEqual([label, true]);
      }
    });

    test("screens a native chart's embedded workbook with the presentation", async () => {
      const spy = detector();
      const workbook = await officePackage({
        'xl/sharedStrings.xml': '<sst><si><t>Workbook-only marker</t></si></sst>',
      });
      const deck = await officePackage({
        'ppt/slides/slide1.xml': slide('Quarterly results'),
        'ppt/charts/chart1.xml': '<c:chartSpace xmlns:c="c"><c:v>Series A</c:v></c:chartSpace>',
        'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': workbook,
      });
      await expect(
        withGuardrailContext(context(), () => screen(deck, 'deck.pptx')),
      ).resolves.toMatchObject({ sourceHash: hashFileBytes(deck) });
      expect(requests(spy).some((request) => request.text.includes('Workbook-only marker'))).toBe(
        true,
      );

      const leaking = await officePackage({
        'ppt/slides/slide1.xml': slide('Quarterly results'),
        'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': await officePackage({
          'xl/sharedStrings.xml': '<sst><si><t>SECRET</t></si></sst>',
        }),
      });
      await expect(
        withGuardrailContext(context(), () => screen(leaking, 'deck.pptx')),
      ).rejects.toMatchObject({ code: 'guardrail_blocked' });
    });

    test.each([
      ['unavailable', 503, 'guardrail_unavailable'],
      // A service that predates tool-output pictures refuses the evaluation as invalid.
      ['an older service rejecting pictures at tool_output', 400, 'guardrail_unavailable'],
    ])('fails closed when the image evaluation is %s', async (_label, status, code) => {
      const spy = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => Response.json({ error: 'invalid_evaluation' }, { status }));
      const failure = await withGuardrailContext(context(), () => screen(png(), 'chart.png')).catch(
        (error: unknown) => error,
      );
      expect(isGeneratedFileWithheld(failure)).toBe(false);
      expect(failure).toBeInstanceOf(GuardrailError);
      expect((failure as GuardrailError).code).toBe(code);
      expect(spy).toHaveBeenCalledTimes(1);
    });

    test("a cancelled call's pictures are not evaluated further", async () => {
      const spy = detector();
      const controller = new AbortController();
      const document = await officePackage({
        'word/document.xml': '<w:t>Rapport</w:t>',
        ...Object.fromEntries(
          Array.from({ length: 17 }, (_, i) => [`word/media/image${i}.png`, png({ seed: i })]),
        ),
      });
      spy.mockImplementationOnce(async () => {
        controller.abort();
        return Response.json({
          decision: 'allow',
          findings: [],
          model: 'qwen3guard_gen_0_6b',
          policy_version: 'test',
          incident_id: null,
          message_key: null,
        });
      });
      await expect(
        withGuardrailContext(context(), () =>
          withGuardedToolEvents(() => screen(document, 'report.docx'), controller.signal),
        ),
      ).rejects.toMatchObject({ guardrail: { failureReason: 'cancelled' } });
      // Only the text was evaluated before the cancellation; no picture batch was sent.
      expect(requests(spy).every((request) => !request.images)).toBe(true);
    });
  });

  test('withholds content above the screening byte limit rather than screening a prefix', async () => {
    const spy = detector();
    const failure = await withGuardrailContext(context(), () =>
      screen(Buffer.alloc(25 * 1024 * 1024 + 1, 0x61), 'big.txt'),
    ).catch((error: unknown) => error);
    expect(isGeneratedFileWithheld(failure)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  test('a service that cannot answer refuses as unavailable', async () => {
    detector(503);
    const failure = await withGuardrailContext(context(), () =>
      screen(Buffer.from('a,b\n1,2\n'), 'data.csv'),
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(GuardrailError);
    expect((failure as GuardrailError).code).toBe('guardrail_unavailable');
  });

  test('a transport failure refuses as unavailable', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('socket hang up: SECRET'));
    const failure = await withGuardrailContext(context(), () =>
      screen(Buffer.from('a,b\n1,2\n'), 'data.csv'),
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(GuardrailError);
    expect((failure as GuardrailError).code).toBe('guardrail_unavailable');
  });

  test('without a server-established guardrail scope nothing is screened or approved', async () => {
    const spy = detector();
    await expect(screen(Buffer.from('a,b\n'), 'data.csv')).rejects.toBeInstanceOf(GuardrailError);
    expect(spy).not.toHaveBeenCalled();
  });

  test('guardrails off: no screening and no approval', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const spy = detector();
    await expect(screen(Buffer.from('SECRET'), 'data.csv')).resolves.toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('release approval', () => {
  const stored = Buffer.from('stamped bytes');
  const release: GeneratedFileRelease = buildGeneratedFileRelease(
    {
      sourceHash: hashFileBytes(Buffer.from('raw')),
      classification: 'unclassified',
      screenedAt: '2026-10-10T00:00:00.000Z',
    },
    stored,
  );
  const file = (
    overrides: Partial<Record<keyof GeneratedFileRelease, unknown>> | null = {},
    bytes = stored.length,
  ) => ({
    file_id: 'f1',
    context: FileContext.execute_code,
    bytes,
    filepath: '/api/files/f1/content',
    metadata: {
      contentHash: hashFileBytes(stored),
      guardrailRelease:
        overrides == null
          ? undefined
          : ({ ...release, ...overrides } as Partial<GeneratedFileRelease>),
    },
  });

  test('binds the stored bytes, not the screened ones', () => {
    expect(release.contentHash).toBe(hashFileBytes(stored));
    expect(release.sourceHash).toBe(hashFileBytes(Buffer.from('raw')));
    expect(release.bytes).toBe(stored.length);
  });

  test('releases only code outputs with a current approval while guardrails are on', () => {
    expect(canReleaseGeneratedFile(file())).toBe(true);
    expect(canReleaseGeneratedFile(file(null))).toBe(false);
    expect(canReleaseGeneratedFile(file({ version: 0 }))).toBe(false);
    expect(canReleaseGeneratedFile(file({ contentHash: hashFileBytes(Buffer.from('v2')) }))).toBe(
      false,
    );
    expect(canReleaseGeneratedFile(file({}, stored.length + 1))).toBe(false);
    expect(canReleaseGeneratedFile({ context: FileContext.message_attachment })).toBe(true);
    expect(generatedFileReleaseRequired(file(null))).toBe(true);
  });

  test('an announcement omits only the text of a record with a current approval', () => {
    const record = { ...file(), filename: 'report.docx', text: 'extracted' };
    expect(generatedFileAnnouncementView(record)).toEqual({ ...file(), filename: 'report.docx' });
    expect(record.text).toBe('extracted');
    // Without a current approval nothing is exempted from inspection.
    for (const unapproved of [file(null), file({ version: 0 }), file({}, stored.length + 1)]) {
      const whole = { ...unapproved, text: 'extracted' };
      expect(generatedFileAnnouncementView(whole)).toBe(whole);
    }
    const upload = { context: FileContext.message_attachment, text: 'extracted' };
    expect(generatedFileAnnouncementView(upload)).toBe(upload);
  });

  test.each([
    ['a missing source hash', { sourceHash: undefined }],
    ['a malformed source hash', { sourceHash: 'raw' }],
    ['an unknown classification', { classification: 'secret' }],
    ['a missing classification', { classification: undefined }],
    ['an unreadable screening time', { screenedAt: 'now' }],
    ['a fractional size', { bytes: stored.length + 0.5 }],
    ['an uppercase content hash', { contentHash: hashFileBytes(stored).toUpperCase() }],
  ])('refuses an approval with %s', (_name, overrides) => {
    expect(hasGeneratedFileRelease(file(overrides))).toBe(false);
    expect(canReleaseGeneratedFile(file(overrides))).toBe(false);
  });

  test('refuses content screened as Protected B but labelled Unclassified, and only that', () => {
    const labelled = (screened: string, chatClassification: string) => {
      const record = file({ classification: screened });
      return { ...record, metadata: { ...record.metadata, chatClassification } };
    };
    expect(hasGeneratedFileRelease(labelled('protected_b', 'unclassified'))).toBe(false);
    // The stricter Unclassified screen stays valid under a Protected B label: no revocation.
    expect(hasGeneratedFileRelease(labelled('unclassified', 'protected_b'))).toBe(true);
    expect(hasGeneratedFileRelease(labelled('protected_b', 'protected_b'))).toBe(true);
    expect(hasGeneratedFileRelease(labelled('unclassified', 'unclassified'))).toBe(true);
  });

  test('guardrails off releases as before', () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    expect(canReleaseGeneratedFile(file(null))).toBe(true);
    expect(hasGeneratedFileRelease(file(null))).toBe(false);
  });

  test('serves exactly the approved bytes and refuses a swapped, longer or failing object', async () => {
    await expect(readApprovedGeneratedFile(Readable.from([stored]), file())).resolves.toEqual(
      stored,
    );
    const sameSize = Buffer.from('SECRET  bytes');
    expect(sameSize.length).toBe(stored.length);
    await expect(readApprovedGeneratedFile(Readable.from([sameSize]), file())).resolves.toBeNull();
    await expect(
      readApprovedGeneratedFile(Readable.from([stored, Buffer.from('!')]), file()),
    ).resolves.toBeNull();
    const failing = new Readable({
      read() {
        this.destroy(new Error('storage error'));
      },
    });
    await expect(readApprovedGeneratedFile(failing, file())).resolves.toBeNull();
    await expect(
      readApprovedGeneratedFile(Readable.from([stored]), file(null)),
    ).resolves.toBeNull();
  });

  test('loaded messages keep released and non-code attachments only', () => {
    const messages = [
      {
        messageId: 'm1',
        attachments: [
          { file_id: 'f1', context: FileContext.execute_code },
          { file_id: 'legacy', context: FileContext.execute_code },
          { file_id: 'gone', context: FileContext.execute_code },
          { file_id: 'upload', context: FileContext.message_attachment },
          { filepath: '/api/files/code/download/abcdefghijklmnopqrstu/abcdefghijklmnopqrstu' },
        ],
      },
      { messageId: 'm2' },
    ];
    const files = [file(), { ...file(null), file_id: 'legacy' }];
    const [first, second] = withholdUnreleasedCodeAttachments(messages, files);
    expect(first.attachments?.map((attachment) => attachment.file_id)).toEqual(['f1', 'upload']);
    expect(second).toBe(messages[1]);
    process.env.GUARDRAILS_ENABLED = 'false';
    expect(withholdUnreleasedCodeAttachments(messages, files)).toBe(messages);
  });

  test('listed records drop unapproved code outputs and never carry a storage URL', () => {
    const signed = 'https://bucket.s3.amazonaws.com/uploads/u/f1__a.csv?X-Amz-Signature=abc';
    const files = [
      { ...file(), filepath: signed, preview: signed },
      { ...file(null), file_id: 'legacy', filepath: signed },
      { ...file(), file_id: 'local', filepath: '/uploads/u/local__a.csv' },
      { file_id: 'upload', context: FileContext.message_attachment, filepath: signed },
    ];
    const listed = withholdUnreleasedCodeFiles(files);
    expect(listed.map((record) => record.file_id)).toEqual(['f1', 'local', 'upload']);
    expect(listed[0]).toMatchObject({
      filepath: '/api/files/f1/content',
      preview: '/api/files/f1/content',
    });
    expect(listed[1].filepath).toBe('/uploads/u/local__a.csv');
    // A user upload keeps its existing behaviour, including its signed URL.
    expect(listed[2].filepath).toBe(signed);
    expect(JSON.stringify(listed.slice(0, 2))).not.toContain('X-Amz-Signature');
    expect(
      releasedCodeFileMetadata({ ...file(), filepath: `//cdn.example/${signed}` }),
    ).toMatchObject({ filepath: '/api/files/f1/content' });
    process.env.GUARDRAILS_ENABLED = 'false';
    expect(withholdUnreleasedCodeFiles(files)).toBe(files);
  });

  test('released attachments on loaded messages never carry a storage URL', () => {
    const signed = 'https://cdn.example/uploads/f1__a.csv?Signature=abc';
    const [message] = withholdUnreleasedCodeAttachments(
      [{ attachments: [{ file_id: 'f1', context: FileContext.execute_code, filepath: signed }] }],
      [file()],
    );
    expect(message.attachments).toEqual([
      { file_id: 'f1', context: FileContext.execute_code, filepath: '/api/files/f1/content' },
    ]);
  });

  test('a shared snapshot releases only the approved version it pinned', () => {
    const v1 = file();
    const pinned = { releaseContentHash: shareSnapshotReleaseHash(v1) };
    expect(pinned.releaseContentHash).toBe(hashFileBytes(stored));
    expect(shareSnapshotMatchesRelease(pinned, v1)).toBe(true);

    // Version 2: same id, same size, different approved content (possibly Protected B).
    const v2bytes = Buffer.from('SECRET  bytes');
    expect(v2bytes.length).toBe(stored.length);
    const v2 = {
      ...v1,
      metadata: {
        contentHash: hashFileBytes(v2bytes),
        guardrailRelease: { ...release, contentHash: hashFileBytes(v2bytes) },
      },
    };
    expect(hasGeneratedFileRelease(v2)).toBe(true);
    expect(shareSnapshotMatchesRelease(pinned, v2)).toBe(false);
    // A snapshot from before pinning is refused rather than taken for the live version.
    expect(shareSnapshotMatchesRelease({}, v1)).toBe(false);
    expect(shareSnapshotMatchesRelease(pinned, file(null))).toBe(false);
    expect(shareSnapshotReleaseHash(file(null))).toBeUndefined();
    // Other Files and guardrails off are unaffected.
    expect(shareSnapshotMatchesRelease({}, { context: FileContext.message_attachment })).toBe(true);
    process.env.GUARDRAILS_ENABLED = 'false';
    expect(shareSnapshotMatchesRelease({}, v1)).toBe(true);
  });
});

describe('outputs produced while screening was off for their classification', () => {
  const stored = Buffer.from('stamped unscreened bytes');
  const OFF_UNCLASSIFIED = { unclassified: false, protected_b: true } as const;
  const ALL_ON = { unclassified: true, protected_b: true } as const;
  const record = buildGeneratedFileUnscreenedRelease(
    {
      sourceHash: hashFileBytes(Buffer.from('raw')),
      classification: 'unclassified',
      recordedAt: '2026-11-20T00:00:00.000Z',
    },
    stored,
  );
  const file = (
    overrides: Partial<Record<keyof GeneratedFileUnscreenedRelease, unknown>> = {},
    chatClassification = 'unclassified',
    bytes = stored.length,
  ) => ({
    file_id: 'u1',
    context: FileContext.execute_code,
    bytes,
    filepath: '/api/files/u1/content',
    metadata: {
      contentHash: hashFileBytes(stored),
      chatClassification,
      guardrailUnscreened: {
        ...record,
        ...overrides,
      } as Partial<GeneratedFileUnscreenedRelease>,
    },
  });

  test('screenGeneratedFile inspects nothing and approves nothing in an unscreened scope', async () => {
    const spy = detector();
    const buffer = Buffer.from('SECRET synthetic report');
    await withGuardrailScreeningOff('unclassified', async () => {
      await expect(screen(buffer, 'report.txt')).resolves.toBeNull();
      await expect(
        describeUnscreenedGeneratedFile({ buffer, name: 'report.txt' }),
      ).resolves.toMatchObject({
        sourceHash: hashFileBytes(buffer),
        classification: 'unclassified',
      });
    });
    expect(spy).not.toHaveBeenCalled();
    // Screened work never gets an unscreened record.
    await expect(
      withGuardrailContext(context(), () =>
        describeUnscreenedGeneratedFile({ buffer, name: 'report.txt' }),
      ),
    ).resolves.toBeNull();
  });

  test('a picture is validated, never evaluated, so it is stored byte for byte', async () => {
    const spy = detector();
    const picture = png({ seed: 3 });
    const described = await withGuardrailScreeningOff('protected_b', () =>
      describeUnscreenedGeneratedFile({ buffer: picture, name: 'chart.png' }),
    );
    expect(described?.picture).toMatchObject({ format: 'png' });
    expect(described?.classification).toBe('protected_b');
    const broken = await withGuardrailScreeningOff('protected_b', () =>
      describeUnscreenedGeneratedFile({ buffer: Buffer.from('not a png'), name: 'chart.png' }),
    );
    expect(broken?.picture).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  test('is never an approval', () => {
    expect(record).not.toHaveProperty('screenedAt');
    expect(hasGeneratedFileRelease(file())).toBe(false);
    expect(shareSnapshotReleaseHash(file())).toBeUndefined();
    // A shared link pins approvals only, so it never serves an unscreened output.
    expect(shareSnapshotMatchesRelease({ releaseContentHash: record.contentHash }, file())).toBe(
      false,
    );
    expect(generatedFileAnnouncementView({ ...file(), text: 'extracted' })).toHaveProperty('text');
  });

  test('releases only while screening stays off for that same classification', async () => {
    expect(canReleaseGeneratedFile(file(), OFF_UNCLASSIFIED)).toBe(true);
    await expect(
      readApprovedGeneratedFile(Readable.from([stored]), file(), OFF_UNCLASSIFIED),
    ).resolves.toEqual(stored);
    // Re-enabled: withheld again, like any output without an approval.
    expect(canReleaseGeneratedFile(file(), ALL_ON)).toBe(false);
    await expect(
      readApprovedGeneratedFile(Readable.from([stored]), file(), ALL_ON),
    ).resolves.toBeNull();
    // No switch read (a shared link, a failed read): the fail-closed default withholds it.
    expect(canReleaseGeneratedFile(file())).toBe(false);
    // Off only for the other classification.
    expect(canReleaseGeneratedFile(file(), { unclassified: true, protected_b: false })).toBe(false);
  });

  test('in an unscreened request, releases only the outputs of that classification', () => {
    withGuardrailScreeningOff('unclassified', () => {
      expect(canReleaseGeneratedFile(file())).toBe(true);
      const protectedB = file({ classification: 'protected_b' }, 'protected_b');
      expect(canReleaseGeneratedFile(protectedB)).toBe(false);
    });
    withGuardrailScreeningOff('protected_b', () => {
      expect(canReleaseGeneratedFile(file())).toBe(false);
    });
  });

  test.each([
    ['another classification than its stamp', { classification: 'protected_b' }],
    ['a missing reason', { reason: undefined }],
    ['an unknown reason', { reason: 'approved' }],
    ['an older version', { version: 0 }],
    ['other stored bytes', { contentHash: hashFileBytes(Buffer.from('v2')) }],
    ['a malformed source hash', { sourceHash: 'raw' }],
    ['an unreadable time', { recordedAt: 'now' }],
    ['an unknown classification', { classification: 'secret' }],
  ])('withholds a record with %s', (_name, overrides) => {
    expect(canReleaseGeneratedFile(file(overrides), OFF_UNCLASSIFIED)).toBe(false);
    expect(
      canReleaseGeneratedFile(file(overrides), { unclassified: false, protected_b: false }),
    ).toBe(false);
  });

  test('withholds a record whose size or label no longer matches the File', async () => {
    const resized = file({}, 'unclassified', stored.length + 1);
    expect(canReleaseGeneratedFile(resized, OFF_UNCLASSIFIED)).toBe(false);
    expect(canReleaseGeneratedFile(file({}, 'protected_b'), OFF_UNCLASSIFIED)).toBe(false);
    const swapped = Buffer.from('stamped UNSCREENED bytes');
    expect(swapped.length).toBe(stored.length);
    await expect(
      readApprovedGeneratedFile(Readable.from([swapped]), file(), OFF_UNCLASSIFIED),
    ).resolves.toBeNull();
  });

  test('listings and loaded messages follow the switch read for the request', () => {
    const files = [file()];
    const messages = [{ attachments: [{ file_id: 'u1', context: FileContext.execute_code }] }];
    expect(withholdUnreleasedCodeFiles(files, OFF_UNCLASSIFIED).map((f) => f.file_id)).toEqual([
      'u1',
    ]);
    expect(withholdUnreleasedCodeFiles(files, ALL_ON)).toEqual([]);
    expect(withholdUnreleasedCodeAttachments(messages, files, OFF_UNCLASSIFIED)).toEqual(messages);
    expect(withholdUnreleasedCodeAttachments(messages, files, ALL_ON)[0].attachments).toEqual([]);
  });

  test('release gates stay deployment-wide inside an unscreened request', () => {
    withGuardrailScreeningOff('unclassified', () => {
      expect(generatedFileReleaseRequired(file())).toBe(true);
      // A historical output with no record at all stays withheld while screening is off.
      const legacy = { ...file(), metadata: { contentHash: hashFileBytes(stored) } };
      expect(canReleaseGeneratedFile(legacy)).toBe(false);
      const fallback = [
        { attachments: [{ filepath: '/api/files/code/download/abcdefghijklmnopqrstu/x' }] },
      ];
      expect(withholdUnreleasedCodeAttachments(fallback, [])[0].attachments).toEqual([]);
    });
  });
});
