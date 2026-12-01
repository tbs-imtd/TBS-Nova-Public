import type { LearningHubContent } from '~/content/learning';
import {
  getLabHref,
  getModuleHref,
  getPathActivitySequence,
  getPathHref,
} from './learningNavigation';
import type { LearningProgress } from './useLearningProgress';

export type LearningSkyContent = Pick<LearningHubContent, 'paths' | 'modules' | 'labs'>;

/**
 * Deterministic layout for the "learning sky": every path is a constellation,
 * every module and lab is a star. Positions come from a PRNG seeded by the
 * path id, so the sky is identical for every learner, render, and locale —
 * only the lighting differs, and that comes from progress.
 */

export const SKY_WIDTH = 900;
export const SKY_HEIGHT = 400;

const CONSTELLATION_COLUMNS = 4;
const CONSTELLATION_ROWS = 2;
const CONSTELLATION_COUNT = CONSTELLATION_COLUMNS * CONSTELLATION_ROWS;
const CELL_WIDTH = SKY_WIDTH / CONSTELLATION_COLUMNS;
const CELL_HEIGHT = SKY_HEIGHT / CONSTELLATION_ROWS;
const STAR_HORIZONTAL_INSET = 32;
const STAR_TOP_INSET = 24;
const STAR_BOTTOM_INSET = 84;
const LABEL_SINGLE_LINE_Y = 168;
const LABEL_TWO_LINE_Y = 157;
const LABEL_WRAP_AT = 22;
const MAX_STARS_PER_ROW = 8;
const STAR_JITTER_X = 3;
const STAR_JITTER_Y = 30;
const BACKGROUND_STAR_COUNT = 42;

export type SkyStar = {
  key: string;
  kind: 'module' | 'lab';
  id: string;
  title: string;
  href: string;
  x: number;
  y: number;
  completed: boolean;
};

export type SkyLine = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lit: boolean;
};

export type SkyConstellation = {
  pathId: string;
  title: string;
  href: string;
  labelX: number;
  labelY: number;
  labelLines: [string] | [string, string];
  started: boolean;
  completed: boolean;
  completeCount: number;
  totalCount: number;
  stars: SkyStar[];
  lines: SkyLine[];
};

export type LearningSkyModel = {
  constellations: SkyConstellation[];
  backgroundStars: Array<{ x: number; y: number; r: number }>;
};

const hashString = (value: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

/** mulberry32 — tiny deterministic PRNG. */
const createRandom = (seed: number) => {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const splitLabel = (title: string): [string] | [string, string] => {
  if (title.length <= LABEL_WRAP_AT) {
    return [title];
  }

  const words = title.split(' ');
  if (words.length === 1) {
    return [title];
  }

  let breakAt = 1;
  let smallestDifference = Number.POSITIVE_INFINITY;
  for (let index = 1; index < words.length; index += 1) {
    const firstLength = words.slice(0, index).join(' ').length;
    const secondLength = words.slice(index).join(' ').length;
    const difference = Math.abs(firstLength - secondLength);
    if (difference < smallestDifference) {
      breakAt = index;
      smallestDifference = difference;
    }
  }

  return [words.slice(0, breakAt).join(' '), words.slice(breakAt).join(' ')];
};

/**
 * Each constellation owns a fixed cell. Stars follow a seeded, gently uneven
 * path inside the cell's upper band so checkpoints cannot collide with another
 * path or with either line of its label.
 */
const buildStarPositions = (
  pathId: string,
  count: number,
  cellIndex: number,
): Array<{ x: number; y: number }> => {
  const random = createRandom(hashString(pathId));
  const column = cellIndex % CONSTELLATION_COLUMNS;
  const row = Math.floor(cellIndex / CONSTELLATION_COLUMNS);
  const cellLeft = column * CELL_WIDTH;
  const cellTop = row * CELL_HEIGHT;
  const xMin = cellLeft + STAR_HORIZONTAL_INSET;
  const xMax = cellLeft + CELL_WIDTH - STAR_HORIZONTAL_INSET;
  const yMin = cellTop + STAR_TOP_INSET;
  const yMax = cellTop + CELL_HEIGHT - STAR_BOTTOM_INSET;
  const columns = Math.min(Math.max(count, 1), MAX_STARS_PER_ROW);
  const rows = Math.ceil(count / columns);
  const rowHeight = (yMax - yMin) / rows;

  return Array.from({ length: count }, (_, index) => {
    const starRow = Math.floor(index / columns);
    const starsInRow = Math.min(columns, count - starRow * columns);
    const positionInRow = index % columns;
    const sequencePosition = starRow % 2 === 0 ? positionInRow : starsInRow - positionInRow - 1;
    const baseX =
      starsInRow === 1
        ? (xMin + xMax) / 2
        : xMin + (sequencePosition / (starsInRow - 1)) * (xMax - xMin);
    const baseY = yMin + rowHeight * (starRow + 0.5);
    const xJitter = positionInRow === 0 || positionInRow === starsInRow - 1 ? 0 : 2 * random() - 1;
    const yJitter = 2 * random() - 1;

    return {
      x: baseX + xJitter * STAR_JITTER_X,
      y: baseY + yJitter * Math.min(STAR_JITTER_Y, rowHeight * 0.38),
    };
  });
};

export const buildLearningSky = (
  content: LearningSkyContent,
  progress: LearningProgress,
): LearningSkyModel => {
  /* List order keeps every constellation in its own cell. */
  const constellations = content.paths.slice(0, CONSTELLATION_COUNT).map((path, pathIndex) => {
    const sequence = getPathActivitySequence(path);
    const positions = buildStarPositions(path.id, sequence.length, pathIndex);

    const stars: SkyStar[] = sequence.map((activity, index) => {
      const completed =
        activity.kind === 'module'
          ? progress.completedModuleIds.includes(activity.id)
          : progress.completedLabIds.includes(activity.id);
      const title =
        activity.kind === 'module'
          ? content.modules.find((module) => module.id === activity.id)?.title
          : content.labs.find((lab) => lab.id === activity.id)?.title;
      return {
        key: `${activity.kind}:${activity.id}`,
        kind: activity.kind,
        id: activity.id,
        title: title ?? activity.id,
        href:
          activity.kind === 'module'
            ? getModuleHref(activity.id, path.id)
            : getLabHref(activity.id, path.id),
        x: positions[index].x,
        y: positions[index].y,
        completed,
      };
    });

    const lines: SkyLine[] = stars.slice(1).map((star, index) => ({
      x1: stars[index].x,
      y1: stars[index].y,
      x2: star.x,
      y2: star.y,
      lit: stars[index].completed && star.completed,
    }));

    const completeCount = stars.filter((star) => star.completed).length;
    const cellColumn = pathIndex % CONSTELLATION_COLUMNS;
    const cellRow = Math.floor(pathIndex / CONSTELLATION_COLUMNS);
    const labelLines = splitLabel(path.title);

    return {
      pathId: path.id,
      title: path.title,
      href: getPathHref(path.id),
      labelX: cellColumn * CELL_WIDTH + CELL_WIDTH / 2,
      labelY:
        cellRow * CELL_HEIGHT + (labelLines.length === 1 ? LABEL_SINGLE_LINE_Y : LABEL_TWO_LINE_Y),
      labelLines,
      started: progress.startedPathIds.includes(path.id) || completeCount > 0,
      completed: progress.completedPathIds.includes(path.id),
      completeCount,
      totalCount: stars.length,
      stars,
      lines,
    };
  });

  const backgroundRandom = createRandom(hashString('nova-learning-sky'));
  const backgroundStars = Array.from({ length: BACKGROUND_STAR_COUNT }, () => ({
    x: Math.round(backgroundRandom() * SKY_WIDTH),
    y: Math.round(backgroundRandom() * SKY_HEIGHT),
    r: backgroundRandom() < 0.8 ? 1 : 1.5,
  }));

  return { constellations, backgroundStars };
};
