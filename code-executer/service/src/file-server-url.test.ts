import { describe, expect, test } from 'bun:test';
import { buildFileServerObjectUrl } from './file-server-url';

const sessionId = 'session_id-1234567890';
const fileId = 'file_id-1234567890123';

describe('buildFileServerObjectUrl', () => {
  test('builds an object URL from server-owned origin and validated identifiers', () => {
    expect(
      buildFileServerObjectUrl('http://file-server:3000', sessionId, fileId),
    ).toBe(`http://file-server:3000/sessions/${sessionId}/objects/${fileId}`);
  });

  test('builds the metadata endpoint without preserving base URL query or fragment state', () => {
    expect(
      buildFileServerObjectUrl(
        'https://file-server.example/internal?debug=true#fragment',
        sessionId,
        fileId,
        'metadata',
      ),
    ).toBe(
      `https://file-server.example/sessions/${sessionId}/objects/${fileId}/metadata`,
    );
  });

  test.each([
    ['session ID', '//attacker.example/x', fileId],
    ['session ID', `${sessionId}?redirect=1`, fileId],
    ['file ID', sessionId, '../admin/delete-all'],
    ['file ID', sessionId, `${fileId}#fragment`],
  ])(
    'rejects an unsafe %s before constructing the URL',
    (_label, unsafeSessionId, unsafeFileId) => {
      expect(() =>
        buildFileServerObjectUrl(
          'http://file-server:3000',
          unsafeSessionId,
          unsafeFileId,
        ),
      ).toThrow(TypeError);
    },
  );
});
