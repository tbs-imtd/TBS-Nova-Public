import { ArtifactModes } from 'librechat-data-provider';
import { generateArtifactsPrompt } from './index';

describe('generateArtifactsPrompt', () => {
  it('distinguishes inline artifact restrictions from generated HTML files', () => {
    const prompt = generateArtifactsPrompt({
      endpoint: 'agents',
      artifacts: ArtifactModes.DEFAULT,
    });

    expect(prompt).toContain('Only these inline :::artifact types are supported');
    expect(prompt).toContain('create a self-contained .html file under /mnt/data');
    expect(prompt).toContain('publish its exact path');
    expect(prompt).toContain('The published file can be opened in the artifact panel');
    expect(prompt).not.toContain('Do not create HTML');
  });

  it('tells the model to quote flowchart labels so parentheses parse', () => {
    const prompt = generateArtifactsPrompt({
      endpoint: 'agents',
      artifacts: ArtifactModes.DEFAULT,
    });

    expect(prompt).toContain(
      'In flowcharts only, never in other diagram types, wrap every node label and every edge label in double quotes',
    );
    expect(prompt).toContain('A["Review (manager)"] -->|"HTTPS (443)"| B{"Approved?"}');
  });

  it('does not add default instructions in custom artifact mode', () => {
    expect(
      generateArtifactsPrompt({
        endpoint: 'agents',
        artifacts: ArtifactModes.CUSTOM,
      }),
    ).toBeNull();
  });
});
