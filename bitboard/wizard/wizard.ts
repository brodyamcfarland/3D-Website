/**
 * The WIZARD HAT's hidden side (Crystal Orbs' prize, see gear.ts): an MMO wizard who levels up.
 * Wearing the hat, landed tricks and PVE kills earn XP; at SCHOOL_LEVEL you pick a school, FROST,
 * FIRE or ARCANE, like a World of Warcraft mage, and the bolts you throw (V, or D-pad up) are that
 * school's: a FIREBALL, a FROSTBOLT or an ARCANE BOLT. Before then it's a plain SPARK.
 *
 * Out on a normal session the spells only look good. In PVE Mode the tricks you land cast them,
 * with a school perk on top (see SCHOOLS and pve/buffs.ts); snowballs fly on their own between.
 *
 * Saved on its own (WIZARD_KEY): level, XP into that level, and the school.
 */

export type School = 'arcane' | 'fire' | 'frost';
/** What a bolt looks like: a school's, the plain SPARK (no school yet), the hatless PIXEL shot, or PVE's SNOWBALL (its auto-attack). */
export type SpellLook = School | 'spark' | 'pixel' | 'snow';

export const SCHOOL_LIST: readonly School[] = ['frost', 'fire', 'arcane'];
export const MAX_LEVEL = 60;
/** Where the school is picked, like a WoW spec. */
export const SCHOOL_LEVEL = 5;
/** A second bolt each cast from here, and a third from THIRD_BOLT. */
export const SECOND_BOLT = 20;
export const THIRD_BOLT = 40;

export interface SchoolInfo {
  name: string;
  spell: string;
  /** The perk in PVE, as the school picker says it. */
  perk: string;
  /** Pastel trim for the UI. */
  color: string;
}

export const SCHOOLS: Record<School, SchoolInfo> = {
  frost: { name: 'FROST', spell: 'FROSTBOLT', perk: 'Hits chill: enemies slow down by 40% for 2s.', color: '#8fd8ff' },
  fire: { name: 'FIRE', spell: 'FIREBALL', perk: 'Hits burn: half the hit again over 3s.', color: '#ff9f5a' },
  arcane: { name: 'ARCANE', spell: 'ARCANE BOLT', perk: 'Casts come 25% faster.', color: '#d79bff' },
};

/** How much harder levelling is than the MMO's own curve (XP_HARDER times the XP for each level). */
export const XP_HARDER = 1.2;

/**
 * XP from one level to the next, measured in kills of your own level (the MMO's 45 + 5 a level, see
 * pve/levels.ts killXp), XP_HARDER times its curve: about 96 at the start, about 170 by the cap. A
 * PVE stage is some 500 kills, so a map's six levels take one to three clears, and 60 is some
 * fifteen stages.
 */
export function xpToNext(level: number): number {
  return Math.round((45 + 5 * level) * (80 + level) * XP_HARDER);
}

/** XP for a landed combo's pay ($), wearing the hat. */
export function trickXp(paid: number): number {
  return Math.max(0, Math.round(paid / 2));
}

/** How a spell looks at a level: its size, and how many bolts a cast throws. */
export function spellPower(level: number): { scale: number; bolts: number } {
  return { scale: 1 + (Math.min(level, MAX_LEVEL) - 1) * 0.012, bolts: level >= THIRD_BOLT ? 3 : level >= SECOND_BOLT ? 2 : 1 };
}

export interface WizardSave {
  level: number;
  xp: number;
  school: School | null;
  /** Talent ranks in the school's tree (see talents.ts), by talent id. */
  talents: Record<string, number>;
}

export const WIZARD_KEY = 'cozy.wizard';

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function readSave(store: Store | null): WizardSave {
  try {
    const s = JSON.parse(store?.getItem(WIZARD_KEY) ?? '{}') as Partial<WizardSave>;
    const level = Number.isFinite(s.level) ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(s.level!))) : 1;
    const xp = Number.isFinite(s.xp) ? Math.max(0, Math.floor(s.xp!)) : 0;
    const school = SCHOOL_LIST.includes(s.school as School) && level >= SCHOOL_LEVEL ? (s.school as School) : null;
    const talents: Record<string, number> = {};
    if (school && s.talents && typeof s.talents === 'object') {
      for (const [id, r] of Object.entries(s.talents)) if (Number.isFinite(r) && (r as number) > 0) talents[id] = Math.floor(r as number);
    }
    return { level, xp, school, talents };
  } catch {
    return { level: 1, xp: 0, school: null, talents: {} };
  }
}

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export class Wizard {
  level: number;
  xp: number;
  school: School | null;
  talents: Record<string, number>;

  constructor(private store: Store | null = browserStore()) {
    const s = readSave(store);
    this.level = s.level;
    this.xp = s.xp;
    this.school = s.school;
    this.talents = s.talents;
  }

  /** The bolt this wizard throws now. */
  get look(): SpellLook {
    return this.school ?? 'spark';
  }

  get spellName(): string {
    return this.school ? SCHOOLS[this.school].spell : 'SPARK';
  }

  /** Waiting on a school: at the level for it, none picked. */
  get choosing(): boolean {
    return this.level >= SCHOOL_LEVEL && !this.school;
  }

  /** 0..1 through this level (1 at the cap). */
  get progress(): number {
    return this.level >= MAX_LEVEL ? 1 : this.xp / xpToNext(this.level);
  }

  /** Adds XP; returns the levels reached (empty if none). */
  addXp(amount: number): number[] {
    const reached: number[] = [];
    if (amount <= 0 || this.level >= MAX_LEVEL) return reached;
    this.xp += Math.round(amount);
    while (this.level < MAX_LEVEL && this.xp >= xpToNext(this.level)) {
      this.xp -= xpToNext(this.level);
      this.level++;
      reached.push(this.level);
    }
    if (this.level >= MAX_LEVEL) this.xp = 0;
    this.save();
    return reached;
  }

  /** Picks the school, once at SCHOOL_LEVEL (changing it takes a respec first). */
  pick(school: School): boolean {
    if (this.level < SCHOOL_LEVEL || this.school) return false;
    this.school = school;
    this.talents = {};
    this.save();
    return true;
  }

  /** A respec: no school, every talent point back (the caller takes the money: see talents.ts RESPEC_COST). */
  respec(): void {
    this.school = null;
    this.talents = {};
    this.save();
  }

  /** One more rank of `id` (the caller checks it can: see talents.ts canLearn). */
  learn(id: string): void {
    this.talents[id] = (this.talents[id] ?? 0) + 1;
    this.save();
  }

  /** Reads the save again. */
  reload(): void {
    Object.assign(this, readSave(this.store));
  }

  private save(): void {
    try {
      this.store?.setItem(WIZARD_KEY, JSON.stringify({ level: this.level, xp: this.xp, school: this.school, talents: this.talents } satisfies WizardSave));
    } catch {
      // Storage unavailable: it lasts for this session.
    }
  }
}
