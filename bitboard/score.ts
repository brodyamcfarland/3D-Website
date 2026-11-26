export interface ComboEntry {
  label: string;
  points: number;
  /** Tags shown under the trick when it lands (STEEZY: it was boned or tweaked). */
  tags?: string[];
  /** How many tricks it counts as for the multiplier: a spin named into its trick (BS 180 Kickflip) still counts as two. */
  counts?: number;
}

export interface ScoreMessage {
  text: string;
  detail: string;
  /** The landed combo's tags (STEEZY...), each once. */
  tags?: string[];
  kind: 'land' | 'bail';
  /** Points banked by a landed combo; 0 for a bail. */
  points: number;
  /** The combo's own points before the multiplier, and how many tricks were in it (see locker.ts payout). */
  base: number;
  tricks: number;
  age: number;
}

/** Seconds of plain rolling after which the combo is banked. */
const BANK_DELAY = 0.6;

export class Score {
  total = 0;
  best = 0;
  combo: ComboEntry[] = [];
  comboPoints = 0;
  message: ScoreMessage | null = null;
  /** The tricks of the combo last banked, in order (see missions.ts). */
  landed: ComboEntry[] = [];
  private rolling = 0;

  /** Tricks in the combo (a spin named into its trick counts too). */
  get tricks(): number {
    return this.combo.reduce((n, e) => n + (e.counts ?? 1), 0);
  }

  get multiplier(): number {
    return Math.max(1, this.tricks);
  }

  add(label: string, points: number): ComboEntry {
    const entry = { label, points };
    this.combo.push(entry);
    this.comboPoints += points;
    this.rolling = 0;
    return entry;
  }

  /** For grinds, which score while they last. */
  accrue(entry: ComboEntry, points: number): void {
    entry.points += points;
    this.comboPoints += points;
    this.rolling = 0;
  }

  /** Call every tick; `linking` is true while in the air or grinding. */
  tick(dt: number, linking: boolean): void {
    if (this.message) this.message.age += dt;
    if (linking || this.combo.length === 0) {
      this.rolling = 0;
      return;
    }
    this.rolling += dt;
    if (this.rolling >= BANK_DELAY) this.bank();
  }

  bank(): void {
    if (this.combo.length === 0) return;
    const points = Math.round(this.comboPoints * this.multiplier);
    this.total += points;
    this.best = Math.max(this.best, points);
    const tags = [...new Set(this.combo.flatMap((e) => e.tags ?? []))];
    this.message = { text: `+${points.toLocaleString()}`, detail: this.describe(), ...(tags.length ? { tags } : {}), kind: 'land', points, base: this.comboPoints, tricks: this.tricks, age: 0 };
    this.landed = this.combo;
    this.clear();
  }

  bail(reason: string): void {
    const lost = this.combo.length > 0 ? `lost ${Math.round(this.comboPoints * this.multiplier).toLocaleString()}` : '';
    this.message = { text: 'BAIL', detail: [reason, lost].filter(Boolean).join(' - '), kind: 'bail', points: 0, base: 0, tricks: 0, age: 0 };
    this.clear();
  }

  describe(): string {
    return this.combo.map((e) => e.label).join(' + ');
  }

  private clear(): void {
    this.combo = [];
    this.comboPoints = 0;
    this.rolling = 0;
  }
}
