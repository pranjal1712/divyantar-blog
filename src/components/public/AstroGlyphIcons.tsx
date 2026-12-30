import React from 'react';

export const ZODIAC_SIGNS = [
  'aries',
  'taurus',
  'gemini',
  'cancer',
  'leo',
  'virgo',
  'libra',
  'scorpio',
  'sagittarius',
  'capricorn',
  'aquarius',
  'pisces',
] as const;

export type ZodiacSignKey = (typeof ZODIAC_SIGNS)[number];

export type AstroPlanetCode = 'Su' | 'Mo' | 'Ma' | 'Me' | 'Ju' | 'Ve' | 'Sa' | 'Ra' | 'Ke';

export const ASTRO_PLANET_CODES: readonly AstroPlanetCode[] = [
  'Su',
  'Mo',
  'Ma',
  'Me',
  'Ju',
  'Ve',
  'Sa',
  'Ra',
  'Ke',
] as const;

/**
 * Clean geometric hairline SVG paths on a 24x24 grid for all 12 zodiac signs.
 * Drawn as pure vector strokes (zero Unicode text glyphs or emoji fonts).
 */
const ZODIAC_PATHS: Record<ZodiacSignKey, readonly string[]> = {
  // Aries: symmetric ram horns + center stem
  aries: ['M12 20V9', 'M12 9C12 5.5 9.2 4 7 4.8C4.8 5.6 4.5 8 6.2 9.4', 'M12 9C12 5.5 14.8 4 17 4.8C19.2 5.6 19.5 8 17.8 9.4'],
  // Taurus: circle + upper horns arc
  taurus: ['M6 5C7.2 8.2 9.3 9.8 12 9.8C14.7 9.8 16.8 8.2 18 5', 'M12 10A5.2 5.2 0 1 0 12 20.4A5.2 5.2 0 1 0 12 10Z'],
  // Gemini: twin pillars + curved top & bottom caps
  gemini: ['M5.5 5.2C9.5 7 14.5 7 18.5 5.2', 'M5.5 18.8C9.5 17 14.5 17 18.5 18.8', 'M9.2 6.6V17.4', 'M14.8 6.6V17.4'],
  // Cancer: twin interlocking 69 arcs
  cancer: ['M7.2 9.2A2.4 2.4 0 1 0 7.2 14A2.4 2.4 0 1 0 7.2 9.2Z', 'M6.8 9.3C9.5 6.4 15.2 6.2 18.6 9.5', 'M16.8 10A2.4 2.4 0 1 0 16.8 14.8A2.4 2.4 0 1 0 16.8 10Z', 'M17.2 14.7C14.5 17.6 8.8 17.8 5.4 14.5'],
  // Leo: small head loop + arched mane tail
  leo: ['M7.2 12.2A2.6 2.6 0 1 0 7.2 17.4A2.6 2.6 0 1 0 7.2 12.2Z', 'M9.2 13C10.5 7.2 14.6 5.2 16.4 7.6C18.2 10 14.8 15.8 16.2 18.4C17.1 20 19.2 19.4 19.6 17.6'],
  // Virgo: three vertical arches + crossed tail loop
  virgo: ['M5.5 6.5V16.5', 'M5.5 9.2C5.5 6.8 9.5 6.8 9.5 9.2V16.5', 'M9.5 9.2C9.5 6.8 13.5 6.8 13.5 9.2V16.2C13.5 18.8 16.2 19.8 18.4 17.8', 'M13.5 10.2C15.8 8.2 18.4 9.5 17.6 12.6C16.8 15.4 13.6 17.6 10.8 19.2'],
  // Libra: horizon bar + upper arch over baseline
  libra: ['M4.8 18.2H19.2', 'M4.8 14.4H8.6A3.4 3.4 0 1 1 15.4 14.4H19.2'],
  // Scorpio: three vertical arches + outward barb arrow
  scorpio: ['M5.2 6.8V16.5', 'M5.2 9.4C5.2 7 9.2 7 9.2 9.4V16.5', 'M9.2 9.4C9.2 7 13.2 7 13.2 9.4V16.2C13.2 18.2 14.8 19 16.8 17.6L19 15.6', 'M16.4 15.6H19V18.2'],
  // Sagittarius: diagonal arrow + crossbar
  sagittarius: ['M6 18L18 6', 'M12.5 6H18V11.5', 'M8.5 11.5L12.5 15.5'],
  // Capricorn: angled V + curling sea-goat tail
  capricorn: ['M5.2 6.5L9.4 16.2L13 8.8C14.8 6.8 17.8 8.2 16.6 11.6C15.6 14.4 13.2 17 15.2 18.8C16.8 20.1 19 18.8 18.6 16.6C18.2 14.6 15.6 14.8 14.4 16.4'],
  // Aquarius: twin crisp zigzag water waves
  aquarius: ['M4.5 9.8L7.5 7.4L10.5 9.8L13.5 7.4L16.5 9.8L19.5 7.4', 'M4.5 15.6L7.5 13.2L10.5 15.6L13.5 13.2L16.5 15.6L19.5 13.2'],
  // Pisces: twin opposing crescents linked by center bar
  pisces: ['M6.2 5.4C9.4 8.8 9.4 15.2 6.2 18.6', 'M17.8 5.4C14.6 8.8 14.6 15.2 17.8 18.6', 'M5.5 12H18.5'],
};

/**
 * Clean geometric hairline SVG paths on a 24x24 grid for all 9 Vedic planets.
 * Zero Unicode astrological characters or emoji presentation.
 */
const PLANET_PATHS: Record<AstroPlanetCode, readonly string[]> = {
  // Sun: circle with center point
  Su: ['M12 5.2A6.8 6.8 0 1 0 12 18.8A6.8 6.8 0 1 0 12 5.2Z', 'M12 11.4A0.6 0.6 0 1 0 12 12.6A0.6 0.6 0 1 0 12 11.4Z'],
  // Moon: crisp waxing crescent
  Mo: ['M15.6 6.2A6.6 6.6 0 1 0 15.6 17.8A4.9 4.9 0 1 1 15.6 6.2Z'],
  // Mars: circle + northeast arrow
  Ma: ['M10.2 9.4A4.6 4.6 0 1 0 10.2 18.6A4.6 4.6 0 1 0 10.2 9.4Z', 'M13.5 10.7L18.2 6', 'M14.2 6H18.2V10'],
  // Mercury: circle + top horns + bottom cross
  Me: ['M8.6 5.2C9.6 7.4 14.4 7.4 15.4 5.2', 'M12 7.4A3.6 3.6 0 1 0 12 14.6A3.6 3.6 0 1 0 12 7.4Z', 'M12 14.6V19.6', 'M9.4 17.4H14.6'],
  // Jupiter: stylized 4-curve + vertical staff
  Ju: ['M7.2 8.2C7.8 6.2 10.4 5.8 11.2 7.6C11.9 9.4 9.2 12.8 7 14.2H17.2', 'M14.4 6.2V18.8'],
  // Venus: circle + lower cross
  Ve: ['M12 5.4A4.3 4.3 0 1 0 12 14A4.3 4.3 0 1 0 12 5.4Z', 'M12 14V19.6', 'M9.2 17H14.8'],
  // Saturn: cross-topped staff + curved tail
  Sa: ['M8.2 7.4H13.4', 'M10.4 5.2V16.8', 'M10.4 12.4C12.2 10.4 15.6 10.8 15.4 13.6C15.2 16 13.4 17.6 15.2 18.8C16.2 19.4 17.4 18.8 17.8 17.8'],
  // Rahu (North Node): upward horseshoe with twin terminal loops
  Ra: ['M7.6 16.4A1.8 1.8 0 1 0 7.6 20A1.8 1.8 0 1 0 7.6 16.4Z', 'M16.4 16.4A1.8 1.8 0 1 0 16.4 20A1.8 1.8 0 1 0 16.4 16.4Z', 'M8.4 16.6C6.4 11.4 8.2 6 12 6C15.8 6 17.6 11.4 15.6 16.6'],
  // Ketu (South Node): downward horseshoe with twin terminal loops
  Ke: ['M7.6 4A1.8 1.8 0 1 0 7.6 7.6A1.8 1.8 0 1 0 7.6 4Z', 'M16.4 4A1.8 1.8 0 1 0 16.4 7.6A1.8 1.8 0 1 0 16.4 4Z', 'M8.4 7.4C6.4 12.6 8.2 18 12 18C15.8 18 17.6 12.6 15.6 7.4'],
};

export interface ZodiacGlyphGroupProps {
  sign: ZodiacSignKey;
  x: number;
  y: number;
  size?: number;
  color?: string;
  opacity?: number;
  strokeWidth?: number;
  testId?: string;
}

/**
 * Embeds a centered hairline zodiac sign icon directly inside an existing <svg>.
 */
export const ZodiacGlyphGroup: React.FC<ZodiacGlyphGroupProps> = ({
  sign,
  x,
  y,
  size = 11.5,
  color = '#F7B84F',
  opacity = 0.56,
  strokeWidth = 1.65,
  testId,
}) => {
  const scale = size / 24;
  const paths = ZODIAC_PATHS[sign];
  return (
    <g
      data-testid={testId ?? `zodiac-sign-icon-${sign}`}
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(4)}) translate(-12, -12)`}
      fill="none"
      stroke={color}
      strokeOpacity={opacity}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </g>
  );
};

export interface PlanetGlyphGroupProps {
  code: AstroPlanetCode;
  x: number;
  y: number;
  size?: number;
  color?: string;
  opacity?: number;
  strokeWidth?: number;
  testId?: string;
}

/**
 * Embeds a centered hairline planet glyph directly inside an existing <svg>.
 */
export const PlanetGlyphGroup: React.FC<PlanetGlyphGroupProps> = ({
  code,
  x,
  y,
  size = 13,
  color = '#F7B84F',
  opacity = 0.94,
  strokeWidth = 1.75,
  testId,
}) => {
  const scale = size / 24;
  const paths = PLANET_PATHS[code];
  return (
    <g
      data-testid={testId}
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(4)}) translate(-12, -12)`}
      fill="none"
      stroke={color}
      strokeOpacity={opacity}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </g>
  );
};

export interface StandaloneIconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
  className?: string;
  testId?: string;
}

export const ZodiacIcon: React.FC<StandaloneIconProps & {sign: ZodiacSignKey}> = ({
  sign,
  size = 14,
  color = 'currentColor',
  strokeWidth = 1.65,
  className = '',
  testId,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    data-testid={testId ?? `zodiac-svg-${sign}`}
    className={`inline-block shrink-0 ${className}`}
  >
    {ZODIAC_PATHS[sign].map((d, i) => (
      <path key={i} d={d} />
    ))}
  </svg>
);

export const PlanetIcon: React.FC<StandaloneIconProps & {code: AstroPlanetCode}> = ({
  code,
  size = 14,
  color = 'currentColor',
  strokeWidth = 1.7,
  className = '',
  testId,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    data-testid={testId ?? `planet-svg-${code}`}
    className={`inline-block shrink-0 ${className}`}
  >
    {PLANET_PATHS[code].map((d, i) => (
      <path key={i} d={d} />
    ))}
  </svg>
);
