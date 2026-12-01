import { isValidId } from './utils';

const encodeObjectId = (label: string, value: string): string => {
  if (!isValidId(value)) {
    throw new TypeError(`Invalid ${label}`);
  }

  return encodeURIComponent(value);
};

export const buildFileServerObjectUrl = (
  baseUrl: string,
  sessionId: string,
  fileId: string,
  resource?: 'metadata',
): string => {
  const url = new URL(baseUrl);
  const sessionPath = encodeObjectId('session ID', sessionId);
  const filePath = encodeObjectId('file ID', fileId);
  const resourcePath = resource == null ? '' : `/${resource}`;

  url.pathname = `/sessions/${sessionPath}/objects/${filePath}${resourcePath}`;
  url.search = '';
  url.hash = '';
  return url.toString();
};
