import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logger } from '@librechat/data-schemas';
import { PRESENTATION_PREVIEW_VERSION } from 'librechat-data-provider';

export { PRESENTATION_PREVIEW_VERSION };
export const PRESENTATION_PREVIEW_MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const PRESENTATION_PREVIEW_MAX_OUTPUT_BYTES = 50 * 1024 * 1024;
export const PRESENTATION_PREVIEW_TIMEOUT_MS = 30_000;
export const PRESENTATION_PREVIEW_MAX_PENDING_CONVERSIONS = 2;

const MACRO_DISABLED_PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
  </item>
</oor:items>`;

let binaryProbe: Promise<string | null> | null = null;
let conversionQueue: Promise<void> = Promise.resolve();
let pendingConversionCount = 0;

function conversionFailureReason(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unknown';
  }
  if (error.message.startsWith('conversion-timeout-')) {
    return 'timeout';
  }
  if (error.message.startsWith('conversion-exit-')) {
    return 'process-exit';
  }
  return 'process-error';
}

function isPresentationRenderingDisabled(): boolean {
  const mode = process.env.PRESENTATION_PREVIEW_RENDERER?.trim().toLowerCase();
  if (!mode || mode === 'libreoffice') {
    return false;
  }
  if (mode !== 'text') {
    logger.warn('[presentation-preview] invalid renderer mode; using text fallback');
  }
  return true;
}

function runProcess(
  binary: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const processHandle = spawn(binary, args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    processHandle.stderr?.on('data', (chunk) => {
      stderr += String(chunk).slice(0, 2_000);
    });
    const timer = setTimeout(() => {
      processHandle.kill('SIGKILL');
      reject(new Error(`conversion-timeout-${timeoutMs}`));
    }, timeoutMs);
    processHandle.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    processHandle.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`conversion-exit-${code}: ${stderr}`));
    });
  });
}

async function findLibreOfficeBinary(): Promise<string | null> {
  if (isPresentationRenderingDisabled()) {
    return null;
  }
  if (binaryProbe) {
    return binaryProbe;
  }
  binaryProbe = (async () => {
    for (const candidate of ['soffice', 'libreoffice']) {
      try {
        await runProcess(
          candidate,
          ['--version'],
          { PATH: process.env.PATH ?? '', HOME: tmpdir() },
          5_000,
        );
        logger.info('[presentation-preview] LibreOffice renderer available');
        return candidate;
      } catch {
        continue;
      }
    }
    logger.warn('[presentation-preview] LibreOffice renderer unavailable; using text fallback');
    return null;
  })();
  return binaryProbe;
}

async function convertPresentation(buffer: Buffer): Promise<Buffer | null> {
  if (buffer.length > PRESENTATION_PREVIEW_MAX_INPUT_BYTES) {
    logger.warn('[presentation-preview] input exceeded conversion limit; using text fallback');
    return null;
  }
  const binary = await findLibreOfficeBinary();
  if (!binary) {
    return null;
  }

  const startedAt = Date.now();
  const tempDirectory = await mkdtemp(join(tmpdir(), 'nova-presentation-'));
  try {
    const inputPath = join(tempDirectory, 'input.pptx');
    const profileDirectory = join(tempDirectory, 'profile');
    const profilePath = `file://${profileDirectory.replace(/\\/g, '/')}`;
    const profileUserDirectory = join(profileDirectory, 'user');
    await mkdir(profileUserDirectory, { recursive: true });
    await writeFile(
      join(profileUserDirectory, 'registrymodifications.xcu'),
      MACRO_DISABLED_PROFILE,
    );
    await writeFile(inputPath, buffer);
    await runProcess(
      binary,
      [
        '--headless',
        '--safe-mode',
        '--norestore',
        '--nodefault',
        '--nolockcheck',
        '--nofirststartwizard',
        `-env:UserInstallation=${profilePath}`,
        '--convert-to',
        'pdf',
        '--outdir',
        tempDirectory,
        inputPath,
      ],
      {
        PATH: process.env.PATH ?? '',
        HOME: tempDirectory,
        TMPDIR: tempDirectory,
        DBUS_SESSION_BUS_ADDRESS: 'disabled:',
      },
      PRESENTATION_PREVIEW_TIMEOUT_MS,
    );
    const outputPath = join(tempDirectory, 'input.pdf');
    const output = await stat(outputPath);
    if (output.size > PRESENTATION_PREVIEW_MAX_OUTPUT_BYTES) {
      logger.warn('[presentation-preview] output exceeded storage limit; using text fallback');
      return null;
    }
    const pdf = await readFile(outputPath);
    if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      logger.warn('[presentation-preview] converter returned invalid output; using text fallback');
      return null;
    }
    logger.info(
      `[presentation-preview] conversion succeeded durationMs=${Date.now() - startedAt} bytes=${pdf.length}`,
    );
    return pdf;
  } catch (error) {
    logger.warn(
      `[presentation-preview] conversion failed durationMs=${Date.now() - startedAt} reason=${conversionFailureReason(error)}`,
    );
    return null;
  } finally {
    await rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Converts one presentation at a time per API process to bound LibreOffice memory usage. */
export function renderPresentationPdf(buffer: Buffer): Promise<Buffer | null> {
  if (pendingConversionCount >= PRESENTATION_PREVIEW_MAX_PENDING_CONVERSIONS) {
    logger.warn('[presentation-preview] conversion queue full; using text fallback');
    return Promise.resolve(null);
  }
  pendingConversionCount += 1;
  const result = conversionQueue.then(() => convertPresentation(buffer));
  conversionQueue = result.then(
    () => undefined,
    () => undefined,
  );
  void result.then(
    () => {
      pendingConversionCount -= 1;
    },
    () => {
      pendingConversionCount -= 1;
    },
  );
  return result;
}

export function resetPresentationRendererForTests(): void {
  binaryProbe = null;
  conversionQueue = Promise.resolve();
  pendingConversionCount = 0;
}
