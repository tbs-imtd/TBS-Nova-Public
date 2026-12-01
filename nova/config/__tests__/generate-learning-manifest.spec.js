const fs = require('fs');
const { buildManifest, serializeManifest, outputPath } = require('../generate-learning-manifest');

/* Regenerating compiles the whole content tree, so allow generous time in CI. */
jest.setTimeout(180000);

describe('learning content manifest generation', () => {
  it('matches the committed manifest', () => {
    const committed = fs.readFileSync(outputPath, 'utf8');
    const manifest = buildManifest();
    const regenerated = serializeManifest(manifest);

    expect(regenerated).toBe(committed.replace(/\r\n/g, '\n'));

    const checklistAliases = manifest.modules['prompt-engineering'].checklistAliases;
    expect(checklistAliases['Le prompt inclut rôle, tâche, contexte et format.']).toBe(
      'structured-prompt',
    );
    expect(checklistAliases['La requête inclut rôle, tâche, contexte et format.']).toBe(
      'structured-prompt',
    );

    const instructionAliases = manifest.labs['prompt-lab'].instructionAliases;
    expect(
      instructionAliases['Réécrivez l’instruction synthétique sans ajouter de personnage inutile.'],
    ).toBe('rewrite-request');
    expect(
      instructionAliases['Réécrivez la requête synthétique sans ajouter de personnage inutile.'],
    ).toBe('rewrite-request');
  });
});
