import { clearChatPrefill, readChatPrefill, writeChatPrefill } from '../chat';

describe('chat prefill storage', () => {
  const storageErrorWindow = Object.create(window) as Window;
  Object.defineProperty(storageErrorWindow, 'sessionStorage', {
    get(): Storage {
      throw new DOMException('Storage is disabled', 'SecurityError');
    },
  });

  test('treats unavailable storage as an empty handoff', () => {
    expect(readChatPrefill(storageErrorWindow)).toBe('');
    expect(writeChatPrefill(storageErrorWindow, 'Review this draft')).toBe(false);
    expect(() => clearChatPrefill(storageErrorWindow)).not.toThrow();
  });

  test('reads, writes, and clears an available handoff', () => {
    expect(writeChatPrefill(window, '  Review this draft  ')).toBe(true);
    expect(readChatPrefill()).toBe('Review this draft');

    clearChatPrefill();

    expect(readChatPrefill()).toBe('');
  });
});
