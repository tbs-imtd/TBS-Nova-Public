import { ContentTypes } from 'librechat-data-provider';
import { prependFileContext } from '../client';

describe('prependFileContext', () => {
  it('prepends file context to string content', () => {
    const message = { content: 'Question text' };

    prependFileContext(message, 'File context');

    expect(message.content).toBe('File context\nQuestion text');
  });

  it('prepends file context to an existing text part', () => {
    const message = {
      content: [
        { type: 'image_url', image_url: 'https://example.test/image.png' },
        { type: ContentTypes.TEXT, text: 'Question text' },
      ],
    };

    prependFileContext(message, 'File context');

    expect(message.content[1]).toEqual({
      type: ContentTypes.TEXT,
      text: 'File context\nQuestion text',
    });
  });

  it('adds a text part when no text part exists', () => {
    const message = {
      content: [{ type: 'image_url', image_url: 'https://example.test/image.png' }],
    };

    prependFileContext(message, 'File context');

    expect(message.content[0]).toEqual({ type: ContentTypes.TEXT, text: 'File context' });
  });

  it('ignores empty file context', () => {
    const message = { content: 'Question text' };

    prependFileContext(message, '');

    expect(message.content).toBe('Question text');
  });
});
