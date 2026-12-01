const fs = require('fs');
const path = require('path');

describe('client index bootstrap', () => {
  it('uses an external theme bootstrap script and no inline scripts', () => {
    const indexPath = path.resolve(__dirname, '../../../../client/index.html');
    const indexHTML = fs.readFileSync(indexPath, 'utf8');

    expect(indexHTML).toContain('<script src="/assets/theme-bootstrap.js"></script>');
    expect(indexHTML).not.toMatch(/<script>(.|\n)*?<\/script>/);
  });

  it('keeps the bootstrap script compatible with strict script CSP', () => {
    const bootstrapPath = path.resolve(
      __dirname,
      '../../../../client/public/assets/theme-bootstrap.js',
    );
    const bootstrap = fs.readFileSync(bootstrapPath, 'utf8');

    expect(bootstrap).toContain('textContent');
    expect(bootstrap).not.toContain('innerHTML');
  });
});
