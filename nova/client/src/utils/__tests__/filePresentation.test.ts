import {
  getArtifactFileSubtitle,
  getArtifactFileTypeLabel,
  getArtifactFilePresentation,
} from '../filePresentation';

const LOCALIZED_LABELS: Record<string, string> = {
  com_ui_file_type_word_document: 'Word document',
  com_ui_file_type_excel_workbook: 'Excel workbook',
  com_ui_file_type_powerpoint_presentation: 'PowerPoint presentation',
  com_ui_file_type_pdf_document: 'PDF document',
};

const localize = (key: string): string => LOCALIZED_LABELS[key] ?? key;

describe('getArtifactFilePresentation', () => {
  it.each([
    [
      'briefing.docx',
      'application/octet-stream',
      'word',
      'com_ui_file_type_word_document',
      '#185ABD',
    ],
    ['quarterly.results.XLSX', '', 'excel', 'com_ui_file_type_excel_workbook', '#107C41'],
    [
      'deck.pptx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'powerpoint',
      'com_ui_file_type_powerpoint_presentation',
      '#D24726',
    ],
    ['record.pdf', 'application/pdf', 'pdf', 'com_ui_file_type_pdf_document', '#D93025'],
  ])('recognizes %s', (filename, mimeType, expectedKind, expectedLabelKey, expectedFill) => {
    expect(getArtifactFilePresentation(filename, mimeType)).toMatchObject({
      kind: expectedKind,
      labelKey: expectedLabelKey,
      extension: filename.split('.').pop()?.toLowerCase(),
      fileType: { fill: expectedFill },
    });
  });

  it('uses a recognized MIME type when a legacy filename has no useful extension', () => {
    expect(
      getArtifactFilePresentation(
        'download.bin',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=binary',
      ),
    ).toMatchObject({
      kind: 'word',
      labelKey: 'com_ui_file_type_word_document',
      extension: undefined,
    });
  });

  it('preserves the generic artifact presentation for unrecognized files', () => {
    const presentation = getArtifactFilePresentation('archive.tar.gz', 'application/gzip');
    expect(presentation.kind).toBe('generic');
    expect(presentation.labelKey).toBeUndefined();
    expect(presentation.fileType).toMatchObject({ fill: '#2D305C', title: 'Code' });
  });
});

describe('artifact file labels', () => {
  it('combines the localized type, normalized extension, and action', () => {
    const presentation = getArtifactFilePresentation('PROJECT.XLSX');
    expect(getArtifactFileTypeLabel(presentation, localize)).toBe('Excel workbook (.xlsx)');
    expect(getArtifactFileSubtitle(presentation, 'Click to open', localize)).toBe(
      'Excel workbook (.xlsx) · Click to open',
    );
  });

  it('keeps the existing action-only subtitle for unrecognized files', () => {
    const presentation = getArtifactFilePresentation('archive.zip');
    expect(getArtifactFileTypeLabel(presentation, localize)).toBeUndefined();
    expect(getArtifactFileSubtitle(presentation, 'Click to open', localize)).toBe('Click to open');
  });
});
