# Run & Bun snapshot decoder

Run `npm run build`, serve `dist`, and open `snapshot-decoder.html`. The calculator
also links to it beside **Import box**. Select a John GBA `.jg0` through `.jg9`
snapshot, decode, and download the JSON. No ROM file is needed. No file
contents are uploaded. The page uses native `DecompressionStream`, so use a
current browser.

On `index.html`, **Import box** loads that JSON and selects the imported
collection immediately. **Import replaces all existing saved collections**;
use **Export All** first if you need to keep them.

The **Encounters** view shows the active collection's snapshot catches (party
and every PC box, including fainted boxes). Locations remain selectable after
a catch; floors sharing a met location are marked together but keep their own
tables. Each caught location shows the sprites of its catches. Search by
Pokemon to see the highest adjusted encounter rate beside each matching location.
Select a location for the breakdown by method. Direct
evolution stages share a rate row, but sibling evolutions stay separate.
If multiple branches and their common ancestor appear together, the ancestor
has its own row so its odds are not counted twice. Adjusted rates
assume unlimited rerolls for already-owned evolution lines. Without a snapshot,
only base odds are known. Released Pokemon and failed encounters cannot be
inferred. Unmapped met IDs are shown separately, not assigned to a route.

The offline land, fishing and surfing tables come from the **Encounter Tables**
sheet in `docs/Pokémon Locations.xlsx`. After changing the workbook, regenerate
them with `python3 scripts/generate-encounters.py`.

## Output

The top level retains the existing collection dictionary:

```text
{
  "<collection name>": {
    "customSets": { "<species>": { "<nickname>": <calculator set> } },
    "party": [ "<species> (<nickname>)" ],
    "gameStateSnapshot": <GameStateSnapshot>
  }
}
```

Set names use each Pokemon's nickname. Duplicate nicknames within the same
species receive numbered suffixes (`Sparky`, `Sparky 2`), without taking another
Pokemon's original nickname. Blank nicknames use the species name with a warning;
reserved object keys receive a suffix and warning. Party order and original
box/slot locations are preserved in snapshot metadata. Eggs/bad eggs remain in the snapshot
but are omitted from calculator sets with explicit export warnings.

Each Pokemon that can mega evolve also gets a box set for each mega form whose
stone is owned in the bag or held by a Pokemon (for
example `Charizard-Mega-X` and `Charizard-Mega-Y`) under the same set name, with
the same level, nature, IVs/EVs and moves, the mega form's ability, and the
matching mega stone held. Mega sets are never added to the party and have no
snapshot metadata of their own. Saving changes to either form in the calculator
copies its level, nature, IVs/EVs and moves to the other forms' sets with the
same name, keeping each form's own ability and item.

`GameStateSnapshot` is JSON-only data, versioned with `schemaVersion: 1`:

- Party and all 14 boxes: identity fields, original locations, box names, species,
  level/experience, nature, ability, IVs/EVs, items, moves, current PP and PP Ups.
- Party HP/stats/status are read from live RAM, not the older cartridge-save copy.
  Box HP/stats/status describe the game's verified withdrawal conversion, not an
  optional healing action. Box PP is **not** refilled.
- All eight bag pockets with decrypted quantities, plus item totals counting each
  owned held item once. Opponent and active-battler records are not extra copies.
- Progress: defeated-trainer IDs, battle activity and raw battle-type flags.
  The opponent trainer ID is retained only during battle.
- Partial battle memory: battlers and opponent party, active party indices,
  abilities/types, stages, HP/PP/status words, last moves, confirmed restriction
  fields (including Encore, first-turn-out and protection-use history), raw
  condition/timer blocks, AI scores/flags and RNG seed.

Indices are zero-based. Pokemon `id` is a **snapshot-local location key**, not a
cross-import identity claim; original trainer ID and personality are retained
separately. `null` move/item means an explicit empty ID (or the documented
last-move sentinel, retained in `lastUsedMoveRaw`). Opponent maximum PP is `null`
because observed trainer PP is not reliably described by stored PP Ups.

For snapshot-backed collections, the player's held-item options are limited to
items in the snapshot's bag or held by party or boxed Pokemon. Quantities are not
enforced while planning; syncing again refreshes the available items. Collections
without snapshot metadata retain their usual item options.

HP, PP, and battle details are retained in `gameStateSnapshot` for future integration,
not applied to the calculator or simulator. Editing sets does not rewrite the
original snapshot metadata. Import validates the calculator collection shape;
retained snapshot metadata is not validated as simulator input.

## Boundaries

Only the researched John GBA format-10, 740,238-byte decompressed layout and
the bundled reference Run & Bun game-data tables are supported. Other ROM
revisions or modified games are not verified; the snapshot alone does not prove
which ROM produced it. RAM layout, checksum, pointer and ID validation still
apply, but cannot detect every incompatible revision.
A `.sav` is a battery save, not an emulator
snapshot; a `.jsN` is a screenshot. Neither is accepted by this page. The existing
Pokemon Null exporter is unchanged.

The box adapter rejects species, abilities, held items or moves the calculator
cannot represent, rather than silently dropping them. The reusable snapshot
decoder remains independent of calculator export.

**Battle activity uses `gMain.inBattle`; phase remains unknown.** For the supported
layout this is bit 1 at `0x030026F9` (`gMain + 0x439`), matching the
[Emerald main-state field](https://github.com/pret/pokeemerald/blob/master/include/main.h).
It distinguishes the supplied outside-battle and Youngster Joey snapshots, whereas
both retain the same battler count and battle-type flags. Battle records can remain
in RAM after a battle (including on the PC screen); do not infer an ongoing battle
from `battlerCount`. Protection-use history is not the current Protect shield. Status
masks, delayed effects, suppression/consumption and all timer meanings are not
fully mapped; raw values and coverage/limitations are retained rather than
inventing false/zero facts. AI scratch scores can be stale/uncomputed. Reading
the RNG seed does not predict the next decision.

Trainer-defeat flags are decoded from SaveBlock1 + `0x1614`, with trainer IDs
using flag base `0x500`, verified against the reference ROM's flag getter/setter
and victory path. The current opponent ID is retained only during battle;
outside-battle opponent memory is stale. These flags do not by themselves prove
the next mechanically required trainer or current gauntlet entry/exit.
The Android calculator uses verified trainer mappings to recommend the first
undefeated encounter in the documented main-route order after Sync. Unsupported
progression leaves the existing trainer unchanged; the standalone decoder does
not select trainers.

Other progress flags, PC-access legality, encounter limits, Nuzlocke eligibility,
planning constraints and corrections are not inferred. Fainted-box names are
preserved, not treated as permission to use those Pokemon.

Malformed gzip, unsupported layouts, invalid pointers, Pokemon checksum errors,
invalid bag entries and unknown IDs cause explicit errors, not partial exports.
Decoded JSON contains private player data; keep it out of source control.

## Reusable API

```ts
import { decodeRunAndBunSnapshot, snapshotToBoxExport } from './index';

const snapshot = await decodeRunAndBunSnapshot(stateBytes, { stateFileName: 'save.jg9' });
const { collection, warnings } = snapshotToBoxExport(snapshot, 'My snapshot');
const json = JSON.stringify(collection);
```

`decodeRunAndBunMemory` accepts an already-decompressed snapshot for hosts that
provide their own gzip implementation. Neither decoder API depends on the DOM,
local storage, Redux, or Node modules. Both APIs now accept optional source
metadata as their second argument, not ROM bytes. The box adapter targets the
calculator's Gen 8 names.

## Bundled game data

Static species/move/item names are generated from the existing Run & Bun Lua
tables with `node scripts/generate-run-and-bun-data.cjs`. `tables.ts` adds only
the decoder's ability names, species base stats/growth groups/ability slots,
move PP, item pockets and six experience tables (about 57 KB of source).
No ROM executable code, graphics, audio or player data is included.

These tables are pinned to reference ROM SHA-256
`68ec5b0c02e6def8da8dc2b1857b269505418803d44cc2b816fb7471587bf89d`.
`source.gameDataRomSha256` records this table provenance, **not verification
of the ROM that created the snapshot**. The optional `source.romFileName` field
is retained for previously exported snapshots; new imports do not set it.
Unlike the older Lua species-ability assignments, these ability IDs and names
match the reference ROM (name table `0x3AC0C9`, stride 17).

To reproduce the tables locally, use Node 22.18+ and your reference ROM:

```sh
node scripts/generate-run-and-bun-tables.cjs "<reference.gba>"
```

The generator checks the full reference hash before writing and extracts only
the fields above. The ROM is needed only for maintainers regenerating data,
not for builds or imports. Supporting another revision requires verifying its
RAM layout and tables, not merely changing the hash check.

## Party writer

`writePartyToMemory` in `party-writer.ts` returns a modified copy of a decompressed
snapshot; `writePartyToSnapshot` handles gzip input/output. Both reject in-battle
snapshots. Requests identify existing owned Pokemon by original-trainer ID and
personality, not location IDs or nicknames. `snapshotToBoxExport().identities`
maps generated calculator set names (including mega aliases) back to those pairs.
Duplicate/missing identities, duplicate party entries, invalid HP/status, missing
items and insufficient PC/bag capacity are explicit errors.

The temporary nickname override in `pokecenter-nicknames.ts` is disabled, preserving
original nickname bytes. Enabling `POKECENTER_NICKNAME_OVERRIDE.enabled` makes written
party slots become `Baby`, `2`, `Coming`, `June`, `2027`, `!`.
Pokemon remaining in the PC are never renamed.

Only party/PC placement, held items and their encrypted bag quantities, party PP,
and the requested party HP/status are changed. Held items are drawn from the bag
and selected party first, then from Pokemon remaining in the PC if necessary.
Every written party member has
its move PP restored to maximum, including stored PP Ups; empty move slots stay
at 0 PP. Pokemon remaining in the PC keep their existing PP.
Fainted party Pokemon (0 HP) are never
revived: they keep 0 HP and lose any requested HP/status (`isFainted`). Pokemon encryption/checksums are updated
without changing moves, PP Ups or other boxed attributes. Party-only fields for
withdrawn Pokemon use the decoder's existing stat derivation. Neither writer
overwrites a file: the Android host separately enforces file revision checks and a
verified `.bak` backup.

Layout evidence is preserved in the
[decoder research report](https://github.com/tnclark8012/runbuncalc/blob/0b1647a9a978d6aa20008ec38c2a91a14e6a4647/docs/research/run-and-bun-decoder.md).
Synthetic tests use the bundled tables and need no ROM/save fixtures:
`npm test -- --runInBand --runTestsByPath src/exporter/run-and-bun/decoder.spec.ts`.
