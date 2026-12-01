const DEFAULT_AZURE_BASE_PATH = 'images';

export type AzureBlobPathParams = {
  userId?: string;
  fileName: string;
  basePath?: string;
};

export type AzurePublicPathParams = AzureBlobPathParams & {
  fileId?: string | null;
};

export type AzureBlobLocator = {
  containerName?: string;
  blobPath: string;
};

const CONTENT_API_PATH_PATTERN = /(?:^|\/)api\/files\/[^/]+\/content\/?$/i;

const stripQuery = (value: string): string => value.split('?')[0].split('#')[0];

const trimSlashes = (value: string): string => value.replace(/^\/+|\/+$/g, '');

export function isAzureContentApiPath(locator: string): boolean {
  return CONTENT_API_PATH_PATTERN.test(stripQuery(locator.trim()));
}

export function buildAzureBlobPath({
  userId,
  fileName,
  basePath = DEFAULT_AZURE_BASE_PATH,
}: AzureBlobPathParams): string {
  const prefix = trimSlashes(basePath || DEFAULT_AZURE_BASE_PATH);
  if (!fileName) {
    throw new Error('Azure blob file name is required');
  }
  return userId ? `${prefix}/${userId}/${fileName}` : `${prefix}/${fileName}`;
}

export function buildAzurePublicPath({
  fileId,
  userId,
  fileName,
  basePath = DEFAULT_AZURE_BASE_PATH,
}: AzurePublicPathParams): string {
  if (fileId) {
    return `/api/files/${encodeURIComponent(fileId)}/content`;
  }
  return `/${buildAzureBlobPath({ userId, fileName, basePath })}`;
}

export function resolveAzureBlobLocator(
  locator: string,
  defaultContainerName: string,
): AzureBlobLocator {
  const trimmed = stripQuery(locator.trim());
  if (!trimmed) {
    throw new Error('Empty Azure blob locator');
  }
  if (isAzureContentApiPath(trimmed)) {
    throw new Error('Azure content API path cannot be resolved without storageKey');
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const url = new URL(trimmed);
    const [containerName, ...blobSegments] = url.pathname.split('/').filter(Boolean);
    if (!containerName || blobSegments.length === 0) {
      throw new Error('Invalid Azure blob URL');
    }
    return {
      containerName: decodeURIComponent(containerName),
      blobPath: decodeURIComponent(blobSegments.join('/')),
    };
  }

  return {
    containerName: defaultContainerName,
    blobPath: decodeURIComponent(trimSlashes(trimmed)),
  };
}
