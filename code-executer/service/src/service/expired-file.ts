import axios from 'axios';
import { buildFileServerObjectUrl } from '../file-server-url';
import { internalServiceHeaders } from '../internal-service-auth';

/** A missing ownership cache is not proof of deletion; ask the authenticated file server. */
export async function isAbsentSessionObject(
  baseUrl: string,
  sessionId: string,
  fileId: string | undefined,
  method: string,
  cachedSessionKey: string | null,
): Promise<boolean> {
  if (
    cachedSessionKey != null ||
    method !== 'DELETE' ||
    fileId == null ||
    fileId === ''
  ) {
    return false;
  }
  const response = await axios.get(
    buildFileServerObjectUrl(baseUrl, sessionId, fileId, 'metadata'),
    {
      headers: internalServiceHeaders({ Accept: 'application/json' }),
      timeout: 5000,
      maxRedirects: 0,
      maxContentLength: 64 * 1024,
      validateStatus: (status) => status === 200 || status === 404,
    },
  );
  return response.status === 404;
}
