import { getLearningHubContent } from '~/content/learning';
import { buildLearningSky, SKY_HEIGHT, SKY_WIDTH } from '../learningSky';
import { parseLearningProgress } from '../useLearningProgress';

const content = getLearningHubContent({ langcode: 'en-CA', protectedBEnabled: true });
const frenchContent = getLearningHubContent({ langcode: 'fr-CA', protectedBEnabled: true });
const emptyProgress = parseLearningProgress(null);

describe('learning sky layout', () => {
  it('lays out every path as a constellation with one star per activity', () => {
    const sky = buildLearningSky(content, emptyProgress);

    expect(sky.constellations).toHaveLength(content.paths.length);
    for (const constellation of sky.constellations) {
      const path = content.paths.find((candidate) => candidate.id === constellation.pathId);
      expect(constellation.stars).toHaveLength(path!.moduleIds.length + path!.labIds.length);
      expect(constellation.lines).toHaveLength(Math.max(constellation.stars.length - 1, 0));
      for (const star of constellation.stars) {
        expect(star.x).toBeGreaterThanOrEqual(0);
        expect(star.x).toBeLessThanOrEqual(SKY_WIDTH);
        expect(star.y).toBeGreaterThanOrEqual(0);
        expect(star.y).toBeLessThanOrEqual(SKY_HEIGHT);
        expect(star.href).toContain(`path=${constellation.pathId}`);
      }
    }
  });

  it('is deterministic across builds', () => {
    const first = buildLearningSky(content, emptyProgress);
    const second = buildLearningSky(content, emptyProgress);
    expect(second).toEqual(first);
  });

  it.each([
    ['English', content],
    ['French', frenchContent],
  ])(
    'keeps %s checkpoints clear of labels and neighboring constellations',
    (_locale, localeContent) => {
      const sky = buildLearningSky(localeContent, emptyProgress);
      const allStars = sky.constellations.flatMap((constellation) => constellation.stars);

      for (const constellation of sky.constellations) {
        expect(constellation.labelLines.length).toBeLessThanOrEqual(2);
        expect(constellation.labelLines.every((line) => line.length <= 22)).toBe(true);
        expect(constellation.labelLines.join(' ')).toBe(constellation.title);
        expect(Math.max(...constellation.stars.map((star) => star.y))).toBeLessThan(
          constellation.labelY - 20,
        );
      }

      for (let firstIndex = 0; firstIndex < allStars.length; firstIndex += 1) {
        for (let secondIndex = firstIndex + 1; secondIndex < allStars.length; secondIndex += 1) {
          const first = allStars[firstIndex];
          const second = allStars[secondIndex];
          expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThan(14);
        }
      }
    },
  );

  it('lights stars and lines from progress', () => {
    const path = content.paths.find((candidate) => candidate.id === 'first-15-minutes')!;
    const progress = {
      ...emptyProgress,
      startedPathIds: [path.id],
      completedModuleIds: [...path.moduleIds],
      completedLabIds: [...path.labIds],
      completedPathIds: [path.id],
    };
    const sky = buildLearningSky(content, progress);
    const constellation = sky.constellations.find((entry) => entry.pathId === path.id)!;

    expect(constellation.completed).toBe(true);
    expect(constellation.completeCount).toBe(constellation.totalCount);
    expect(constellation.stars.every((star) => star.completed)).toBe(true);
    expect(constellation.lines.every((line) => line.lit)).toBe(true);

    const other = sky.constellations.find((entry) => entry.pathId !== path.id)!;
    expect(other.started).toBe(false);
    expect(other.stars.some((star) => star.completed)).toBe(false);
    expect(other.lines.some((line) => line.lit)).toBe(false);
  });

  it('only lights line segments between two completed stars', () => {
    const path = content.paths.find(
      (candidate) => candidate.moduleIds.length + candidate.labIds.length >= 3,
    )!;
    const progress = {
      ...emptyProgress,
      completedModuleIds: [path.moduleIds[0]],
    };
    const sky = buildLearningSky(content, progress);
    const constellation = sky.constellations.find((entry) => entry.pathId === path.id)!;

    expect(constellation.stars[0].completed).toBe(true);
    expect(constellation.lines.every((line) => !line.lit)).toBe(true);
  });
});
