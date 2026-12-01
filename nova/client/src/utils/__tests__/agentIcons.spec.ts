import { getBrandedImageProps, isNovaStarImage, OFFICIAL_AGENT_IMAGE_PATH } from '../agentIcons';

describe('Nova star branding helpers', () => {
  describe('isNovaStarImage', () => {
    it('recognizes the SVG mark and legacy raster stars', () => {
      expect(isNovaStarImage(OFFICIAL_AGENT_IMAGE_PATH)).toBe(true);
      expect(isNovaStarImage('/assets/novalogo/tbs-nova_star_raw_crop.png')).toBe(true);
    });

    it('ignores unrelated images', () => {
      expect(isNovaStarImage('/assets/openai.svg')).toBe(false);
      expect(isNovaStarImage(null)).toBe(false);
      expect(isNovaStarImage(undefined)).toBe(false);
    });
  });

  describe('getBrandedImageProps', () => {
    it('normalizes legacy stars to the SVG mark and inverts them in dark mode', () => {
      expect(
        getBrandedImageProps('/assets/novalogo/tbs-nova_star_raw_crop.png', 'h-full w-full'),
      ).toEqual({
        src: OFFICIAL_AGENT_IMAGE_PATH,
        className: 'h-full w-full dark:brightness-0 dark:invert',
      });
    });

    it('leaves other avatars untouched', () => {
      expect(getBrandedImageProps('/images/custom-agent.png', 'object-cover')).toEqual({
        src: '/images/custom-agent.png',
        className: 'object-cover',
      });
    });

    it('returns an empty source when no image is provided', () => {
      expect(getBrandedImageProps(null)).toEqual({ src: '', className: '' });
    });
  });
});
