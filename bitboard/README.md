# bitboard/

Bitboard's engine, copied unchanged from `~/Projects/Skate/src` (commit `799c18f`) so the riding here
is exactly the game's: the skater physics, input (keyboard, controller, phone thumbs), the rider
model and its poses, bails, no clip flying, the chase camera, the world/builder and the street spots.

The only edit is dropping `replay.ts`'s CSS import (Next only takes global CSS in `_app`; the phone
controls' styles are in `styles/bitboard.css`). It's left out of eslint so it can stay byte-for-byte.

To update it, re-copy the same files from the game (the list is every file the portfolio imports from
here, plus what those import).
