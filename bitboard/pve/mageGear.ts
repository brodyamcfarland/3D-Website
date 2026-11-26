import type { GearItem, GearSlot } from '../gear';
import type { School } from '../wizard/wizard';

/**
 * Each PVE map's MAGE SET: six pieces in its own colours and name. They are a HAT (the wizard
 * hat's colour), a ROBE (the hoodie), TROUSERS, BOOTS, a CAPE and RUNE WHEELS that light up as you
 * roll, with a real light under the board. Each piece adds to one school's damage in PVE, and
 * the whole set adds more. Venice's TIDECALLER is frost, Tokyo's NEONFLARE fire, Skatelab's
 * VOIDCIRCUIT arcane, and the last map's DREAMWALKER works for any school.
 *
 * They are locker gear like anything else (worn skating too), never sold. Beating a map's boss gives
 * one piece of its set you haven't got, and its Brutes drop one now and then (gear.ts drop
 * 'mage:<map>'). In PVE the pieces you wear go over the wizard's outfit (see outfit.ts).
 */

export type MageSchool = School | 'all';

export interface MageStat {
  school: MageSchool;
  /** Its school's damage, as a share (0.05 is +5%). */
  power: number;
  /** Which map's set it's from. */
  set: string;
}

interface MageSet {
  map: string;
  name: string;
  school: MageSchool;
  hat: number;
  robe: number;
  robeDark: number;
  trousers: number;
  boots: number;
  cape: number;
  wheels: number;
}

/** In PVE's order: each school gets an early, a middle and a late set, and the last map's is for all. */
const SETS: MageSet[] = [
  { map: 'venice', name: 'TIDECALLER', school: 'frost', hat: 0x5ce0f0, robe: 0x2a7fa8, robeDark: 0x184a66, trousers: 0x184a66, boots: 0xe8d8b0, cape: 0x3ab0c8, wheels: 0x7ff0ff },
  { map: 'sanfrancisco', name: 'FOGWEAVER', school: 'arcane', hat: 0xb8a8e0, robe: 0x6a6a8a, robeDark: 0x44445e, trousers: 0x44445e, boots: 0x8a2a20, cape: 0x9a8ac8, wheels: 0xc8a8ff },
  { map: 'rooftops', name: 'NEONFLARE', school: 'fire', hat: 0xff3ea5, robe: 0x2a1a3a, robeDark: 0x1a0f26, trousers: 0x1a0f26, boots: 0xff5a3a, cape: 0xff3ea5, wheels: 0xff4ad0 },
  { map: 'newyork', name: 'EMBERLINE', school: 'fire', hat: 0xff7a2a, robe: 0x5a2a1a, robeDark: 0x3a1a10, trousers: 0x2a2a30, boots: 0xffd23a, cape: 0xd8382a, wheels: 0xff8a2a },
  { map: 'lariver', name: 'RIVERGLASS', school: 'frost', hat: 0x9adfff, robe: 0x3a6a8a, robeDark: 0x24445a, trousers: 0x5a6a78, boots: 0x3a78e8, cape: 0x6ab8d8, wheels: 0x8ad8ff },
  { map: 'barcelona', name: 'SUNFORGED', school: 'fire', hat: 0xe85a1e, robe: 0xe0a030, robeDark: 0xa8701a, trousers: 0xa8701a, boots: 0x2b9fb3, cape: 0xc8501e, wheels: 0xffd040 },
  { map: 'skatelab', name: 'VOIDCIRCUIT', school: 'arcane', hat: 0x24c8e0, robe: 0x1a1a24, robeDark: 0x10101a, trousers: 0x2a2a34, boots: 0x3ef0d0, cape: 0x7a3ae8, wheels: 0x3effd8 },
  { map: 'mountain', name: 'RIMEWARD', school: 'frost', hat: 0x3a8ad0, robe: 0xeef4ff, robeDark: 0xb8c8e0, trousers: 0x8aa0c0, boots: 0x3a6aa0, cape: 0x5cb8f0, wheels: 0xb8f0ff },
  { map: 'bigmountain', name: 'STORMSPEAKER', school: 'arcane', hat: 0xffe03a, robe: 0x2a3a6a, robeDark: 0x1a2444, trousers: 0x1a2444, boots: 0x5a6aaa, cape: 0x8f45e8, wheels: 0xffe85a },
  { map: 'sidewalk', name: 'DREAMWALKER', school: 'all', hat: 0xfff36a, robe: 0xf0a0d8, robeDark: 0xb070a8, trousers: 0x9a8ae0, boots: 0xffffff, cape: 0x9a8ae0, wheels: 0xff9af0 },
];

/** The six pieces: the slot each is in, what it's called, and its share of the set's power. */
export const MAGE_PIECES: { slot: GearSlot; piece: string; weight: number }[] = [
  { slot: 'beanie', piece: 'HAT', weight: 3 },
  { slot: 'hoodie', piece: 'ROBE', weight: 5 },
  { slot: 'pants', piece: 'TROUSERS', weight: 3 },
  { slot: 'shoes', piece: 'BOOTS', weight: 2 },
  { slot: 'capeColor', piece: 'CAPE', weight: 3 },
  { slot: 'wheels', piece: 'RUNE WHEELS', weight: 2 },
];

/** A piece's power on the first map, per weight (a whole set's +18% there), and how much more each map on. */
const POWER_PER_WEIGHT = 0.01;
const POWER_PER_MAP = 0.2;
/** Wearing all six of one set: this much more of its school. */
export const SET_BONUS = 0.1;

const colourOf = (s: MageSet, slot: GearSlot): number =>
  slot === 'beanie' ? s.hat : slot === 'hoodie' ? s.robe : slot === 'pants' ? s.trousers : slot === 'shoes' ? s.boots : slot === 'capeColor' ? s.cape : s.wheels;

/** Every mage piece, by slot, for gear.ts to list. */
export const MAGE_GEAR: Partial<Record<GearSlot, GearItem[]>> = {};
SETS.forEach((s, index) => {
  for (const { slot, piece, weight } of MAGE_PIECES) {
    const item: GearItem = {
      id: `mage-${s.map}`,
      name: `${s.name} ${piece}`,
      price: 3000 + index * 900,
      color: colourOf(s, slot),
      drop: `mage:${s.map}`,
      mage: { school: s.school, power: Math.round(weight * POWER_PER_WEIGHT * (1 + index * POWER_PER_MAP) * 1000) / 1000, set: s.map },
    };
    if (slot === 'hoodie') item.dark = s.robeDark;
    if (slot === 'pants') item.dark = s.robeDark;
    if (slot === 'wheels') item.glow = 'move';
    (MAGE_GEAR[slot] ??= []).push(item);
  }
});

/** A set's name and school ("TIDECALLER", frost). */
export const mageSet = (map: string): { name: string; school: MageSchool } | undefined => SETS.find((s) => s.map === map);

/** What a piece says it does: "+5% FROST DAMAGE". */
export function mageText(stat: MageStat): string {
  const school = stat.school === 'all' ? 'SPELL' : stat.school.toUpperCase();
  return `+${Math.round(stat.power * 100)}% ${school} DAMAGE`;
}

/**
 * What the mage gear worn adds to `school`'s damage (0.12 is +12%): each piece of that school (or
 * of the set for all), and SET_BONUS for the whole of one set on. `worn` is what's on in a slot.
 * Run every frame, so it makes nothing.
 */
export function mageBonus(worn: (slot: GearSlot) => GearItem | undefined, school: School | null): number {
  if (!school) return 0;
  let power = 0;
  let set: string | null = null;
  let whole = true;
  for (const { slot } of MAGE_PIECES) {
    const stat = worn(slot)?.mage;
    if (!stat || (stat.school !== school && stat.school !== 'all')) {
      whole = false;
      continue;
    }
    power += stat.power;
    if (set === null) set = stat.set;
    else if (set !== stat.set) whole = false;
  }
  if (whole) power += SET_BONUS;
  return Math.round(power * 1000) / 1000;
}
