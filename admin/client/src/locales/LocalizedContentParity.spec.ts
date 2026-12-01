import {
  enContent as faqEnContent,
  frContent as faqFrContent,
  getEnContent as getEnFAQContent,
  getFrContent as getFrFAQContent,
} from '~/content/faq';
import {
  enContent as learningEnContent,
  frContent as learningFrContent,
  getEnContent,
  getFrContent,
} from '~/content/learning';

function expectSameShape(english: unknown, french: unknown, location: string): void {
  if (Array.isArray(english) || Array.isArray(french)) {
    expect(Array.isArray(french)).toBe(Array.isArray(english));

    const englishArray = english as unknown[];
    const frenchArray = french as unknown[];
    expect(frenchArray).toHaveLength(englishArray.length);

    englishArray.forEach((value, index) =>
      expectSameShape(value, frenchArray[index], `${location}[${index}]`),
    );
    return;
  }

  if (english && typeof english === 'object') {
    expect(french).toBeTruthy();
    expect(typeof french).toBe('object');

    const englishRecord = english as Record<string, unknown>;
    const frenchRecord = french as Record<string, unknown>;
    const englishKeys = Object.keys(englishRecord).sort();
    const frenchKeys = Object.keys(frenchRecord).sort();

    expect(frenchKeys).toEqual(englishKeys);
    englishKeys.forEach((key) =>
      expectSameShape(englishRecord[key], frenchRecord[key], `${location}.${key}`),
    );
  }
}

describe('localized content parity', () => {
  it('keeps FAQ content structurally aligned between English and French', () => {
    expectSameShape(faqEnContent, faqFrContent, 'faq');
  });

  it('keeps Protected B-enabled FAQ content structurally aligned between English and French', () => {
    expectSameShape(getEnFAQContent(true), getFrFAQContent(true), 'faqProtectedBEnabled');
  });

  it('keeps Learning Hub content structurally aligned between English and French', () => {
    expectSameShape(learningEnContent, learningFrContent, 'learning');
  });

  it('keeps Protected B-enabled Learning Hub content structurally aligned between English and French', () => {
    expectSameShape(getEnContent(true), getFrContent(true), 'learningProtectedBEnabled');
  });
});
