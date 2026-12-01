const { TTSService } = require('./TTSService');

describe('TTSService.getVoice', () => {
  test('prefers a French-compatible voice when the requested language is French', async () => {
    const service = new TTSService();

    const voice = await service.getVoice(
      {
        voices: ['en-US-jenny', 'fr-CA-sylvie'],
      },
      'en-US-jenny',
      'fr-CA',
    );

    expect(voice).toBe('fr-CA-sylvie');
  });

  test('keeps the selected voice when it already matches the requested language', async () => {
    const service = new TTSService();

    const voice = await service.getVoice(
      {
        voices: ['fr-CA-sylvie', 'en-US-jenny'],
      },
      'fr-CA-sylvie',
      'fr-CA',
    );

    expect(voice).toBe('fr-CA-sylvie');
  });
});
