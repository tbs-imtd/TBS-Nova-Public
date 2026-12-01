const fs = require('fs');
const path = require('path');
const handlebars = require('handlebars');
const template = handlebars.compile(
  fs.readFileSync(path.join(__dirname, '../adminMessage.handlebars'), 'utf8'),
);
it('escapes subjects and renders bilingual branded chrome with sanitized body', () => {
  const html = template({
    subject: '<script>notice</script>',
    bodyHtml: '<p>Safe message</p>',
    logoSrc: 'cid:nova-star-white.png',
    appUrl: 'https://example.com',
  });
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;notice&lt;/script&gt;');
  expect(html).toContain('<p>Safe message</p>');
  expect(html).toContain('cid:nova-star-white.png');
  expect(html).toContain("lang='en'");
  expect(html).toContain("lang='fr'");
  expect(html).toContain('This message was sent to you');
  expect(html).toContain('Ce message vous a été envoyé');
  expect(html).toContain('Open TBS Nova');
  expect(html).toContain('Ouvrir SCT Nova');
  expect(template({ subject: 'Notice', bodyHtml: '<p>Safe</p>' })).not.toContain('Open TBS Nova');
});
