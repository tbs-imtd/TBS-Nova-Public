const packageJson = require('../../../../package.json');

describe('development file watching', () => {
  it('ignores generated uploads so user code cannot restart the backend', () => {
    expect(packageJson.nodemonConfig.ignore).toContain('uploads/');
  });
});
