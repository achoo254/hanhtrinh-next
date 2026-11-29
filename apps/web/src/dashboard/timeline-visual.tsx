/** The default picture of a timeline card until an AI-painted one arrives: a small landscape in the theme's colours. */
import type { ReactNode } from 'react';

const VARIANTS = 3;

/** A small landscape in the theme's colours: hills, a road and a sun, in one of three arrangements. */
export function TimelineVisual({ seed }: { readonly seed: number }): ReactNode {
  const variant = ((seed % VARIANTS) + VARIANTS) % VARIANTS;
  return (
    <svg className={`tl-visual tl-visual-${variant}`} viewBox="0 0 160 100" aria-hidden="true" focusable="false" data-id="timeline-visual">
      <rect className="tl-sky" width="160" height="100" />
      <circle className="tl-sun" cx={variant === 1 ? 40 : 122} cy={variant === 2 ? 22 : 30} r="13" />
      <path className="tl-hill-far" d={variant === 0 ? 'M0,70 Q40,38 80,62 T160,52 V100 H0Z' : 'M0,62 Q50,30 100,58 T160,60 V100 H0Z'} />
      <path className="tl-hill-near" d={variant === 2 ? 'M0,82 Q60,58 110,78 T160,74 V100 H0Z' : 'M0,78 Q70,64 120,84 T160,80 V100 H0Z'} />
      <path className="tl-road" d={variant === 1 ? 'M70,100 C78,86 96,80 108,66' : 'M90,100 C84,88 66,82 58,70'} />
    </svg>
  );
}
