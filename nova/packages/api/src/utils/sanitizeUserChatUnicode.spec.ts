import { sanitizeUserChatUnicode } from './sanitizeUserChatUnicode';

describe('sanitizeUserChatUnicode', () => {
  it('applies NFKC compatibility normalization', () => {
    expect(sanitizeUserChatUnicode('\uFF21')).toBe('A');
  });

  it('removes null and DEL', () => {
    expect(sanitizeUserChatUnicode('a\u0000b\u007fc')).toBe('abc');
  });

  it('removes C1 controls', () => {
    expect(sanitizeUserChatUnicode(`x\u0085y`)).toBe('xy');
  });

  it('preserves tab, newline, and carriage return', () => {
    expect(sanitizeUserChatUnicode('a\tb\nc\rd')).toBe('a\tb\nc\rd');
  });

  it('removes bidi embedding and override characters', () => {
    const lrm = '\u200e';
    const rlm = '\u200f';
    const pdf = '\u202c';
    const rlo = '\u202e';
    const alm = '\u061c';
    const fsi = '\u2068';
    const pdi = '\u2069';
    expect(sanitizeUserChatUnicode(`safe${lrm}text`)).toBe('safetext');
    expect(sanitizeUserChatUnicode(`x${rlm}y`)).toBe('xy');
    expect(sanitizeUserChatUnicode(`x${pdf}y`)).toBe('xy');
    expect(sanitizeUserChatUnicode(`x${rlo}y`)).toBe('xy');
    expect(sanitizeUserChatUnicode(`x${alm}y`)).toBe('xy');
    expect(sanitizeUserChatUnicode(`x${fsi}y${pdi}z`)).toBe('xyz');
  });

  it('is idempotent for clean ASCII', () => {
    const s = 'Hello world 123';
    expect(sanitizeUserChatUnicode(sanitizeUserChatUnicode(s))).toBe(s);
  });
});
