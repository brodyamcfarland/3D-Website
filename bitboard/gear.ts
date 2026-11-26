/**
 * The locker's gear, bought with the money tricks earn (see locker.ts) and worn by the model
 * (SkaterModel.setGear) or, for trails, the Trails effect. Most slots are a colour for part of
 * the rider; a few are a style (the hat, shades, graphic, accessory, trail), picked by id. The
 * first of each is the stock look, free. Prices climb for the louder ones, from about half an
 * hour of riding for a set of wheels to most of a day for the rainbow trail (see locker.ts for pay).
 *
 * Everything shows on every map: what has no place on a snowboard stands in on something that
 * does (wheels colour the bindings, the hat colour the mittens, shoes the boots, shades the
 * goggle lens; see SkaterModel.setGear).
 */

import { MAGE_GEAR, type MageStat } from './pve/mageGear';

export type GearSlot = 'board' | 'shape' | 'hover' | 'graphic' | 'grip' | 'gripColor' | 'wheels' | 'trucks' | 'bushings' | 'bolts' | 'hat' | 'beanie' | 'hair' | 'shades' | 'top' | 'hoodie' | 'accessory' | 'capeColor' | 'fit' | 'pants' | 'shoes' | 'smoke' | 'trail' | 'friend' | 'catCoat' | 'dogCoat' | 'dogPattern' | 'dogHair' | 'bail' | 'yeet';

export interface GearItem {
  id: string;
  name: string;
  price: number;
  /** The main colour; `dark` and `seam` are the shading, worked out from it when left out. */
  color: number;
  dark?: number;
  seam?: number;
  /** A second colour some pieces have: a hoodie's drawstrings. */
  trim?: number;
  /**
   * Only unlocked by finishing this mission (see missions.ts), never sold: its price is what it'd
   * be worth, for the swatch's order and the payout's feel, not something to pay.
   */
  mission?: string;
  /**
   * Only for sale once this mission's done (a CAT COLOR, once you've won the cat), or with
   * 'friend:' and an id, once you've that FRIEND (a DOG COLOR, once you've the wiener dog): locked till then.
   */
  after?: string;
  /**
   * Never sold: found in PVE Mode, dropped by this monster (a pve/loot.ts EnemyKind) or for
   * clearing a stage ('stage'). Yours for good once picked up (see pve/skins.ts).
   */
  drop?: string;
  /** Never in the locker's shop: sold by PVE's vendor on this map (a MapDef id), for its price (see pve/vendorUi.ts). */
  vendor?: string;
  /** Wheels that glow: 'move' light up (and light the ground) as you roll (see SkaterModel). */
  glow?: 'move';
  /** Its own words in the locker, beside what it is (Arya's dedication). */
  note?: string;
  /**
   * Also won in the DAILY challenge (see dailyPrizes.ts): handing in a run that places this high
   * or better on the day's board (99: any run at all).
   */
  daily?: number;
  /** A PVE mage set's piece: what it adds to a school's damage there (see pve/mageGear.ts). */
  mage?: MageStat;
  /** Yours once every mission's done, or bought for its price (the JETPACK: see allUnlocked in locker.ts). */
  everything?: true;
}

/** The locker's rows, top to bottom: head to toe, then the trail. ('beanie' is the hat's colour, under its old name so saves keep it.) */
export const SLOTS: { slot: GearSlot; name: string }[] = [
  { slot: 'board', name: 'BOARD' },
  { slot: 'shape', name: 'SHAPE' },
  { slot: 'hover', name: 'HOVER' },
  { slot: 'graphic', name: 'GRAPHIC' },
  { slot: 'grip', name: 'GRIPTAPE' },
  { slot: 'gripColor', name: 'GRIP COLOR' },
  { slot: 'wheels', name: 'WHEELS' },
  { slot: 'trucks', name: 'TRUCKS' },
  { slot: 'bushings', name: 'BUSHINGS' },
  { slot: 'bolts', name: 'BOLTS' },
  { slot: 'hat', name: 'HAT' },
  { slot: 'beanie', name: 'HAT COLOR' },
  { slot: 'hair', name: 'HAIR' },
  { slot: 'shades', name: 'SHADES' },
  { slot: 'top', name: 'TOP' },
  { slot: 'hoodie', name: 'HOODIE' },
  { slot: 'accessory', name: 'EXTRA' },
  { slot: 'capeColor', name: 'CAPE COLOR' },
  { slot: 'fit', name: 'FIT' },
  { slot: 'pants', name: 'PANTS' },
  { slot: 'shoes', name: 'SHOES' },
  { slot: 'smoke', name: 'SMOKE' },
  { slot: 'trail', name: 'TRAIL' },
  { slot: 'friend', name: 'FRIEND' },
  { slot: 'catCoat', name: 'CAT COLOR' },
  { slot: 'dogCoat', name: 'DOG COLOR' },
  { slot: 'dogPattern', name: 'DOG PATTERN' },
  { slot: 'dogHair', name: 'DOG HAIR' },
  { slot: 'bail', name: 'BAIL' },
  { slot: 'yeet', name: 'BIG TRICK' },
];

export const GEAR: Record<GearSlot, GearItem[]> = {
  // The deck's shape (ranked TRICK BATTLE: see the PVP missions). Only how it looks: every shape rides the same.
  shape: [
    { id: 'stock', name: 'POPSICLE', price: 0, color: 0xb07c46 },
    // A cruiser: a fat, rounded nose and a fishtail, a little kick at the back.
    { id: 'cruiser', name: 'CRUISER', price: 4000, color: 0x4fb3a9, mission: 'battleBronze', daily: 99 },
    // Twice as long, the trucks where they always are.
    { id: 'longboy', name: 'LONG BOY', price: 8000, color: 0xc9ced6, mission: 'battleSilver', daily: 3 },
    // Three quarters wider again.
    { id: 'wideboy', name: 'WIDE BOY', price: 12000, color: 0xffd23f, mission: 'battleGold', daily: 2 },
  ],
  // Wheels, or none: the HOVERBOARD is just the deck, whatever its SHAPE, no trucks or wheels under
  // it. It was a shape of its own till 2026-10-26 (see locker.ts load).
  hover: [
    { id: 'stock', name: 'WHEELS', price: 0, color: 0x1d1d22 },
    { id: 'on', name: 'HOVERBOARD', price: 25000, color: 0x8fe3ff, mission: 'battleDiamond', daily: 1 },
  ],
  // The deck's graphic (and a snowboard's top sheet).
  board: [
    { id: 'stock', name: 'MAPLE', price: 0, color: 0xb07c46 },
    { id: 'cherry', name: 'CHERRY', price: 600, color: 0xd9534f },
    { id: 'ocean', name: 'OCEAN', price: 900, color: 0x2a9fd6 },
    { id: 'lime', name: 'LIME', price: 1500, color: 0x8fd14f },
    { id: 'grape', name: 'GRAPE', price: 2500, color: 0x8338ec },
    { id: 'gold', name: 'GOLD', price: 4500, color: 0xf2c94c },
    // PVE: a Brute's purple hide.
    { id: 'ogre', name: 'OGRE HIDE', price: 5000, color: 0x7a4fb0, drop: 'brute' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vboardwalk', name: 'BOARDWALK TEAL', price: 1500, color: 0x2bb3a6, vendor: 'venice' },
    { id: 'vneon', name: 'NEON SIGN', price: 3500, color: 0x3ef0ff, vendor: 'rooftops' },
    { id: 'vconcrete', name: 'CONCRETE', price: 5000, color: 0xa8a39a, vendor: 'lariver' },
    { id: 'vmegaramp', name: 'MEGA RAMP', price: 7500, color: 0xd8d0c0, vendor: 'skatelab' },
    { id: 'vlightning', name: 'LIGHTNING', price: 11000, color: 0xfff36a, vendor: 'bigmountain' },
    { id: 'neonslime', name: 'NEON SLIME', price: 5000, color: 0xff3ea5, drop: 'map:rooftops' },
    // The new maps' skins (2026-10-26): Vineyard's VINE ROW, a deep red wine; Santorini's BLUE DOME, the sea under the cliffs.
    { id: 'merlot', name: 'MERLOT', price: 3500, color: 0x6b1f3a, mission: 'vineRow' },
    { id: 'aegean', name: 'AEGEAN', price: 3500, color: 0x1f5fbf, mission: 'blueDome' },
  ],
  // A pattern made from the board colour, on the deck's underside and a snowboard's top sheet
  // (see boardGraphic.ts). The swatch colour is just for the locker button.
  graphic: [
    { id: 'stock', name: 'PLAIN', price: 0, color: 0xb07c46 },
    { id: 'stripes', name: 'STRIPES', price: 1500, color: 0xf4f1ea },
    { id: 'checker', name: 'CHECKER', price: 2500, color: 0x1d1d22 },
    { id: 'flames', name: 'FLAMES', price: 4000, color: 0xff8e3c },
    { id: 'sunset', name: 'SUNSET', price: 5000, color: 0xff7aa8 },
    { id: 'graffiti', name: 'GRAFFITI BOMB', price: 3500, color: 0x5cff3a, mission: 'bombingRun' },
    { id: 'azulejo', name: 'AZULEJO', price: 3500, color: 0x2b5fb3, mission: 'forumLedges' },
    { id: 'bitghost', name: 'BIT GHOST', price: 25000, color: 0x3ef0ff, mission: 'bitGhost' },
    // The bridge in International Orange (see boardGraphic.ts).
    { id: 'goldengate', name: 'GOLDEN GATE', price: 6500, color: 0xc0362c, mission: 'hillScrub' },
    // Skatelab's specimen flask, bubbling neon green over graph paper (see boardGraphic.ts).
    { id: 'skatelab', name: 'LAB SPECIMEN', price: 8000, color: 0x5cff3a, mission: 'vertCheck' },
    // A wine label over the board colour, a bunch of grapes on it (Vineyard's GRAND CRU: see boardGraphic.ts).
    { id: 'grandcru', name: 'GRAND CRU', price: 8000, color: 0x6b1f3a, mission: 'grandCru' },
    // Strings of prayer flags, blue, white, red, green and yellow, across the board colour (Everest's SUMMIT PUSH).
    { id: 'prayerflags', name: 'PRAYER FLAGS', price: 8000, color: 0xf2c94c, mission: 'summitPush' },
  ],
  // The griptape's design, worn in the GRIP COLOR (see gripTape.ts). The swatch is just for the button.
  grip: [
    { id: 'stock', name: 'PLAIN', price: 0, color: 0x101012 },
    { id: 'stripes', name: 'STRIPES', price: 1000, color: 0xf4f1ea },
    { id: 'checker', name: 'CHECKERED', price: 1500, color: 0x8a8290 },
    { id: 'offset', name: 'OFFSET LINE', price: 1500, color: 0xf4f1ea },
    { id: 'cutout', name: 'BOLT CUTOUT', price: 2000, color: 0xb07c46 },
    { id: 'flames', name: 'FLAMES', price: 3500, color: 0xff8e3c },
    // Skatelab's hazard stripes, nose and tail, a bolt in the middle (see gripTape.ts).
    { id: 'hazard', name: 'HAZARD', price: 3500, color: 0xf2c94c, mission: 'labGap' },
  ],
  // The griptape's colour; its design's marks go light or dark against it.
  gripColor: [
    { id: 'stock', name: 'BLACK', price: 0, color: 0x101012 },
    { id: 'white', name: 'WHITE', price: 800, color: 0xe8e4dc },
    { id: 'red', name: 'RED', price: 1000, color: 0xb3202a },
    { id: 'blue', name: 'BLUE', price: 1000, color: 0x2b5fb3 },
    { id: 'mint', name: 'MINT', price: 1500, color: 0x6fd6ae },
    { id: 'pink', name: 'PINK', price: 1500, color: 0xff7aa8 },
    { id: 'gold', name: 'GOLD', price: 3000, color: 0xd9a92b },
    // The new maps' (on sale): a Vineyard's merlot.
    { id: 'merlot', name: 'MERLOT', price: 2500, color: 0x5a1a30 },
  ],
  wheels: [
    { id: 'stock', name: 'CREAM', price: 0, color: 0xfff1cf },
    { id: 'red', name: 'RED', price: 400, color: 0xd9534f },
    { id: 'blue', name: 'BLUE', price: 400, color: 0x3a86ff },
    // PVE: a Brute's, glowing green.
    { id: 'ecto', name: 'ECTOPLASM', price: 4000, color: 0x9ff5aa, drop: 'brute' },
    { id: 'mint', name: 'MINT', price: 800, color: 0xa8e6cf },
    { id: 'pink', name: 'PINK', price: 1200, color: 0xff5ec4 },
    { id: 'black', name: 'BLACK', price: 2000, color: 0x1d1d22 },
    { id: 'token', name: 'TOKEN', price: 7000, color: 0xc9a227, mission: 'lastTrain' },
    { id: 'mech', name: 'MECH CHROME', price: 8000, color: 0xdfe3ea, drop: 'boss:skatelab' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vcablecar', name: 'CABLE CAR RED', price: 2000, color: 0xc8302a, vendor: 'sanfrancisco' },
    { id: 'vsmog', name: 'SMOG', price: 5000, color: 0xb8a070, vendor: 'lariver' },
    { id: 'vicicle', name: 'ICICLE', price: 8000, color: 0xcdeeff, vendor: 'mountain' },
    { id: 'jelly', name: 'SEA JELLY', price: 4000, color: 0xf08acb, drop: 'map:venice' },
    { id: 'thunderbird', name: 'THUNDERBIRD', price: 5000, color: 0xffe03a, drop: 'map:bigmountain' },
    // PVP: 5 wins (see the ON FIRE mission). Light up as you roll.
    { id: 'flamewheels', name: 'FLAME WHEELS', price: 6000, color: 0xff5a1f, glow: 'move', mission: 'pvpWins5' },
    // The Atrium's FOOD COURT: hot pink, lit up as you roll.
    { id: 'disco', name: 'DISCO', price: 8000, color: 0xff3ea5, glow: 'move', mission: 'foodCourt' },
    // The new maps' (on sale): the Mall's pretzel stand, Everest's expedition red.
    { id: 'pretzel', name: 'PRETZEL', price: 2500, color: 0xc8823a },
    { id: 'sherpa', name: 'SHERPA RED', price: 3500, color: 0xa8222a },
    // Its PVE mage set pieces (see pve/mageGear.ts).
    ...MAGE_GEAR.wheels!,
  ],
  // The hangers and baseplates.
  trucks: [
    { id: 'stock', name: 'RAW', price: 0, color: 0xb8aeb4 },
    { id: 'black', name: 'BLACK', price: 600, color: 0x1d1d22 },
    { id: 'white', name: 'WHITE', price: 800, color: 0xe8e4dc },
    { id: 'red', name: 'RED', price: 800, color: 0xb3202a },
    { id: 'blue', name: 'BLUE', price: 800, color: 0x2b5fb3 },
    { id: 'mint', name: 'MINT', price: 1200, color: 0x6fd6ae },
    { id: 'pink', name: 'PINK', price: 1200, color: 0xff7aa8 },
    { id: 'gold', name: 'GOLD', price: 3000, color: 0xd9a92b },
  ],
  // The rubber either side of the hanger, on the kingpin.
  bushings: [
    { id: 'stock', name: 'GRAPE', price: 0, color: 0x2d1e3e },
    { id: 'black', name: 'BLACK', price: 300, color: 0x17171b },
    { id: 'white', name: 'WHITE', price: 300, color: 0xe8e4dc },
    { id: 'red', name: 'RED', price: 300, color: 0xd9342b },
    { id: 'yellow', name: 'YELLOW', price: 300, color: 0xf2c94c },
    { id: 'blue', name: 'BLUE', price: 300, color: 0x3a86ff },
    { id: 'pink', name: 'PINK', price: 300, color: 0xff5ec4 },
  ],
  // The deck's bolts, and the nuts on the trucks.
  bolts: [
    { id: 'stock', name: 'STEEL', price: 0, color: 0xc4c6cc },
    { id: 'black', name: 'BLACK', price: 300, color: 0x1d1d22 },
    { id: 'red', name: 'RED', price: 500, color: 0xd9342b },
    { id: 'blue', name: 'BLUE', price: 500, color: 0x3a86ff },
    { id: 'mint', name: 'MINT', price: 500, color: 0x6fd6ae },
    { id: 'pink', name: 'PINK', price: 500, color: 0xff5ec4 },
    { id: 'gold', name: 'GOLD', price: 1200, color: 0xd9a92b },
  ],
  // The hat's shape; it's worn in the HAT COLOR (the 'beanie' slot).
  hat: [
    { id: 'stock', name: 'BEANIE', price: 0, color: 0xf2c94c },
    { id: 'pom', name: 'POM BEANIE', price: 1500, color: 0xf2c94c },
    { id: 'cap', name: 'BACKWARDS CAP', price: 2000, color: 0xf2c94c },
    { id: 'bucket', name: 'BUCKET HAT', price: 2500, color: 0xf2c94c },
    { id: 'teamcap', name: 'SUNHAT', price: 5000, color: 0xf2c94c, mission: 'fullMenu' },
    // A carved jack-o'-lantern over the whole head, lit inside, always pumpkin orange (the hat colour doesn't take).
    { id: 'pumpkin', name: 'PUMPKIN HEAD', price: 6000, color: 0xff7a1a, trim: 0x3d6b2a, mission: 'pumpkinPatch' },
    // A bone-white skull over the whole head, dark sockets and a toothy grin (the hat colour doesn't take).
    { id: 'skull', name: 'SKULL HEAD', price: 6000, color: 0xeee6cf, trim: 0x1d1d22, mission: 'boneYard' },
    // A tall, floppy wizard's hat, its tip bent over, gold stars on it, a wide brim: midnight blue
    // in the stock hat colour, any hat colour bought paints it (the stars stay gold).
    { id: 'wizard', name: 'WIZARD HAT', price: 7000, color: 0x3b3a9e, trim: 0xffe066, mission: 'crystalOrbs' },
    // The new maps' hats, in the hat colour: the Schoolyard's mortarboard and its tassel, Santorini's
    // laurel wreath (the hair shows through), Galway's flat cap, its peak snapped down at the front.
    { id: 'gradcap', name: 'GRAD CAP', price: 8000, color: 0xf2c94c, mission: 'honorRoll' },
    { id: 'laurel', name: 'LAUREL WREATH', price: 8000, color: 0xf2c94c, mission: 'odyssey' },
    { id: 'flatcap', name: 'FLAT CAP', price: 8000, color: 0xf2c94c, mission: 'holyGround' },
    // DICE HEADS (ranked DICE: see the PVP missions): the head a die, the same size, pips for a face (no eyes), its colour
    // its own (the hat colour doesn't take). Shades still go on. DIAMOND's is the gold one, its pips glowing.
    { id: 'dicewhite', name: 'DICE HEAD', price: 4000, color: 0xf3f0e8, trim: 0x16141a, mission: 'diceWin' },
    { id: 'dicebronze', name: 'BRONZE DICE', price: 4000, color: 0xc4824c, trim: 0x3a2010, mission: 'diceBronze' },
    { id: 'dicesilver', name: 'SILVER DICE', price: 8000, color: 0xc6ccd4, trim: 0x23272e, mission: 'diceSilver' },
    { id: 'dicegold', name: 'GOLD DICE', price: 12000, color: 0xf5c934, trim: 0x5a3a00, mission: 'diceGold' },
    { id: 'dicediamond', name: 'DIAMOND DICE', price: 25000, color: 0xf5c935, trim: 0x8fe3ff, mission: 'diceDiamond' },
  ],
  beanie: [
    { id: 'stock', name: 'MUSTARD', price: 0, color: 0xf2c94c, dark: 0xc9a13a },
    { id: 'red', name: 'RED', price: 500, color: 0xd9534f },
    { id: 'navy', name: 'NAVY', price: 800, color: 0x2b3a67 },
    { id: 'forest', name: 'FOREST', price: 1200, color: 0x2e6b4f },
    { id: 'orange', name: 'ORANGE', price: 1800, color: 0xff8e3c },
    { id: 'white', name: 'WHITE', price: 3000, color: 0xf4f1ea },
    // Deeper than the stock mustard, for a gold skull (or a gold pumpkin).
    { id: 'gold', name: 'GOLD', price: 4500, color: 0xd9a92b, dark: 0xa87d1a },
    // PVE: a goblin's little red cap.
    { id: 'goblin', name: 'GOBLIN RED', price: 3000, color: 0xc0392b, drop: 'goblin' },
    { id: 'ratking', name: 'RAT KING', price: 8000, color: 0x7d7a80, drop: 'boss:newyork' },
    // The wizard's schools' colourways: yours for picking it in the spellbook (see wizard/caster.ts).
    { id: 'frostblue', name: 'FROST BLUE', price: 6000, color: 0x5cb8f0, drop: 'school:frost' },
    { id: 'firered', name: 'FIRE RED', price: 6000, color: 0xd8382a, drop: 'school:fire' },
    { id: 'arcanepurple', name: 'ARCANE PURPLE', price: 6000, color: 0x8f45e8, drop: 'school:arcane' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vlifeguard', name: 'LIFEGUARD RED', price: 1500, color: 0xe8402a, vendor: 'venice' },
    { id: 'vtaxi', name: 'TAXI YELLOW', price: 4000, color: 0xffcc00, vendor: 'newyork' },
    { id: 'vhazard', name: 'HAZARD ORANGE', price: 7500, color: 0xff8e1a, vendor: 'skatelab' },
    { id: 'vcloud', name: 'CLOUD WHITE', price: 12000, color: 0xf4f8ff, vendor: 'sidewalk' },
    { id: 'testgoo', name: 'TEST GOO', price: 5000, color: 0x3ef0d0, drop: 'map:skatelab' },
    // The new maps' (on sale): the School's chalkboard, Athens' Aegean, Dublin's stout.
    { id: 'chalkboard', name: 'CHALKBOARD', price: 2000, color: 0x2f4a3a },
    { id: 'aegean', name: 'AEGEAN', price: 3000, color: 0x1f6fc0 },
    { id: 'stout', name: 'STOUT', price: 3000, color: 0x2a1c14 },
    // Its PVE mage set pieces (see pve/mageGear.ts).
    ...MAGE_GEAR.beanie!,
  ],
  // The hair sticking out under the hat.
  hair: [
    { id: 'stock', name: 'BROWN', price: 0, color: 0x2e1d12 },
    { id: 'black', name: 'BLACK', price: 500, color: 0x121016 },
    { id: 'bleach', name: 'BLEACH', price: 1500, color: 0xf3e38c },
    { id: 'red', name: 'RED', price: 2000, color: 0xb3262a },
    { id: 'blue', name: 'BLUE', price: 2000, color: 0x2f6fd6 },
    { id: 'neon', name: 'NEON', price: 3000, color: 0x5cff3a },
    // Bleached all the way: the dearest dye job.
    { id: 'white', name: 'WHITE', price: 5000, color: 0xf4f1ea },
    // PVE: the Nightmare Sheep's.
    { id: 'wool', name: 'DREAM WOOL', price: 8000, color: 0xf4eefc, drop: 'boss:sidewalk' },
  ],
  // Sunglasses riding; on a snowboard, the goggles' lens tint. None keeps the stock orange lens.
  shades: [
    { id: 'stock', name: 'NONE', price: 0, color: 0xff9f43 },
    { id: 'black', name: 'BLACK', price: 800, color: 0x1b1b22 },
    { id: 'green', name: 'GREEN', price: 1500, color: 0x46c27a },
    { id: 'blue', name: 'MIRROR BLUE', price: 2000, color: 0x5fb8ff },
    { id: 'rose', name: 'ROSE', price: 2000, color: 0xff8fb8 },
    { id: 'gold', name: 'GOLD', price: 3000, color: 0xf2c94c },
    { id: 'smogcheck', name: 'SMOG CHECK', price: 3000, color: 0xffa62b, mission: 'channelSurf' },
    // Everest's BASE CAMP: glacier glasses, an icy lens (the goggles' on a snowboard).
    { id: 'glacier', name: 'GLACIER', price: 4000, color: 0x8fe8ff, mission: 'baseCamp' },
  ],
  // What kind of top it is; it's worn in the HOODIE colour (and its trim), as a hat in the HAT
  // COLOR (see SkaterModel.setGear). A puffer or a sweater bought in HOODIE goes over it as ever.
  top: [
    { id: 'stock', name: 'HOODIE', price: 0, color: 0x2b2530 },
    // No hood, no strings, no pocket: a ribbed collar round the neck.
    { id: 'crewneck', name: 'CREWNECK', price: 1500, color: 0x2b2530 },
    // The hood and strings, a zip right down the front, and a hand pocket each side.
    { id: 'zipup', name: 'ZIP-UP', price: 2500, color: 0x2b2530 },
    // No hood: a standing collar and a short zip at the chest.
    { id: 'halfzip', name: 'HALF ZIP', price: 3500, color: 0x2b2530 },
    // A standing collar, a zip right down, and stripes down the sleeves in the trim colour.
    { id: 'track', name: 'TRACK JACKET', price: 5000, color: 0x2b2530 },
  ],
  hoodie: [
    { id: 'stock', name: 'CHARCOAL', price: 0, color: 0x2b2530, dark: 0x1a1423 },
    { id: 'heather', name: 'HEATHER', price: 1000, color: 0x8a8290 },
    { id: 'forest', name: 'FOREST', price: 1500, color: 0x2e6b4f },
    { id: 'rust', name: 'RUST', price: 2000, color: 0xa4502e },
    { id: 'lilac', name: 'LILAC', price: 3000, color: 0xb9a6e0 },
    { id: 'sky', name: 'SKY', price: 4500, color: 0x7fb8e6 },
    { id: 'pink', name: 'PINK', price: 6000, color: 0xff8fb8 },
    // Dreamland's hills in spring.
    { id: 'meadow', name: 'MEADOW', price: 3500, color: 0x8cc66b, mission: 'dreamLine' },
    // A puffer jacket over the hoodie: quilted, its seams dark grey, hood and drawstrings as ever (see SkaterModel.setGear).
    // An ugly Halloween sweater: no hood, no pocket, no strings; a knitted zigzag yoke, bats and
    // pumpkins round the body, SCREAM KING across the chest, the ribbing in orange (see screamSweater.ts).
    { id: 'screamking', name: 'SCREAM KING', price: 9000, color: 0x3b2160, dark: 0xff7a1a, trim: 0xff7a1a, mission: 'screamKing' },
    { id: 'stormrider', name: 'STORM PUFFER', price: 8000, color: 0x141418, seam: 0x3a3a42, mission: 'stormRun' },
    // The new maps' hoodies: a varsity red with cream strings (Schoolyard's HALL PASS), a teal
    // windbreaker with pink (the Atrium's ESCALATOR), and a cream fisherman's knit (Galway's PUB CRAWL).
    { id: 'letterman', name: 'LETTERMAN', price: 3500, color: 0x8c1c24, trim: 0xf4f1ea, mission: 'hallPass' },
    { id: 'windbreaker', name: 'WINDBREAKER', price: 3500, color: 0x2bb3a6, trim: 0xff3ea5, mission: 'escalator' },
    { id: 'aran', name: 'ARAN KNIT', price: 3500, color: 0xe9e0c8, trim: 0xb8a888, mission: 'pubCrawl' },
    // Santorini's WHITEWASH: whitewashed walls, the domes' blue in the strings.
    { id: 'whitewash', name: 'WHITEWASH', price: 3500, color: 0xf6f3ec, trim: 0x1f5fb0, mission: 'whitewash' },
    // The new maps' (on sale): the School's bus, Dublin's emerald, Everest's summit orange.
    { id: 'schoolbus', name: 'SCHOOL BUS', price: 3000, color: 0xffb81c, trim: 0x1d1d22 },
    { id: 'emerald', name: 'EMERALD ISLE', price: 4000, color: 0x1a8a4a, trim: 0xf4f1ea },
    { id: 'summitorange', name: 'SUMMIT ORANGE', price: 5000, color: 0xff5a1a, trim: 0x1d1d22 },
    // PVE drops (see pve/skins.ts): a slime's goo.
    { id: 'slime', name: 'SLIME', price: 3000, color: 0x5fd06a, dark: 0x3e9a48, drop: 'slime' },
    // PVE bosses' (see pve/boss.ts): beat one for its skin.
    { id: 'kingcrab', name: 'KING CRAB', price: 8000, color: 0xe0503a, dark: 0xa8382a, drop: 'boss:venice' },
    { id: 'oni', name: 'NEON ONI', price: 8000, color: 0xff3ea5, dark: 0xb02a74, drop: 'boss:rooftops' },
    { id: 'yeti', name: 'YETI FUR', price: 8000, color: 0xeef4ff, dark: 0xc4ccdc, drop: 'boss:mountain' },
    { id: 'frostblue', name: 'FROST BLUE', price: 6000, color: 0x3a8ad0, dark: 0x23466e, drop: 'school:frost' },
    { id: 'firered', name: 'FIRE RED', price: 6000, color: 0xb02a20, dark: 0x6a1e16, drop: 'school:fire' },
    { id: 'arcanepurple', name: 'ARCANE PURPLE', price: 6000, color: 0x6a30b8, dark: 0x41206e, drop: 'school:arcane' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vfog', name: 'FOG GREY', price: 2500, color: 0x9aa3ad, vendor: 'sanfrancisco' },
    { id: 'vsakura', name: 'SAKURA', price: 3500, color: 0xffb3c6, vendor: 'rooftops' },
    { id: 'vsubway', name: 'SUBWAY GREEN', price: 4500, color: 0x2f6f3a, vendor: 'newyork' },
    { id: 'vlasunset', name: 'LA SUNSET', price: 5500, color: 0xff7a4a, vendor: 'lariver' },
    { id: 'vgaudi', name: 'GAUDI GOLD', price: 6500, color: 0xe8b030, vendor: 'barcelona' },
    { id: 'valpine', name: 'ALPINE', price: 8500, color: 0x2a6a4a, vendor: 'mountain' },
    { id: 'vthunder', name: 'THUNDERHEAD', price: 10000, color: 0x3a3a6a, vendor: 'bigmountain' },
    { id: 'vdaydream', name: 'DAYDREAM', price: 12000, color: 0xc8b4ff, vendor: 'sidewalk' },
    { id: 'fogbank', name: 'FOG BANK', price: 4000, color: 0xb8c0cc, drop: 'map:sanfrancisco' },
    { id: 'snowowl', name: 'SNOW OWL', price: 5000, color: 0xf4f4f4, drop: 'map:mountain' },
    // Its PVE mage set pieces (see pve/mageGear.ts).
    ...MAGE_GEAR.hoodie!,
  ],
  // One extra at a time, in its colour.
  accessory: [
    { id: 'stock', name: 'NONE', price: 0, color: 0x2b2530 },
    // (Ids kept from the wallet chain and headphones these replaced, so saves keep them.)
    { id: 'chain', name: 'KEYS', price: 2000, color: 0xff7a3c },
    { id: 'headphones', name: 'EARMUFFS', price: 2500, color: 0xf4f1ea },
    { id: 'scarf', name: 'SCARF', price: 3000, color: 0xd9534f },
    { id: 'goldchain', name: 'S CHAIN', price: 6000, color: 0xf2c94c },
    { id: 'cape', name: 'CAPE', price: 5000, color: 0xb3202a },
    { id: 'cowl', name: 'HERO COWL', price: 8000, color: 0x1d1d22 },
    { id: 'headband', name: 'RONIN', price: 7500, color: 0xc0242c, mission: 'ronin' },
    { id: 'liftticket', name: 'LIFT TICKET', price: 3000, color: 0xf4f1ea, mission: 'sendIt' },
    // Drawstrings down to the knees, on whatever hoodie (or the puffer) is on, in place of its own (see SkaterModel.setGear).
    { id: 'noodle', name: 'NOODLE STRINGS', price: 6000, color: 0xf4f1ea, mission: 'bowlRat' },
    // Slung across the back in its sheath (in this colour).
    { id: 'katana', name: 'KATANA', price: 3000, color: 0x8c1c24, mission: 'neonLine' },
    // The School's RECESS: a bookbag on both shoulders, in this colour, a front pocket and a patch on it.
    { id: 'backpack', name: 'BOOKBAG', price: 4000, color: 0x3a5fc8, mission: 'recess' },
    // A clean white bedsheet over the head and body, two eye holes cut in it, its hem swinging
    // round the knees (see SkaterModel.setGear). It covers the hat, shades and smoke.
    { id: 'ghostsheet', name: 'GHOST SHEET', price: 6000, color: 0xf6f4ef, mission: 'ghostHunt' },
    // Little flames licking up off the whole rider (see flameAura.ts).
    { id: 'flameaura', name: 'FLAME AURA', price: 8000, color: 0xff7a1a, mission: 'wildfire' },
    // A long grey wizard's beard down the chest, swaying as you ride, a moustache over it; the cig
    // pokes out through it (see SkaterModel.setGear).
    { id: 'wizardbeard', name: 'WIZARD BEARD', price: 7000, color: 0xd8d8de, mission: 'crystalOrbs' },
    // A boxing glove on each hand: worn, you throw a jab with the front hand at any local you ride up to (see Bots.punch).
    { id: 'gloves', name: 'BOXING GLOVES', price: 6000, color: 0xd42a2a, mission: 'knockout' },
    // Strapped on the back, twin thrusters: hold 2 (L3 on a controller) in the air to boost (see jetpack.ts).
    // The last thing in the game: every mission done and every other piece of gear owned.
    { id: 'jetpack', name: 'JETPACK', price: 250000, color: 0xb8bcc4, everything: true },
  ],
  // The cape's colour (see SkaterModel.setGear): its cord takes a darker shade, the clasp stays gold.
  capeColor: [
    { id: 'stock', name: 'RED', price: 0, color: 0xb3202a },
    { id: 'black', name: 'BLACK', price: 1500, color: 0x1d1d22 },
    { id: 'royal', name: 'ROYAL BLUE', price: 2000, color: 0x2b4fb3 },
    { id: 'purple', name: 'PURPLE', price: 2500, color: 0x6a2bb3 },
    { id: 'emerald', name: 'EMERALD', price: 2500, color: 0x1f8a52 },
    { id: 'white', name: 'WHITE', price: 3000, color: 0xf4f1ea },
    { id: 'pink', name: 'PINK', price: 3500, color: 0xff7aa8 },
    { id: 'gold', name: 'GOLD', price: 6000, color: 0xd9a92b },
    // PVE: a bat's wings.
    { id: 'batwing', name: 'BAT WING', price: 3000, color: 0x3a2350, drop: 'bat' },
    { id: 'mosaic', name: 'MOSAIC', price: 8000, color: 0x2b9fb3, drop: 'boss:barcelona' },
    { id: 'storm', name: 'STORM', price: 8000, color: 0x3a4a8a, drop: 'boss:bigmountain' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vflamenco', name: 'FLAMENCO', price: 6500, color: 0xc0182a, vendor: 'barcelona' },
    { id: 'vaurora', name: 'AURORA', price: 9000, color: 0x6ae8c8, vendor: 'mountain' },
    { id: 'parrot', name: 'PARROT GREEN', price: 5000, color: 0x3ec05a, drop: 'map:barcelona' },
    // Its PVE mage set pieces (see pve/mageGear.ts).
    ...MAGE_GEAR.capeColor!,
  ],
  // How the pants are cut; they're worn in the PANTS colour (see SkaterModel.setGear).
  fit: [
    { id: 'stock', name: 'BAGGY', price: 0, color: 0xb89878 },
    // Tapered down to a ribbed cuff at the ankle, drawstrings dangling from the waist.
    { id: 'sweats', name: 'SWEATPANTS', price: 2000, color: 0xb89878 },
    // Mega baggy: twice as wide as the stock pair, piling up over the shoes.
    { id: 'bigboys', name: 'BIG BOYS', price: 6000, color: 0xb89878 },
  ],
  pants: [
    { id: 'stock', name: 'KHAKI', price: 0, color: 0xb89878, dark: 0x946f6a, seam: 0x7d5c52 },
    { id: 'denim', name: 'DENIM', price: 800, color: 0x4a6a9a },
    { id: 'black', name: 'BLACK', price: 1200, color: 0x2a2a30 },
    { id: 'olive', name: 'OLIVE', price: 1800, color: 0x6b7a3e },
    { id: 'cream', name: 'CREAM', price: 2500, color: 0xe8dcc0 },
    { id: 'red', name: 'RED', price: 4000, color: 0xa33a3a },
    // Printed with woodland camo (see camoTexture in model.ts); its pockets and hems plain olive.
    { id: 'spillway', name: 'CAMO', price: 7500, color: 0x5c6b34, dark: 0x5c6b34, seam: 0x3f4a2a, mission: 'concreteWave' },
    // Everest's DEATH ZONE: expedition-yellow down.
    { id: 'summitdown', name: 'SUMMIT DOWN', price: 3500, color: 0xffc21a, mission: 'deathZone' },
    // The Mall's MALL RAT: acid wash, as the mall had in the 80s; Galway's STONE WALLS: Donegal tweed.
    { id: 'acidwash', name: 'ACID WASH', price: 3500, color: 0x9ab4d4, dark: 0x6a84a8, mission: 'mallRat' },
    { id: 'tweed', name: 'TWEED', price: 3500, color: 0x7a6a4e, mission: 'stoneWalls' },
    // The new maps' (on sale): Malibu's sand, Athens' marble, Everest's icefall.
    { id: 'malibu', name: 'MALIBU SAND', price: 2500, color: 0xe4c89a },
    { id: 'marble', name: 'MARBLE', price: 4000, color: 0xdedad2 },
    { id: 'icefall', name: 'ICEFALL', price: 5000, color: 0xbfe0f0 },
    // PVE: a skeleton's.
    { id: 'bone', name: 'BONE', price: 3000, color: 0xe8e2d0, dark: 0xb8b09a, drop: 'skeleton' },
    { id: 'golem', name: 'GOLEM STONE', price: 8000, color: 0x8a8a90, dark: 0x5e5e66, drop: 'boss:sanfrancisco' },
    { id: 'croc', name: 'CROC HIDE', price: 8000, color: 0x4a7a3a, dark: 0x2f5226, drop: 'boss:lariver' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vbayblue', name: 'BAY BLUE', price: 2500, color: 0x2a5a8a, vendor: 'sanfrancisco' },
    { id: 'vbrick', name: 'BRICK', price: 4500, color: 0x8a3a2a, vendor: 'newyork' },
    { id: 'vlabcoat', name: 'LAB COAT', price: 7000, color: 0xf4f4f4, vendor: 'skatelab' },
    { id: 'vsummit', name: 'SUMMIT WHITE', price: 10000, color: 0xf0f4ff, vendor: 'bigmountain' },
    { id: 'sludge', name: 'SEWER SLUDGE', price: 4000, color: 0x6a7a3a, dark: 0x4a5428, drop: 'map:newyork' },
    { id: 'pyjamas', name: 'PYJAMAS', price: 5000, color: 0x9a8ae0, dark: 0x6a5ab0, drop: 'map:sidewalk' },
    // Its PVE mage set pieces (see pve/mageGear.ts).
    ...MAGE_GEAR.pants!,
  ],
  // The low-tops' main colour; on a snowboard, the boots'.
  // Each pair's a colourway (see skater/shoe.ts): `color` the overlays and outsole, `trim` the base
  // panels, laces and tongue (white when left out), `dark` the midsole (white when left out).
  shoes: [
    { id: 'stock', name: 'CREAM', price: 0, color: 0xe9d9b4, trim: 0xfbf6ea },
    { id: 'black', name: 'BLACK', price: 400, color: 0x2a2a30 },
    { id: 'red', name: 'RED', price: 800, color: 0xc93a36 },
    { id: 'blue', name: 'BLUE', price: 800, color: 0x1f2f5c, trim: 0x7fb0e0, dark: 0xb07a45 },
    { id: 'mint', name: 'MINT', price: 1200, color: 0x3f9a6e, trim: 0xd6f2e4 },
    { id: 'pink', name: 'PINK', price: 2000, color: 0xe58aa4, trim: 0xf8e2e8 },
    // PVE: the vendor's gold, for clearing a stage.
    { id: 'merchant', name: 'MERCHANT GOLD', price: 5000, color: 0xd8b24a, trim: 0x26242b, drop: 'stage' },
    // Sold by PVE's vendor on each map (see pve/vendorUi.ts).
    { id: 'vsandy', name: 'SANDY', price: 1200, color: 0xc9a46a, trim: 0xf1e6cf, dark: 0xb07a45, vendor: 'venice' },
    { id: 'vtatami', name: 'TATAMI', price: 3000, color: 0x5c6b3a, trim: 0xe3d6a8, vendor: 'rooftops' },
    { id: 'vazul', name: 'AZUL', price: 6000, color: 0x2b5fb3, trim: 0xe9d24a, vendor: 'barcelona' },
    { id: 'vstardust', name: 'STARDUST', price: 13000, color: 0xb98ae0, trim: 0xffd6f0, dark: 0xe6dcff, vendor: 'sidewalk' },
    { id: 'sprayblue', name: 'SPRAY BLUE', price: 4000, color: 0x2a5ad8, trim: 0xcfd3da, drop: 'map:lariver' },
    // The Vineyard's CRUSH PAD: stained from stomping the grapes.
    { id: 'grapestomp', name: 'GRAPE STOMP', price: 3500, color: 0x6a2a6e, trim: 0xd9c2e0, dark: 0x8a4a8e, mission: 'crushPad' },
    // The new maps' (on sale): Malibu's blush, the Mall's arcade purple, Dublin's wellies.
    { id: 'blush', name: 'BLUSH', price: 2000, color: 0xe08a80, trim: 0xfbe6e2 },
    { id: 'arcade', name: 'ARCADE', price: 3000, color: 0x7a3aff, trim: 0x232129, dark: 0x3ef0d0 },
    { id: 'wellies', name: 'WELLIES', price: 2500, color: 0x2d4a2a, trim: 0x6f8a5a, dark: 0x1e1e22 },
    // Its PVE mage set pieces (see pve/mageGear.ts).
    ...MAGE_GEAR.shoes!,
  ],
  // What's in the rider's mouth, and the smoke it lets off (see SkaterModel.smoke).
  smoke: [
    { id: 'stock', name: 'CIG', price: 0, color: 0xf4f1ea },
    { id: 'none', name: 'NONE', price: 0, color: 0x2b2530 },
    { id: 'joint', name: 'VENICE SPECIAL', price: 2500, color: 0x9cc48a, mission: 'boardwalkSesh' },
  ],
  // Sparks off your grinds and dust on your landings; on snow, coloured spray off carves,
  // landings and grinds (see trails.ts). Rainbow cycles through the colours.
  trail: [
    { id: 'stock', name: 'NONE', price: 0, color: 0x2b2530 },
    { id: 'sparks', name: 'SPARKS', price: 3000, color: 0xffc65c },
    { id: 'pink', name: 'PINK', price: 4000, color: 0xff7aa8 },
    { id: 'mint', name: 'MINT', price: 4000, color: 0x7fe0b8 },
    { id: 'bitcoin', name: 'BITCOIN', price: 6000, color: 0xf7931a },
    { id: 'rainbow', name: 'RAINBOW', price: 8000, color: 0xb9a6e0 },
    // Slow grey mist that hangs; mosaic shards that glint as they fall; glitchy pixels that freeze in the air.
    { id: 'fogcity', name: 'FOG CITY', price: 3000, color: 0xb8bcc4, mission: 'fourCorners' },
    { id: 'gaudi', name: 'GAUDI', price: 8000, color: 0x2b8fd6, mission: 'hubbaKiller' },
    { id: 'bitghost', name: 'BIT GHOST', price: 25000, color: 0x3ef0ff, mission: 'bitGhost' },
    // PVP: 10 wins (see the INFERNO mission). Fire off every grind and landing.
    { id: 'inferno', name: 'INFERNO', price: 12000, color: 0xff4a1a, mission: 'pvpWins10' },
    // Magic poofs in your wizard school's colours (purple before one's picked): picking a school unlocks it.
    { id: 'magic', name: 'MAGIC', price: 12000, color: 0xb05cff, drop: 'school:any' },
  ],
  // A little companion that follows you round on every map (see skater/friends.ts): each id here
  // is a registered friend (see skater/friendRoster.ts).
  friend: [
    { id: 'stock', name: 'NONE', price: 0, color: 0x2b2530 },
    // Skatelab's lab rat, in its little red helmet: won by spinning a 540 over the mega ramp's gap.
    { id: 'labrat', name: 'LABRAT', price: 9000, color: 0xf4f1ea, mission: 'mega540' },
    // The ginger tabby up a tree in Dreamland: grab it out of the branches in the air (see world/sidewalk.ts).
    { id: 'cat', name: 'CAT', price: 9000, color: 0xf2a65a, mission: 'catInTree' },
    // A dachshund (see skater/friendDog.ts), for sale: red and smooth as it comes; its DOG COLOR, PATTERN and HAIR below.
    { id: 'dog', name: 'WIENER DOG', price: 10000, color: 0xb85a2a, trim: 0xcf7a44 },
    // A wild tom for Thanksgiving (see skater/friendTurkey.ts): struts with its tail fanned, gobbles, pecks about.
    { id: 'turkey', name: 'TURKEY', price: 10000, color: 0x5a3a28, trim: 0x9ec4e0 },
  ],
  // The CAT's coat (see skater/friendCat.ts COATS): ARYA, the ginger it comes in (with her halo), or another, for sale
  // once you've won the cat. Each is a FRIEND of its own, worn when the cat is (see friendWorn).
  catCoat: [
    // In memory of Arya, the ginger tabby, who passed away in October 2026.
    { id: 'stock', name: 'ARYA', price: 0, color: 0xf2a65a, note: 'My sweet queen' },
    { id: 'blackcat', name: 'BLACK CAT', price: 4000, color: 0x2e2a33, after: 'catInTree' },
    { id: 'greytabby', name: 'GREY TABBY', price: 4500, color: 0x9ea2a8, after: 'catInTree' },
    { id: 'tuxedo', name: 'TUXEDO', price: 5000, color: 0x2e2a33, after: 'catInTree' },
    { id: 'whitecat', name: 'WHITE CAT', price: 5500, color: 0xf5f3ee, after: 'catInTree' },
    { id: 'tortie', name: 'TORTIE', price: 6000, color: 0x2e2a33, after: 'catInTree' },
    { id: 'russianblue', name: 'RUSSIAN BLUE', price: 6500, color: 0x7f8c9e, after: 'catInTree' },
    { id: 'calico', name: 'CALICO', price: 7500, color: 0xf6f2ea, after: 'catInTree' },
    { id: 'siamese', name: 'SIAMESE', price: 8000, color: 0xeee2c8, trim: 0x4b3324, after: 'catInTree' },
  ],
  // The WIENER DOG's colour, pattern and coat (see skater/friendDog.ts DOG_COLORS), for sale once
  // you've the dog: any colour goes with any pattern and either coat, and all of them on the dog
  // (see friendWorn). Each id here is a DOG_COLORS key ('stock': red). trim: the tan points.
  dogCoat: [
    { id: 'stock', name: 'RED', price: 0, color: 0xb85a2a, trim: 0xcf7a44 },
    { id: 'blonde', name: 'BLONDE', price: 3000, color: 0xe3bf86, trim: 0xf3dfb6, after: 'friend:dog' },
    { id: 'blacktan', name: 'BLACK & TAN', price: 3500, color: 0x231d22, trim: 0xb8692e, after: 'friend:dog' },
    { id: 'choctan', name: 'CHOCOLATE', price: 4000, color: 0x5b3420, trim: 0xc6874e, after: 'friend:dog' },
    { id: 'blackcream', name: 'BLACK & CREAM', price: 4500, color: 0x231d22, trim: 0xf0dcb4, after: 'friend:dog' },
    { id: 'bluetan', name: 'BLUE GREY', price: 5500, color: 0x6e7684, trim: 0xc9a07a, after: 'friend:dog' },
    { id: 'isabella', name: 'ISABELLA', price: 6500, color: 0xb49a86, trim: 0xe4c6a2, after: 'friend:dog' },
  ],
  dogPattern: [
    { id: 'stock', name: 'PLAIN', price: 0, color: 0x231d22, trim: 0xb8692e },
    // Lighter patches scattered over the dark, an odd blue eye now and then.
    { id: 'dapple', name: 'DAPPLE', price: 5000, color: 0x231d22, trim: 0xb8692e, after: 'friend:dog' },
    // Big white patches, a white bib, blaze, socks and tail tip.
    { id: 'piebald', name: 'PIEBALD', price: 5000, color: 0x231d22, trim: 0xb8692e, after: 'friend:dog' },
  ],
  dogHair: [
    { id: 'stock', name: 'SMOOTH', price: 0, color: 0xb85a2a, trim: 0xcf7a44 },
    // Silky feathering on its ears, chest, belly, legs and tail, every bit of it swinging.
    { id: 'long', name: 'LONGHAIR', price: 7500, color: 0xb85a2a, trim: 0xcf7a44, after: 'friend:dog' },
  ],
  // How you go down when you bail, and come back to ride on (see skater/bailFx.ts): the ANIMATIONS tab.
  bail: [
    // Limp: thrown off the board, tumbling, lying where you land, then up again.
    { id: 'stock', name: 'RAGDOLL', price: 0, color: 0xf2c94c },
    // A ragdoll, and your spirit floats up out of you, halo and all.
    { id: 'ghost', name: 'GHOST', price: 4000, color: 0xf4f1ea },
    // Burst into a cloud of pixels, which fly back together at the respawn.
    { id: 'pixel', name: 'PIXELATE', price: 5000, color: 0xff7aa8 },
    // Frozen solid in a block of ice that slides, tips and smashes; thawed out at the respawn.
    { id: 'frozen', name: 'FROZEN', price: 6500, color: 0x8fe3ff },
    // Beamed away in a column of light, and beamed back in at the respawn.
    { id: 'teleport', name: 'TELEPORT', price: 8000, color: 0x3ef0ff },
  ],
  // What goes off by you when you land something big and steezy (see skater/bell.ts): the ANIMATIONS tab.
  yeet: [
    { id: 'stock', name: 'NONE', price: 0, color: 0x9aa3ad },
    // A gold bell pops up beside you, swings and rings, and is gone.
    { id: 'luhbell', name: 'LUH BELL', price: 20000, color: 0xf2c94c },
  ],
};

/** The FRIEND to follow you: the one worn, the CAT in its CAT COLOR, the WIENER DOG in its colour, pattern and coat. */
export function friendWorn(gear: Record<GearSlot, GearItem>): string {
  if (gear.friend.id === 'dog') {
    const color = gear.dogCoat && gear.dogCoat.id !== 'stock' ? gear.dogCoat.id : 'red';
    const pattern = gear.dogPattern && gear.dogPattern.id !== 'stock' ? gear.dogPattern.id : 'plain';
    const hair = gear.dogHair && gear.dogHair.id !== 'stock' ? gear.dogHair.id : 'smooth';
    return `dog_${color}_${pattern}_${hair}`;
  }
  return gear.friend.id === 'cat' && gear.catCoat && gear.catCoat.price > 0 ? gear.catCoat.id : gear.friend.id;
}

/** A FRIEND's own rows (CAT COLOR; DOG COLOR, PATTERN and HAIR): which friend each dresses. */
export const FRIEND_SLOTS: Partial<Record<GearSlot, string>> = { catCoat: 'cat', dogCoat: 'dog', dogPattern: 'dog', dogHair: 'dog' };

/**
 * EXTRAs that take the same spot, so only one of each group is worn at once: putting one on
 * takes the others off (see wear in locker.ts). The cowl covers the whole head, so the
 * earmuffs can't go over it; the scarf and the gold chain both sit round the neck; the cape
 * and the katana both hang down the back; the ghost sheet goes over all of those.
 */
export const EXTRA_CLASHES: readonly (readonly string[])[] = [
  ['cowl', 'headphones'],
  ['cowl', 'headband'],
  ['scarf', 'goldchain'],
  ['cape', 'katana'],
  ['cape', 'jetpack'],
  ['katana', 'jetpack'],
  // The sheet goes over everything worn on the head, round the neck or down the back.
  ...['cowl', 'headphones', 'headband', 'scarf', 'goldchain', 'cape', 'noodle', 'katana', 'wizardbeard', 'jetpack'].map((id) => ['ghostsheet', id]),
];
/** The EXTRAs that cover the head, hiding the hat: choosing a hat takes them off, so you see what you picked. */
export const HEAD_COVERS: readonly string[] = ['cowl', 'ghostsheet'];

/** The EXTRAs that can't be worn with `id` (none for most). */
export function clashesWith(id: string): string[] {
  return EXTRA_CLASHES.filter((group) => group.includes(id)).flatMap((group) => group.filter((other) => other !== id));
}

export function gearItem(slot: GearSlot, id: string): GearItem {
  return GEAR[slot].find((g) => g.id === id) ?? GEAR[slot][0];
}
