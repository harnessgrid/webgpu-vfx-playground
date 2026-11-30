import { aurora } from './aurora';
import { blackHole, nebula, warpTunnel } from './fullscreen';
import { galaxy } from './galaxy';
import { neonHorizon } from './neonHorizon';
import { ocean } from './ocean';
import { solarLotus } from './solarLotus';
import { stormOrb } from './stormOrb';
import type { EffectDef } from './types';
import { vortex } from './vortex';

/** Order defines the 1–0 keyboard shortcuts. */
export const EFFECTS: EffectDef[] = [
  solarLotus,
  vortex,
  galaxy,
  stormOrb,
  blackHole,
  ocean,
  aurora,
  neonHorizon,
  warpTunnel,
  nebula,
];
