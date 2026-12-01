import { FileSources, megabyte, fileConfig as defaultFileConfig } from 'librechat-data-provider';
import type { EndpointFileConfig, FileConfig } from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import { validateFiles } from '../files';

const supportedMimeTypes = defaultFileConfig.endpoints.default.supportedMimeTypes;

function makeEndpointConfig(overrides: Partial<EndpointFileConfig> = {}): EndpointFileConfig {
  return {
    fileLimit: 10,
    fileSizeLimit: 25 * megabyte,
    totalSizeLimit: 100 * megabyte,
    supportedMimeTypes,
    disabled: false,
    ...overrides,
  };
}

function makeFile(name: string, type: string, size: number): File {
  const content = new ArrayBuffer(size);
  return new File([content], name, { type });
}

function makeExtendedFile(overrides: Partial<ExtendedFile> = {}): ExtendedFile {
  return {
    file_id: 'ext-1',
    size: 1024,
    progress: 1,
    type: 'application/pdf',
    ...overrides,
  };
}

describe('validateFiles', () => {
  let setError: jest.Mock;
  let files: Map<string, ExtendedFile>;
  let endpointFileConfig: EndpointFileConfig;
  const fileConfig: FileConfig | null = null;

  beforeEach(() => {
    setError = jest.fn();
    files = new Map();
    endpointFileConfig = makeEndpointConfig();
  });

  it('returns true when all checks pass', () => {
    const fileList = [makeFile('doc.pdf', 'application/pdf', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
    expect(setError).not.toHaveBeenCalled();
  });

  it('rejects when endpoint is disabled', () => {
    endpointFileConfig = makeEndpointConfig({ disabled: true });
    const fileList = [makeFile('doc.pdf', 'application/pdf', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_ui_attach_error_disabled');
  });

  it('rejects empty files (zero bytes)', () => {
    const fileList = [makeFile('empty.pdf', 'application/pdf', 0)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_error_files_empty');
  });

  it('rejects when fileLimit would be exceeded', () => {
    endpointFileConfig = makeEndpointConfig({ fileLimit: 3 });
    files = new Map([
      ['f1', makeExtendedFile({ file_id: 'f1', filename: 'one.pdf', size: 2048 })],
      ['f2', makeExtendedFile({ file_id: 'f2', filename: 'two.pdf', size: 3072 })],
    ]);
    const fileList = [
      makeFile('a.pdf', 'application/pdf', 1024),
      makeFile('b.pdf', 'application/pdf', 2048),
    ];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_error_files_upload_limit 3');
  });

  it('allows upload when exactly at fileLimit boundary', () => {
    endpointFileConfig = makeEndpointConfig({ fileLimit: 3 });
    files = new Map([
      ['f1', makeExtendedFile({ file_id: 'f1', filename: 'one.pdf', size: 2048 })],
      ['f2', makeExtendedFile({ file_id: 'f2', filename: 'two.pdf', size: 3072 })],
    ]);
    const fileList = [makeFile('a.pdf', 'application/pdf', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
  });

  it('rejects unsupported MIME type', () => {
    const fileList = [makeFile('data.xyz', 'application/x-unknown', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith(
      'com_error_files_upload_unsupported application/x-unknown',
    );
  });

  it('infers empty browser MIME for HTML files and allows raw source upload', () => {
    const fileList = [makeFile('page.html', '', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
    expect(fileList[0].type).toBe('text/html');
    expect(setError).not.toHaveBeenCalled();
  });

  it('infers generic browser MIME for HTML files and allows raw source upload', () => {
    const fileList = [makeFile('page.htm', 'application/octet-stream', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
    expect(fileList[0].type).toBe('text/html');
    expect(setError).not.toHaveBeenCalled();
  });

  it('normalizes Windows ZIP MIME type before validation', () => {
    const fileList = [makeFile('archive.zip', 'application/x-zip-compressed', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
    expect(fileList[0].type).toBe('application/zip');
    expect(setError).not.toHaveBeenCalled();
  });

  it('infers ZIP MIME type when the browser does not provide one', () => {
    const fileList = [makeFile('archive.zip', '', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
    expect(fileList[0].type).toBe('application/zip');
    expect(setError).not.toHaveBeenCalled();
  });

  it('rejects when file size equals fileSizeLimit (>= comparison)', () => {
    const limit = 5 * megabyte;
    endpointFileConfig = makeEndpointConfig({ fileSizeLimit: limit });
    const fileList = [makeFile('exact.pdf', 'application/pdf', limit)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith(`com_error_files_upload_too_large ${limit / megabyte}`);
  });

  it('allows file just under fileSizeLimit', () => {
    const limit = 5 * megabyte;
    endpointFileConfig = makeEndpointConfig({ fileSizeLimit: limit });
    const fileList = [makeFile('under.pdf', 'application/pdf', limit - 1)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
  });

  it('rejects when totalSizeLimit would be exceeded', () => {
    const limit = 10 * megabyte;
    endpointFileConfig = makeEndpointConfig({ totalSizeLimit: limit });
    files = new Map([['f1', makeExtendedFile({ file_id: 'f1', size: 6 * megabyte })]]);
    const fileList = [makeFile('big.pdf', 'application/pdf', 5 * megabyte)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith(
      `com_error_files_upload_total_too_large ${limit / megabyte}`,
    );
  });

  it('allows when totalSizeLimit is exactly met', () => {
    const limit = 10 * megabyte;
    endpointFileConfig = makeEndpointConfig({ totalSizeLimit: limit });
    files = new Map([['f1', makeExtendedFile({ file_id: 'f1', size: 5 * megabyte })]]);
    const fileList = [makeFile('fits.pdf', 'application/pdf', 5 * megabyte)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(true);
  });

  it('rejects duplicate files', () => {
    files = new Map([
      [
        'f1',
        makeExtendedFile({
          file_id: 'f1',
          file: makeFile('doc.pdf', 'application/pdf', 1024),
          filename: 'doc.pdf',
          size: 1024,
          type: 'application/pdf',
        }),
      ],
    ]);
    const fileList = [makeFile('doc.pdf', 'application/pdf', 1024)];
    const result = validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(result).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_error_files_dupe');
  });

  it('allows unrelated PDFs when existing attachments have matching metadata', () => {
    endpointFileConfig = makeEndpointConfig({ fileLimit: 20 });
    files = new Map([
      ['f1', makeExtendedFile({ file_id: 'f1', filename: 'existing.pdf' })],
      ['f2', makeExtendedFile({ file_id: 'f2', filename: 'existing.pdf' })],
    ]);
    const fileList = [makeFile('new.pdf', 'application/pdf', 1024)];

    expect(validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig })).toBe(true);
    expect(setError).not.toHaveBeenCalled();
  });

  it('rejects duplicates within the new selection', () => {
    const fileList = [
      makeFile('doc.pdf', 'application/pdf', 1024),
      makeFile('doc.pdf', 'application/pdf', 1024),
    ];

    expect(validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig })).toBe(
      false,
    );
    expect(setError).toHaveBeenCalledWith('com_error_files_dupe');
  });

  it('rejects a reloaded agent context document using its original upload metadata', () => {
    files.set(
      'f1',
      makeExtendedFile({
        filename: 'doc.pdf',
        size: 42,
        type: 'text/plain',
        metadata: { originalFile: { filename: 'doc.pdf', bytes: 1024, type: 'application/pdf' } },
      }),
    );
    expect(
      validateFiles({
        files,
        fileList: [makeFile('doc.pdf', 'application/pdf', 1024)],
        setError,
        endpointFileConfig,
        fileConfig,
      }),
    ).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_error_files_dupe');
  });

  it('uses browser metadata after a context upload response changes the MIME type', () => {
    const original = makeFile('doc.pdf', 'application/pdf', 1024);
    files.set('f1', makeExtendedFile({ file: original, type: 'text/plain' }));
    expect(
      validateFiles({ files, fileList: [original], setError, endpointFileConfig, fileConfig }),
    ).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_error_files_dupe');
  });

  it('rejects legacy context filenames without blocking unrelated documents', () => {
    files.set(
      'f1',
      makeExtendedFile({
        filename: 'doc.pdf',
        size: 42,
        type: 'text/plain',
        source: FileSources.text,
      }),
    );
    expect(
      validateFiles({
        files,
        fileList: [makeFile('doc.pdf', 'application/pdf', 1024)],
        setError,
        endpointFileConfig,
        fileConfig,
      }),
    ).toBe(false);
    expect(setError).toHaveBeenCalledWith('com_error_files_dupe');
    setError.mockClear();
    expect(
      validateFiles({
        files,
        fileList: [makeFile('other.pdf', 'application/pdf', 1024)],
        setError,
        endpointFileConfig,
        fileConfig,
      }),
    ).toBe(true);
    expect(setError).not.toHaveBeenCalled();
  });

  it('allows different-size originals when context upload metadata is available', () => {
    files.set(
      'f1',
      makeExtendedFile({
        filename: 'doc.pdf',
        size: 42,
        type: 'text/plain',
        source: FileSources.text,
        metadata: { originalFile: { filename: 'doc.pdf', bytes: 1024, type: 'application/pdf' } },
      }),
    );
    expect(
      validateFiles({
        files,
        fileList: [makeFile('doc.pdf', 'application/pdf', 2048)],
        setError,
        endpointFileConfig,
        fileConfig,
      }),
    ).toBe(true);
    expect(setError).not.toHaveBeenCalled();
  });

  it('enforces check ordering: disabled before fileLimit', () => {
    endpointFileConfig = makeEndpointConfig({ disabled: true, fileLimit: 1 });
    files = new Map([['f1', makeExtendedFile({ file_id: 'f1', filename: 'existing.pdf' })]]);
    const fileList = [makeFile('doc.pdf', 'application/pdf', 1024)];
    validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(setError).toHaveBeenCalledWith('com_ui_attach_error_disabled');
  });

  it('enforces check ordering: fileLimit before fileSizeLimit', () => {
    const limit = 1;
    endpointFileConfig = makeEndpointConfig({ fileLimit: 1, fileSizeLimit: limit });
    files = new Map([['f1', makeExtendedFile({ file_id: 'f1', filename: 'existing.pdf' })]]);
    const fileList = [makeFile('huge.pdf', 'application/pdf', limit)];
    validateFiles({ files, fileList, setError, endpointFileConfig, fileConfig });
    expect(setError).toHaveBeenCalledWith('com_error_files_upload_limit 1');
  });
});
