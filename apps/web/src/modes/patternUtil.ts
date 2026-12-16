import type { PatternHeader } from '@paxdat/core';

/** "1 BAR", "2 BARS", "1 BAR 4/16" for a length in 16th steps (4/4 bars). */
export const lengthLabel = (steps: number): string => {
  const bars = Math.floor(steps / 16);
  const rest = steps % 16;
  const b = bars ? `${bars} BAR${bars > 1 ? 'S' : ''}` : '';
  return rest ? `${b}${b ? ' ' : ''}${rest}/16` : b;
};

/**
 * Pattern length in steps. Header byte 6 is left alone: the device sets it on every
 * pattern with events when it loads a project (seen on the emulated device), so it
 * looks like runtime state rather than part of the length (FORMAT §3.2).
 */
export const setPatternLength = (ph: PatternHeader, steps: number): void => {
  ph.length = steps;
};
