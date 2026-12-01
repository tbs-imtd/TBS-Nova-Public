import { isSafeUrl, normalizeChatMarkdown } from '~/utils/markdown';

describe('isSafeUrl', () => {
  it.each([
    ['https://example.com', true],
    ['http://example.com/path', true],
    ['mailto:user@example.com', true],
    ['tel:+1234567890', true],
    ['/local/path', true],
    ['./relative', true],
    ['../parent', true],
    ['#section', true],
    ['//external.example/path', false],
    ['javascript:alert(1)', false],
    ['data:text/html,<b>x</b>', false],
    ['blob:https://example.com/id', false],
    ['file:///etc/passwd', false],
    ['', false],
    ['not a url', false],
  ])('validates %j as %s', (url, expected) => {
    expect(isSafeUrl(url)).toBe(expected);
  });
});

describe('normalizeChatMarkdown', () => {
  test('removes a model-added list marker from document headings', () => {
    expect(normalizeChatMarkdown('- # Heading\n  Body')).toBe('# Heading\nBody');
  });

  test('leaves normal markdown unchanged', () => {
    const content = '# Heading\n\nBody';
    expect(normalizeChatMarkdown(content)).toBe(content);
  });
});
