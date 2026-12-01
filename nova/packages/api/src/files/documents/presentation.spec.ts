import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  PRESENTATION_PREVIEW_MAX_INPUT_BYTES,
  PRESENTATION_PREVIEW_MAX_PENDING_CONVERSIONS,
  renderPresentationPdf,
  resetPresentationRendererForTests,
} from './presentation';

jest.mock('node:child_process', () => ({ spawn: jest.fn() }));
jest.mock('node:fs/promises', () => ({
  mkdir: jest.fn(),
  mkdtemp: jest.fn(),
  readFile: jest.fn(),
  rm: jest.fn(),
  stat: jest.fn(),
  writeFile: jest.fn(),
}));

const mockSpawn = jest.mocked(spawn);
const mockMkdir = jest.mocked(mkdir);
const mockMkdtemp = jest.mocked(mkdtemp);
const mockReadFile = jest.mocked(readFile);
const mockRm = jest.mocked(rm);
const mockStat = jest.mocked(stat);
const mockWriteFile = jest.mocked(writeFile);

function successfulProcess() {
  const processHandle = new EventEmitter() as EventEmitter & {
    stderr: EventEmitter;
    kill: jest.Mock;
  };
  processHandle.stderr = new EventEmitter();
  processHandle.kill = jest.fn();
  setImmediate(() => processHandle.emit('exit', 0));
  return processHandle;
}

function controlledProcess() {
  const processHandle = new EventEmitter() as EventEmitter & {
    stderr: EventEmitter;
    kill: jest.Mock;
  };
  processHandle.stderr = new EventEmitter();
  processHandle.kill = jest.fn();
  return processHandle;
}

describe('presentation PDF renderer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetPresentationRendererForTests();
    delete process.env.PRESENTATION_PREVIEW_RENDERER;
    mockMkdtemp.mockResolvedValue('/tmp/nova-presentation-test');
    mockMkdir.mockResolvedValue(undefined);
    mockWriteFile.mockResolvedValue(undefined);
    mockRm.mockResolvedValue(undefined);
    mockStat.mockResolvedValue({ size: 8 } as Awaited<ReturnType<typeof stat>>);
  });

  test('uses the text fallback without probing LibreOffice when explicitly disabled', async () => {
    process.env.PRESENTATION_PREVIEW_RENDERER = 'text';

    await expect(renderPresentationPdf(Buffer.from('pptx'))).resolves.toBeNull();
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  test('fails closed to text fallback for an invalid renderer mode', async () => {
    process.env.PRESENTATION_PREVIEW_RENDERER = 'remote';

    await expect(renderPresentationPdf(Buffer.from('pptx'))).resolves.toBeNull();
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  test('rejects oversized inputs before starting a process', async () => {
    const oversized = Buffer.alloc(PRESENTATION_PREVIEW_MAX_INPUT_BYTES + 1);

    await expect(renderPresentationPdf(oversized)).resolves.toBeNull();
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  test('uses an isolated macro-disabled profile and always cleans it up', async () => {
    const pdf = Buffer.from('%PDF-1.7');
    mockSpawn.mockImplementation(() => successfulProcess() as never);
    mockReadFile.mockResolvedValue(pdf);

    await expect(renderPresentationPdf(Buffer.from('pptx'))).resolves.toEqual(pdf);
    const profileUserDirectory = join('/tmp/nova-presentation-test', 'profile', 'user');
    expect(mockMkdir).toHaveBeenCalledWith(profileUserDirectory, {
      recursive: true,
    });
    expect(mockWriteFile).toHaveBeenCalledWith(
      join(profileUserDirectory, 'registrymodifications.xcu'),
      expect.stringContaining('MacroSecurityLevel'),
    );
    expect(mockSpawn).toHaveBeenLastCalledWith(
      'soffice',
      expect.arrayContaining([
        '--headless',
        '--safe-mode',
        '-env:UserInstallation=file:///tmp/nova-presentation-test/profile',
      ]),
      expect.objectContaining({ stdio: ['ignore', 'ignore', 'pipe'] }),
    );
    expect(mockRm).toHaveBeenCalledWith('/tmp/nova-presentation-test', {
      recursive: true,
      force: true,
    });
  });

  test('rejects malformed converter output and still cleans up', async () => {
    mockSpawn.mockImplementation(() => successfulProcess() as never);
    mockReadFile.mockResolvedValue(Buffer.from('not-a-pdf'));
    mockStat.mockResolvedValue({ size: 9 } as Awaited<ReturnType<typeof stat>>);

    await expect(renderPresentationPdf(Buffer.from('pptx'))).resolves.toBeNull();
    expect(mockRm).toHaveBeenCalledWith('/tmp/nova-presentation-test', {
      recursive: true,
      force: true,
    });
  });

  test('falls back immediately when the bounded conversion queue is full', async () => {
    const pdf = Buffer.from('%PDF-1.7');
    const conversionProcesses: ReturnType<typeof controlledProcess>[] = [];
    mockSpawn
      .mockImplementationOnce(() => successfulProcess() as never)
      .mockImplementation(() => {
        const processHandle = controlledProcess();
        conversionProcesses.push(processHandle);
        return processHandle as never;
      });
    mockReadFile.mockResolvedValue(pdf);

    const accepted = Array.from({ length: PRESENTATION_PREVIEW_MAX_PENDING_CONVERSIONS }, () =>
      renderPresentationPdf(Buffer.from('pptx')),
    );
    await expect(renderPresentationPdf(Buffer.from('pptx'))).resolves.toBeNull();

    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(conversionProcesses).toHaveLength(1);
    conversionProcesses[0].emit('exit', 0);
    await expect(accepted[0]).resolves.toEqual(pdf);

    await new Promise((resolve) => setImmediate(resolve));
    expect(conversionProcesses).toHaveLength(2);
    conversionProcesses[1].emit('exit', 0);
    await expect(accepted[1]).resolves.toEqual(pdf);
  });
});
