import { useMemo } from 'react';
import type { LearningProgress } from '../useLearningProgress';
import type { LearningSkyContent } from '../learningSky';
import { buildLearningSky, SKY_HEIGHT, SKY_WIDTH } from '../learningSky';
import { useLocalize } from '~/hooks';

/**
 * The learning sky: a night-sky map of every path (constellation) and
 * activity (star). The panel keeps the GC navy in both themes — night sky is
 * night sky — and Nova red is reserved for what has been achieved.
 */
const NOVA_RED = '#EB2D37';
const SKY_NAVY = '#1e2a36';
const DIM_STAR = '#9db3cc';
const FAINT_TEXT = '#9db3cc';

/** The Nova brand four-pointed star, centered on 0,0 with a 7px radius. */
const STAR_PATH = 'M0 -7 L1.9 -1.9 L7 0 L1.9 1.9 L0 7 L-1.9 1.9 L-7 0 L-1.9 -1.9 Z';

export default function LearningSky({
  content,
  progress,
  onOpenHref,
}: {
  content: LearningSkyContent;
  progress: LearningProgress;
  onOpenHref: (href: string) => void;
}) {
  const localize = useLocalize();
  const sky = useMemo(() => buildLearningSky(content, progress), [content, progress]);

  const openHref = (href: string) => (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onOpenHref(href);
  };

  return (
    <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: SKY_NAVY }}>
      <style>{`
        @keyframes nova-sky-twinkle {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.72; }
        }
        .nova-sky-star-lit { animation: nova-sky-twinkle 4.2s ease-in-out infinite; }
        .nova-sky-star:focus-visible { outline: 2px solid ${NOVA_RED}; outline-offset: 3px; border-radius: 4px; }
        @media (prefers-reduced-motion: reduce) {
          .nova-sky-star-lit { animation: none; }
        }
      `}</style>
      <svg
        viewBox={`0 0 ${SKY_WIDTH} ${SKY_HEIGHT}`}
        className="block h-auto w-full"
        role="group"
        aria-label={localize('com_ui_learning_sky_title')}
      >
        {sky.backgroundStars.map((star, index) => (
          <circle
            // Static, deterministic decoration — index keys are safe here.

            key={index}
            cx={star.x}
            cy={star.y}
            r={star.r}
            fill="#335075"
          />
        ))}

        {sky.constellations.map((constellation) => (
          <g key={constellation.pathId}>
            {constellation.lines.map((line, index) => (
              <line
                key={index}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                stroke={FAINT_TEXT}
                strokeWidth={1.2}
                opacity={line.lit ? 0.6 : 0.1}
              />
            ))}

            {constellation.stars.map((star, index) => (
              <a
                key={star.key}
                href={star.href}
                onClick={openHref(star.href)}
                className="nova-sky-star"
                aria-label={`${star.title} — ${
                  star.completed
                    ? localize('com_ui_learning_completed')
                    : localize('com_ui_learning_sky_not_completed')
                }`}
              >
                <title>{star.title}</title>
                {star.completed ? (
                  <path
                    d={STAR_PATH}
                    fill={NOVA_RED}
                    transform={`translate(${star.x} ${star.y})`}
                    className="nova-sky-star-lit"
                    style={{ animationDelay: `${(index % 5) * 0.7}s` }}
                  />
                ) : (
                  <circle
                    cx={star.x}
                    cy={star.y}
                    r={4.5}
                    fill={SKY_NAVY}
                    stroke={DIM_STAR}
                    strokeWidth={1.5}
                  />
                )}
              </a>
            ))}

            <a
              href={constellation.href}
              onClick={openHref(constellation.href)}
              className="nova-sky-star"
              aria-label={`${constellation.title} — ${constellation.completeCount}/${constellation.totalCount}`}
            >
              <text
                x={constellation.labelX}
                y={constellation.labelY}
                textAnchor="middle"
                fontSize={12}
                fontWeight={600}
                fill="#ffffff"
              >
                {constellation.labelLines.map((line, index) => (
                  <tspan key={line} x={constellation.labelX} dy={index === 0 ? 0 : 15}>
                    {line}
                  </tspan>
                ))}
              </text>
            </a>
          </g>
        ))}
      </svg>
    </div>
  );
}
