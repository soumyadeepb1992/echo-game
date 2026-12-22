import { parseLevel, type ParsedLevel } from '../sim/level';
import firstPing from './z1-01-first-ping.json';
import softSteps from './z1-02-soft-steps.json';
import theListener from './z1-03-the-listener.json';
import stonesThrow from './z1-04-stones-throw.json';
import twoHunters from './z1-05-two-hunters.json';

/** All levels in play order (spec 6). Raw JSON is validated by parseLevel at load time. */
export const LEVEL_FILES: readonly unknown[] = [
  firstPing,
  softSteps,
  theListener,
  stonesThrow,
  twoHunters,
];

export const LEVELS: readonly ParsedLevel[] = LEVEL_FILES.map(parseLevel);
