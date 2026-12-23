import { parseLevel, type ParsedLevel } from '../sim/level';
import firstPing from './z1-01-first-ping.json';
import softSteps from './z1-02-soft-steps.json';
import theListener from './z1-03-the-listener.json';
import stonesThrow from './z1-04-stones-throw.json';
import twoHunters from './z1-05-two-hunters.json';
import puddles from './z2-06-puddles.json';
import leverHall from './z2-07-lever-hall.json';
import lockers from './z2-08-lockers.json';
import footprints from './z2-09-footprints.json';
import blackoutRun from './z2-10-blackout-run.json';
import crystalGarden from './z3-11-crystal-garden.json';
import mimic from './z3-12-mimic.json';
import echoChamber from './z3-13-echo-chamber.json';
import silentPath from './z3-14-silent-path.json';
import theDeep from './z3-15-the-deep.json';

/** All levels in play order (spec 6). Raw JSON is validated by parseLevel at load time. */
export const LEVEL_FILES: readonly unknown[] = [
  firstPing,
  softSteps,
  theListener,
  stonesThrow,
  twoHunters,
  puddles,
  leverHall,
  lockers,
  footprints,
  blackoutRun,
  crystalGarden,
  mimic,
  echoChamber,
  silentPath,
  theDeep,
];

export const LEVELS: readonly ParsedLevel[] = LEVEL_FILES.map(parseLevel);
