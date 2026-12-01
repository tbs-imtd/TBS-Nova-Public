import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';

import type { Logger } from 'pino';

import {
  formatOfficeValidationReport,
  repairGeneratedPowerPointFiles,
  validateGeneratedOfficeFiles,
} from './office-validation';

const log = { warn: () => {} } as unknown as Logger;

let tmpDir: string;

beforeAll(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'office-validation-'));
});

afterAll(async () => {
  await fsp.rm(tmpDir, { recursive: true, force: true });
});

/** Writes a package containing only the parts a rule inspects. */
const writePackage = async (name: string, parts: Record<string, string>): Promise<string> => {
  const zip = new JSZip();
  for (const [part, content] of Object.entries(parts)) {
    zip.file(part, content);
  }
  const filePath = path.join(tmpDir, name);
  await fsp.writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  return filePath;
};

const validate = async (name: string, parts: Record<string, string>) => {
  const filePath = await writePackage(name, parts);
  return validateGeneratedOfficeFiles([{ name, path: filePath }], log);
};

const sheetRels = (relationships: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `${relationships}</Relationships>`;

const hyperlinkRel = (id: string, target: string, mode: string): string =>
  `<Relationship Id="${id}" ` +
  `Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" ` +
  `Target="${target}" TargetMode="${mode}"/>`;

const slide = (shapes: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ` +
  `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${shapes}</p:sld>`;

const presentation = (children: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
  `${children}</p:presentation>`;

const notesPart = (fieldId: string, creationId: number, text: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ` +
  `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
  `xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">` +
  `<a:fld id="${fieldId}" type="slidenum"><a:t>${text}</a:t></a:fld>` +
  `<p:extLst><p:ext><p14:creationId val="${creationId}"/></p:ext></p:extLst>` +
  `</p:notes>`;

const notesMasterRelationships = (themeTarget: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" ` +
  `Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" ` +
  `Target="${themeTarget}"/></Relationships>`;

const slideMasterRelationships = notesMasterRelationships;

const contentTypes = (overrides: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `${overrides}</Types>`;

const shape = (id: number, name: string, cx: number, cy: number): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm></p:spPr></p:sp>`;

describe('spreadsheet rules', () => {
  test('flags internal hyperlinks written as External relationships', async () => {
    const results = await validate('links.xlsx', {
      'xl/worksheets/sheet1.xml':
        `<worksheet><hyperlinks><hyperlink ref="B6" r:id="rId1"/></hyperlinks></worksheet>`,
      'xl/worksheets/_rels/sheet1.xml.rels': sheetRels(
        hyperlinkRel('rId1', "#'Recipe Index'!A1", 'External'),
      ),
    });

    expect(results).toHaveLength(1);
    expect(results[0].issues[0].rule).toBe('internal hyperlinks written as External relationships');
    expect(results[0].issues[0].part).toBe('xl/worksheets/sheet1.xml');
    expect(results[0].issues[0].detail).toContain('B6');
  });

  test('accepts genuine external hyperlinks', async () => {
    const results = await validate('external.xlsx', {
      'xl/worksheets/sheet1.xml':
        `<worksheet><hyperlinks><hyperlink ref="B6" r:id="rId1"/></hyperlinks></worksheet>`,
      'xl/worksheets/_rels/sheet1.xml.rels': sheetRels(
        hyperlinkRel('rId1', 'https://example.com', 'External'),
      ),
    });

    expect(results).toEqual([]);
  });

  test('accepts internal links expressed as a location', async () => {
    const results = await validate('location.xlsx', {
      'xl/worksheets/sheet1.xml':
        `<worksheet><hyperlinks><hyperlink ref="B6" location="'Recipe Index'!A1"/></hyperlinks></worksheet>`,
      'xl/worksheets/_rels/sheet1.xml.rels': sheetRels(''),
    });

    expect(results).toEqual([]);
  });

  test('flags a table displayName reused across the workbook', async () => {
    const results = await validate('tables.xlsx', {
      'xl/tables/table1.xml': `<table id="1" displayName="Data" ref="A1:B2"/>`,
      'xl/tables/table2.xml': `<table id="2" displayName="Data" ref="A1:B2"/>`,
    });

    expect(results[0].issues[0].rule).toBe('duplicate table names');
    expect(results[0].issues[0].detail).toBe('Data');
  });

  test('accepts distinct table names', async () => {
    const results = await validate('unique-tables.xlsx', {
      'xl/tables/table1.xml': `<table id="1" displayName="Data" ref="A1:B2"/>`,
      'xl/tables/table2.xml': `<table id="2" displayName="Summary" ref="A1:B2"/>`,
    });

    expect(results).toEqual([]);
  });

  test('flags a worksheet AutoFilter that overlaps a table range', async () => {
    const results = await validate('overlap.xlsx', {
      'xl/tables/table1.xml': `<table id="1" displayName="Data" ref="A1:D10"/>`,
      'xl/worksheets/sheet1.xml': `<worksheet><autoFilter ref="A1:D10"/></worksheet>`,
    });

    expect(results[0].issues[0].rule).toBe('worksheet AutoFilter overlapping a table');
    expect(results[0].issues[0].detail).toBe('A1:D10');
  });

  test('accepts a worksheet AutoFilter on a different range than the table', async () => {
    const results = await validate('separate.xlsx', {
      'xl/tables/table1.xml': `<table id="1" displayName="Data" ref="A1:D10"/>`,
      'xl/worksheets/sheet1.xml': `<worksheet><autoFilter ref="F1:H5"/></worksheet>`,
    });

    expect(results).toEqual([]);
  });

  test('accepts a table with no worksheet AutoFilter', async () => {
    const results = await validate('table-only.xlsx', {
      'xl/tables/table1.xml': `<table id="1" displayName="Data" ref="A1:D10"/>`,
      'xl/worksheets/sheet1.xml': `<worksheet></worksheet>`,
    });

    expect(results).toEqual([]);
  });
});

describe('presentation rules', () => {
  test('flags a notes master list placed after the slide list', async () => {
    const results = await validate('misordered.pptx', {
      'ppt/presentation.xml': presentation(
        '<p:sldMasterIdLst/><p:sldIdLst/><p:notesMasterIdLst/><p:sldSz/><p:notesSz/>',
      ),
    });

    expect(results[0].issues[0].rule).toBe('notes master list after slide list');
    expect(results[0].issues[0].part).toBe('ppt/presentation.xml');
  });

  test('accepts a notes master list before the slide list', async () => {
    const results = await validate('ordered.pptx', {
      'ppt/presentation.xml': presentation(
        '<p:sldMasterIdLst/><p:notesMasterIdLst/><p:sldIdLst/><p:sldSz/><p:notesSz/>',
      ),
    });

    expect(results).toEqual([]);
  });

  test('flags duplicate shape ids within a slide', async () => {
    const results = await validate('dupes.pptx', {
      'ppt/slides/slide1.xml': slide(shape(25, 'Shape 23', 100, 100) + shape(25, 'Slide Number Placeholder 0', 100, 100)),
    });

    expect(results[0].issues[0].rule).toBe('duplicate shape ids');
    expect(results[0].issues[0].detail).toContain('id=25');
  });

  test('accepts the same shape id reused on a different slide', async () => {
    const results = await validate('cross-slide.pptx', {
      'ppt/slides/slide1.xml': slide(shape(25, 'Shape A', 100, 100)),
      'ppt/slides/slide2.xml': slide(shape(25, 'Shape B', 100, 100)),
    });

    expect(results).toEqual([]);
  });

  test('flags negative shape extents', async () => {
    const results = await validate('negative.pptx', {
      'ppt/slides/slide1.xml': slide(shape(2, 'Line', 1152144, -502920)),
    });

    expect(results[0].issues[0].rule).toBe('negative shape extents');
    expect(results[0].issues[0].detail).toContain('cy="-502920"');
  });

  test('accepts zero and positive extents', async () => {
    const results = await validate('positive.pptx', {
      'ppt/slides/slide1.xml': slide(shape(2, 'Line', 0, 502920)),
    });

    expect(results).toEqual([]);
  });

  test('flags a text-field GUID reused across speaker notes', async () => {
    const duplicateId = '{F7021451-1387-4CA6-816F-3879F97B5CBC}';
    const results = await validate('duplicate-field-guid.pptx', {
      'ppt/notesSlides/notesSlide1.xml': notesPart(duplicateId, 1, 'one'),
      'ppt/notesSlides/notesSlide2.xml': notesPart(duplicateId, 2, 'two'),
    });

    expect(results).toHaveLength(1);
    expect(results[0].issues).toHaveLength(1);
    expect(results[0].issues[0].rule).toBe('duplicate text-field GUIDs');
    expect(results[0].issues[0].part).toBe('ppt/notesSlides/notesSlide2.xml');
    expect(results[0].issues[0].detail).toContain(duplicateId);
  });

  test('accepts distinct text-field GUIDs across speaker notes', async () => {
    const results = await validate('unique-field-guids.pptx', {
      'ppt/notesSlides/notesSlide1.xml': notesPart(
        '{11111111-1111-1111-1111-111111111111}',
        1,
        'one',
      ),
      'ppt/notesSlides/notesSlide2.xml': notesPart(
        '{22222222-2222-2222-2222-222222222222}',
        2,
        'two',
      ),
    });

    expect(results).toEqual([]);
  });

  test('flags a notes master that shares a slide-master theme', async () => {
    const results = await validate('shared-notes-theme.pptx', {
      'ppt/slideMasters/_rels/slideMaster1.xml.rels':
        slideMasterRelationships('../theme/theme1.xml'),
      'ppt/notesMasters/_rels/notesMaster1.xml.rels':
        notesMasterRelationships('../theme/theme1.xml'),
    });

    expect(results).toHaveLength(1);
    expect(results[0].issues[0].rule).toBe('notes master shares a slide-master theme');
    expect(results[0].issues[0].detail).toContain('ppt/theme/theme1.xml');
  });

  test('accepts a notes master with a dedicated theme', async () => {
    const results = await validate('dedicated-notes-theme.pptx', {
      'ppt/slideMasters/_rels/slideMaster1.xml.rels':
        slideMasterRelationships('../theme/theme1.xml'),
      'ppt/notesMasters/_rels/notesMaster1.xml.rels':
        notesMasterRelationships('../theme/theme2.xml'),
    });

    expect(results).toEqual([]);
  });
});

describe('repairGeneratedPowerPointFiles', () => {
  test('repairs the PptxGenJS speaker-notes package without removing note text', async () => {
    const duplicateFieldId = '{F7021451-1387-4CA6-816F-3879F97B5CBC}';
    const themeOverride =
      '<Override PartName="/ppt/theme/theme1.xml" ' +
      'ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>';
    const filePath = await writePackage('repair-notes.pptx', {
      '[Content_Types].xml': contentTypes(themeOverride),
      'ppt/theme/theme1.xml': '<a:theme xmlns:a="theme">presentation theme</a:theme>',
      'ppt/slideMasters/_rels/slideMaster1.xml.rels':
        slideMasterRelationships('../theme/theme1.xml'),
      'ppt/notesMasters/_rels/notesMaster1.xml.rels':
        notesMasterRelationships('../theme/theme1.xml'),
      'ppt/notesMasters/notesMaster1.xml': notesPart(duplicateFieldId, 1024086991, 'master'),
      'ppt/notesSlides/notesSlide1.xml': notesPart(duplicateFieldId, 1024086991, 'first note'),
      'ppt/notesSlides/notesSlide2.xml': notesPart(duplicateFieldId, 1024086991, 'second note'),
    });

    const repairs = await repairGeneratedPowerPointFiles(
      [{ name: 'repair-notes.pptx', path: filePath }],
      log,
    );
    expect(repairs).toHaveLength(1);
    expect(repairs[0].repairs).toHaveLength(2);

    const zip = await JSZip.loadAsync(await fsp.readFile(filePath));
    const theme1 = await zip.file('ppt/theme/theme1.xml')!.async('string');
    const theme2 = await zip.file('ppt/theme/theme2.xml')!.async('string');
    expect(theme2).toBe(theme1);

    const relationships = await zip
      .file('ppt/notesMasters/_rels/notesMaster1.xml.rels')!
      .async('string');
    expect(relationships).toContain('Target="../theme/theme2.xml"');
    expect(await zip.file('[Content_Types].xml')!.async('string')).toContain(
      'PartName="/ppt/theme/theme2.xml"',
    );

    const notesXml = await Promise.all(
      [
        'ppt/notesMasters/notesMaster1.xml',
        'ppt/notesSlides/notesSlide1.xml',
        'ppt/notesSlides/notesSlide2.xml',
      ].map((part) => zip.file(part)!.async('string')),
    );
    expect(notesXml.join(' ')).toContain('first note');
    expect(notesXml.join(' ')).toContain('second note');

    const fieldIds = notesXml
      .flatMap((xml) => [...xml.matchAll(/<a:fld\b[^>]*\bid="([^"]+)"/g)])
      .map((match) => match[1]);
    const creationIds = notesXml
      .flatMap((xml) => [...xml.matchAll(/<p14:creationId\b[^>]*\bval="(\d+)"/g)])
      .map((match) => match[1]);
    expect(new Set(fieldIds).size).toBe(fieldIds.length);
    expect(new Set(creationIds).size).toBe(creationIds.length);

    expect(
      await validateGeneratedOfficeFiles([{ name: 'repair-notes.pptx', path: filePath }], log),
    ).toEqual([]);
    expect(
      await repairGeneratedPowerPointFiles([{ name: 'repair-notes.pptx', path: filePath }], log),
    ).toEqual([]);
  });

  test('leaves a presentation without the known notes defects byte-for-byte unchanged', async () => {
    const filePath = await writePackage('unchanged.pptx', {
      'ppt/slides/slide1.xml': slide(shape(2, 'Shape', 100, 100)),
    });
    const before = await fsp.readFile(filePath);

    expect(
      await repairGeneratedPowerPointFiles([{ name: 'unchanged.pptx', path: filePath }], log),
    ).toEqual([]);
    expect(await fsp.readFile(filePath)).toEqual(before);
  });

  test('reports a repair exception so Nova can retry without withholding the file', async () => {
    const filePath = path.join(tmpDir, 'broken-repair.pptx');
    await fsp.writeFile(filePath, 'PK\u0003\u0004 truncated');

    expect(
      await repairGeneratedPowerPointFiles(
        [{ name: 'broken-repair.pptx', path: filePath }],
        log,
      ),
    ).toEqual([{ name: 'broken-repair.pptx', repairs: [], failed: true }]);
    expect(await fsp.readFile(filePath, 'utf8')).toBe('PK\u0003\u0004 truncated');
  });
});

describe('validateGeneratedOfficeFiles', () => {
  test('ignores non-Office outputs', async () => {
    const filePath = path.join(tmpDir, 'notes.txt');
    await fsp.writeFile(filePath, 'not an office file');

    expect(await validateGeneratedOfficeFiles([{ name: 'notes.txt', path: filePath }], log)).toEqual(
      [],
    );
  });

  test('turns unreadable or missing Office packages into retryable findings', async () => {
    const filePath = path.join(tmpDir, 'truncated.xlsx');
    await fsp.writeFile(filePath, 'PK\u0003\u0004 truncated');

    const results = await validateGeneratedOfficeFiles(
      [
        { name: 'truncated.xlsx', path: filePath },
        { name: 'missing.pptx', path: path.join(tmpDir, 'missing.pptx') },
      ],
      log,
    );

    expect(results).toHaveLength(2);
    expect(results.every((result) => result.issues[0].rule === 'Office package could not be validated'))
      .toBe(true);
  });
});

describe('formatOfficeValidationReport', () => {
  test('returns an empty string when nothing is wrong', () => {
    expect(formatOfficeValidationReport([])).toBe('');
  });

  test('collapses a repeated defect and prints its guidance once', () => {
    const issues = Array.from({ length: 11 }, (_, index) => ({
      rule: 'internal hyperlinks written as External relationships',
      part: `xl/worksheets/sheet${index + 1}.xml`,
      detail: '1 at A30',
      guidance: 'Write in-sheet links as a location.',
    }));

    const report = formatOfficeValidationReport([{ name: 'book.xlsx', issues }]);

    expect(report).toContain('11 part(s)');
    expect(report).toContain('and 7 more part(s)');
    expect(report.match(/Write in-sheet links as a location\./g)).toHaveLength(1);
    expect(report.split('\n').length).toBeLessThan(15);
  });

  test('emits a bounded machine-readable retry signal', () => {
    const report = formatOfficeValidationReport([
      {
        name: 'deck.pptx',
        issues: [
          {
            rule: 'notes master shares a slide-master theme',
            part: 'ppt/notesMasters/_rels/notesMaster1.xml.rels',
            detail: 'Target="../theme/theme1.xml" resolves to ppt/theme/theme1.xml',
            guidance: 'Use a dedicated theme.',
          },
        ],
      },
    ]);
    const signalLine = report
      .split('\n')
      .find((line) => line.startsWith('[NOVA_ARTIFACT_RETRY] '));

    expect(signalLine).toBeDefined();
    expect(JSON.parse(signalLine!.slice('[NOVA_ARTIFACT_RETRY] '.length))).toEqual({
      version: 1,
      files: [
        {
          name: 'deck.pptx',
          format: 'pptx',
          reasons: ['notes master shares a slide-master theme'],
        },
      ],
    });
  });

  test('signals a repair exception even without validation findings', () => {
    const report = formatOfficeValidationReport([], [
      { name: 'deck.pptx', repairs: [], failed: true },
    ]);

    expect(report).toContain('[NOVA_ARTIFACT_RETRY]');
    expect(report).toContain('automatic PowerPoint repair failed');
  });
});
