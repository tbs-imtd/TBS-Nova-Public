import { enContent, frContent, getFAQContent } from '..';

const contentText = (content: typeof enContent) => JSON.stringify(content);

describe('FAQ content', () => {
  it('returns French content for fr locales', () => {
    expect(getFAQContent({ langcode: 'fr-CA' }).title).toBe(frContent.title);
  });

  it('returns English content for non-fr locales', () => {
    expect(getFAQContent({ langcode: 'en-CA' }).title).toBe(enContent.title);
  });

  it('returns Unclassified-only FAQ guidance when Protected B is disabled', () => {
    const disabledText = contentText(
      getFAQContent({ langcode: 'en-CA', protectedBEnabled: false }),
    );

    expect(disabledText).toContain('Nova is approved for **Unclassified** information only');
    expect(disabledText).toContain('Do not upload files containing Protected or classified');
  });

  it('returns Protected B FAQ guidance when Protected B is enabled', () => {
    const enabledText = contentText(getFAQContent({ langcode: 'en-CA', protectedBEnabled: true }));

    expect(enabledText).toContain('Protected B workflow with the Protected B agent selected');
    expect(enabledText).toContain('Protected A and Protected B files');
    expect(enabledText).toContain('Unclassified chat can become a Protected B chat');
    expect(enabledText).toContain('cannot be downgraded back to Unclassified');
    expect(enabledText).toContain('Unclassified');
    expect(enabledText).toContain('Protected A');
    expect(enabledText).toContain('Protected B');
    expect(enabledText).toContain('Cabinet Confidences');
    expect(enabledText).toContain('Litigation Privilege');
    expect(enabledText).toContain('Negotiations Confidence');
    expect(enabledText).toContain('Solicitor-Client Privilege');
    expect(enabledText).toContain('Secret');
  });

  it('keeps category ids aligned between English and French', () => {
    const enIds = enContent.categories.map((category) => category.id);
    const frIds = frContent.categories.map((category) => category.id);
    expect(frIds).toEqual(enIds);
    expect(enIds.length).toBeGreaterThan(0);
  });

  it('keeps item ids aligned within each category', () => {
    for (const enCategory of enContent.categories) {
      const frCategory = frContent.categories.find((category) => category.id === enCategory.id);
      expect(frCategory).toBeDefined();
      const enItemIds = enCategory.items.map((item) => item.id);
      const frItemIds = frCategory?.items.map((item) => item.id);
      expect(frItemIds).toEqual(enItemIds);
    }
  });

  it('includes support placeholder in contact description for both locales', () => {
    expect(enContent.contactDescription).toContain('{{SUPPORT_TEAMS_CHANNEL}}');
    expect(frContent.contactDescription).toContain('{{SUPPORT_TEAMS_CHANNEL}}');
  });
});
