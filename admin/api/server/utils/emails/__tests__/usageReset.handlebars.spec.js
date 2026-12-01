const fs = require('fs');
const path = require('path');
const handlebars = require('handlebars');

const renderTemplate = (filename, payload) => {
  const source = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
  return handlebars.compile(source)(payload);
};

const previewPayload = {
  greetingName: 'Alex',
  supportEmail: 'support@example.com',
  appUrl: 'https://nova.example.com',
};

describe('usageReset email templates', () => {
  it('renders English followed by French with a shared bilingual app button', () => {
    const html = renderTemplate('usageReset.handlebars', previewPayload);

    expect(html).toContain('cid:nova-star-white.png');
    expect(html).toContain('TBS Nova');
    expect(html).toContain('SCT Nova');
    expect(html).toContain("bgcolor='#212121'");
    expect(html).toContain('Your token usage has been reset');
    expect(html).toContain('Votre utilisation des crédits a été réinitialisée');
    expect(html).toContain('Hello Alex,');
    expect(html).toContain('Bonjour Alex,');
    expect(html).toContain('We have reset your token usage');
    expect(html).toContain('Nous avons réinitialisé votre utilisation des crédits');
    expect(html).toContain('mailto:support@example.com');
    expect(html).toContain('Open TBS Nova');
    expect(html).toContain('Ouvrir SCT Nova');
    expect(html).toContain('https://nova.example.com');
    expect(html).toContain('TBS Nova Team');
    expect(html).toContain('Équipe SCT Nova');
    expect(html).not.toContain('power user');
    expect(html).not.toContain('top users');
    expect(html).not.toContain('Your active use of the platform');
    expect(html).not.toContain('All rights reserved');
    expect(html).not.toContain('&copy;');
    expect(html).not.toContain('principaux utilisateurs');
    expect(html).not.toContain('Votre utilisation active de la plateforme');
    expect(html).not.toContain('Tous droits réservés');
    expect(html.indexOf('Hello Alex,')).toBeLessThan(html.indexOf('Bonjour Alex,'));
  });

  it('renders both greetings without a name and hides the app button when data is missing', () => {
    const html = renderTemplate('usageReset.handlebars', {
      supportEmail: 'support@example.com',
    });

    expect(html).toContain('Hello,');
    expect(html).toContain('Bonjour,');
    expect(html).not.toContain('Open TBS Nova');
    expect(html).not.toContain('Ouvrir SCT Nova');
  });
});
