import { isSafeImageUrl } from '../imageUrl';

describe('isSafeImageUrl', () => {
  test.each([
    ['https://example.com/image.png', true],
    ['http://example.com/image.png', true],
    ['blob:https://example.com/identifier', true],
    ['/images/image.png', true],
    ['data:image/png;base64,YWJj', true],
    ['data:image/svg+xml,<svg onload="alert(1)">', false],
    ['javascript:alert(1)', false],
    ['//attacker.example/image.png', false],
    ['/\\attacker.example/image.png', false],
    ['https://example.com\\image.png', false],
    ['https://example.com/image.png\njavascript:alert(1)', false],
    ['', false],
  ])('validates %s', (url, expected) => {
    expect(isSafeImageUrl(url)).toBe(expected);
  });
});
