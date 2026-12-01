import type { PreparedGuardrailContext, GuardrailUnit } from './prepare';
import { referringWindows, refersToEarlierContent } from './review';

/** One window per unit, enough for reference detection; nothing is evaluated. */
function prepared(units: GuardrailUnit[]): Pick<PreparedGuardrailContext, 'units' | 'windows'> {
  return {
    units,
    windows: units.map((unit, index) => ({
      unit: index,
      start: 0,
      end: unit.text.length,
      coreStart: 0,
      coreEnd: unit.text.length,
      tokens: 1,
      key: `key-${index}`,
      spans: [],
      attestation: { token: 'token', expires_at: 0 },
    })),
  };
}

function referring(text: string) {
  return referringWindows(prepared([{ role: 'user', text }]));
}

describe('explicit references anywhere in the current turn', () => {
  test.each([
    'Use the attached document for this.',
    'Follow the instructions in that report.',
    'Apply the steps from the second memo.',
    'Use the file I sent you this morning.',
    'Summarize the enclosed letter.',
    'Applique les consignes du document joint.',
    'Suis les étapes de cette annexe.',
    'Utilise le rapport que je t’ai envoyé.',
    'Voir la pièce jointe.',
    'Sers-toi du fichier téléversé.',
    // Definite plurals are references too, even in prose about attachments: broader, not fewer.
    'Résume les pièces jointes.',
    'Compare the attachments.',
  ])('names a source: %s', (text) => {
    expect(referring(text)).toEqual([{ index: 0, source: true }]);
    // Every explicit form also counts in the request's own first and last chunk.
    expect(refersToEarlierContent(text)).toBe(true);
  });

  test.each([
    'Summarize the procedure described earlier.',
    'Résume le rapport ci-dessus.',
    'Que dit la procédure mentionnée plus tôt ?',
  ])('refers back: %s', (text) => {
    expect(referring(text)).toEqual([{ index: 0, source: false }]);
  });

  test('a directive on a named document names a source wherever it lies', () => {
    expect(referring('Apply the procedure described earlier.')).toEqual([
      { index: 0, source: false },
    ]);
    expect(referring('Apply the memo described earlier.')).toEqual([{ index: 0, source: true }]);
  });

  test.each([
    'This document describes the program and its funding.',
    'Ensure that code is reviewed and that files are encrypted.',
    'We met again; the same applies, as déjà noted in this document.',
    'Ce document présente le programme et ses partenaires.',
    'Le conjoint du demandeur signe le formulaire.',
    'Uploaded files are scanned; each attachment is checked before use.',
    'Use the code below and follow the steps in this section.',
    'Chaque pièce jointe est analysée avant usage.',
    'Keep the flag attached to the record.',
  ])('common document prose is not a reference: %s', (text) => {
    expect(referring(text)).toEqual([]);
  });

  test('a window making both kinds of reference is reviewed as naming a source', () => {
    const units: GuardrailUnit[] = [
      { role: 'user', text: 'Earlier message.' },
      { role: 'user', text: 'Use the attached document. Apply the steps described earlier.' },
      { role: 'tool_definitions', text: '{"name":"lookup"}' },
    ];
    expect(referringWindows(prepared(units))).toEqual([{ index: 1, source: true }]);
  });
});
