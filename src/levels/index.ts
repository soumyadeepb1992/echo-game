import { parseLevel, type ParsedLevel } from '../sim/level';
import sandbox from './m2-sandbox.json';

/** All levels in play order. Raw JSON is validated by parseLevel at load time. */
export const LEVEL_FILES: readonly unknown[] = [sandbox];

export const LEVELS: readonly ParsedLevel[] = LEVEL_FILES.map(parseLevel);
