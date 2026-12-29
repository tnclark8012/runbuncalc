# Run & Bun trainer progress and healing restrictions

Research date: 2026-12-09. Scope: the existing calculator, supplied **Trainer Battles.txt**, four private John GBA snapshots, and the subsequently supplied matching reference ROM. Implementation is limited to trainer metadata/data/helpers/tests and standalone `progress.ts`/`progress.spec.ts`. Decoder integration, app/native/UI files and snapshot types were not changed by this task. Private fixtures and ROM were read locally and were not copied, uploaded, or committed.

## Result

**Defeated flags are ROM-traced and independently corroborated by the controlled Lass Janice victory pair: exactly game trainer ID 605 changes from undefeated to defeated.** The documented-route resolver selects Janice before and Dawson after that victory. Both original snapshots select Joey, not Calvin: Calvin's actual defeated flag is already set in both. No workaround or name-based rematch substitution was added to force the original Calvin expectation. [B1, F1, F2]

The bundled mapping covers **355 of 362 calculator entries**: 300 single-record entries, 46 documented pairs, and nine rival-team variants with two character-specific records each (410 distinct game IDs). Route resolution now passes Cycling Road and Lavaridge and reaches the unmapped **Aqua Leader Archie Mt Pyre** if all earlier applicable stages are complete. A `resolved` result explicitly means `basis: 'documented-main-route-order'`, **not mechanically unavoidable story gating**. It never skips an unmapped earlier stage, resolves a partially beaten combined pair, or guesses an alternative branch. [B1, D1, R7, R10, F3]

All twelve documented gauntlet ranges have explicit planning restrictions, including nested Mt Pyre membership. All twelve now have completely mapped members. A conservative snapshot blocker recognizes only a nonempty defeated prefix followed entirely by unbeaten members of a completely mapped group. It reports `gauntlet: 'unfinished'`, not current physical membership, and never enables healing. **Actual outside-battle gauntlet entry/exit remains unknown.** Neither a selected trainer nor the earliest unbeaten trainer proves where the player is physically trapped. [R7, D1]

The supplied ROM's SHA-256 was checked before disassembly and exactly matches bundled `REFERENCE_ROM_SHA256`: `68ec5b0c02e6def8da8dc2b1857b269505418803d44cc2b816fb7471587bf89d`. ROM access removed the initial missing-accessor blocker; no ROM is required at runtime. The public author repositories do not contain the needed game source, but are no longer the sole evidence route. [B1, R1, P1, P2]

There is a useful, independently authored tracker with ROM-extracted trainer records and a live-opponent address. Its IDs correlate with the Joey snapshot, but its code is **not the owning game source**, and some of its save-pointer labels contradict the previously verified decoder. It is a lead for verification, not authority to assume the game's complete flag layout. [T1–T3, F1]

## Evidence levels

- **Repository fact:** directly established by this checkout's code.
- **Documented game rule:** explicit in the supplied battle document; not a new executable trace.
- **Fixture observation:** the original two states are not controlled; the subsequently supplied Before/After Lass Janice states are a controlled victory pair.
- **ROM trace:** actual control-flow/accessor/script interpretation in the hash-matched executable, cited by virtual address under [B1]; executable bytes are not reproduced or bundled.
- **Candidate:** public-engine analogy or another tool's interpretation requiring Run & Bun validation.
- **Proposal:** integration design, not an existing API or demonstrated game behavior.

## 1. What the snapshots establish

Both gzip inputs expand to 740,238 bytes. RAM addressing follows the existing `SnapshotMemory`: EWRAM file offset `0x85DF + address - 0x02000000`; IWRAM file offset `0x01DF + address - 0x03000000`. Both states dereference `0x03005D9C` to `0x02024CBC` and `0x03005DA0` to `0x02024018`. The pointers, not these observed targets, are the integration anchors. [R1, R3, F1]

| Observation | Outside-battle `.jg0` | Joey `.jg2` | Interpretation |
| --- | --- | --- | --- |
| `gMain` byte at `0x030026F9` | `0x00` | `0x02` | Agrees with the parent's verified bit-1 battle-activity interpretation. |
| `u16` at ROM-traced opponent A, `0x020381AE` | `265` | `322` | Roxanne and Joey respectively; the former is stale outside battle. |
| Calvin's defeated bit, trainer 318 | Set | Set | Flag `0x63E`, SaveBlock1 `+0x16DB`, mask `0x40`. |
| Joey's defeated bit, trainer 322 | Unset | Unset | Flag `0x642`, SaveBlock1 `+0x16DC`, mask `0x04`. |

These are non-identifying diagnostics, not exported player records. [F1, T1–T3]

The Joey value independently agrees with the known battle and the ROM's actual team/script. The outside-battle value demonstrates why the last opponent is **not** the next required trainer. Separately reading the traced flags proves that Roxanne 265, Brawly 266 and all earlier Dewford trainers are marked defeated, while Joey is not. Both snapshots have the first 32 mapped calculator encounters defeated; the following Joey/Janice/Dawson bits are unset. Rustboro gym trainers Josh 320, Tommy 321 and Marc 571 are already marked defeated too. Later gym wins therefore must not skip the earlier incomplete Joey stage. [B1, F1]

The original snapshots are different encounters, not a controlled pair immediately before and after defeating the same trainer. No flag offset was promoted to “verified” by looking for a plausible bit pattern in these samples. [F1]

The later **BeforeLassJanice.jg0 / AfterLassJanice.jg1** pair independently corroborates the trace: decompressed size remains 740,238 bytes; trainer 605's flag `0x75D`, SaveBlock1 byte `+0x16FF`, mask `0x20` changes from byte `0x18` to `0x38`. Across all 864 ordinary trainer flags the added set is exactly `[605]`, with none removed. Both states are outside battle; actual exported functions resolve `{ trainerName: 'Lass Janice', trainerIndex: 33, gameTrainerId: 605 }` before and `{ trainerName: 'Rich Boy Dawson', trainerIndex: 34, gameTrainerId: 694 }` after. Calvin remains marked defeated in both. This was re-read locally, independently of the coordinating session's initial observation. [F2, R7, R9]

Exact byte/bit checks were repeated locally. **Every listed byte below is identical in `.jg0` and `.jg2`**; `set` is the tested trainer bit, not whether the whole shared byte is nonzero. SaveBlock1 is `*0x03005D9C` (observed `0x02024CBC` in both). [B1, F1]

| Trainer | Game ID | Flag ID | SaveBlock1 byte offset | Mask | `.jg0` byte | `.jg2` byte | Defeated bit in both |
| --- | ---: | --- | --- | --- | --- | --- | --- |
| Calvin | 318 | `0x63E` | `+0x16DB` | `0x40` | `0xC0` | `0xC0` | Set |
| Rick | 615 | `0x767` | `+0x1700` | `0x80` | `0x80` | `0x80` | Set |
| Allen | 333 | `0x64D` | `+0x16DD` | `0x20` | `0x60` | `0x60` | Set |
| Tiana | 603 | `0x75B` | `+0x16FF` | `0x08` | `0x18` | `0x18` | Set |
| Mikey | 319 | `0x63F` | `+0x16DB` | `0x80` | `0xC0` | `0xC0` | Set |
| Twins Gina And Mia | 483 | `0x6E3` | `+0x16F0` | `0x08` | `0x08` | `0x08` | Set |
| Lass Haley | 604 | `0x75C` | `+0x16FF` | `0x10` | `0x18` | `0x18` | Set |
| Joey | 322 | `0x642` | `+0x16DC` | `0x04` | `0x03` | `0x03` | Unset |
| Janice | 605 | `0x75D` | `+0x16FF` | `0x20` | `0x18` | `0x18` | Unset |
| Dawson | 694 | `0x7B6` | `+0x170A` | `0x40` | `0x00` | `0x00` | Unset |
| Roxanne | 265 | `0x609` | `+0x16D5` | `0x02` | `0x06` | `0x06` | Set |
| Brawly | 266 | `0x60A` | `+0x16D5` | `0x04` | `0x06` | `0x06` | Set |

### Game IDs, carefully distinguished from calculator indices

The tracker's `Trainers.txt` is a serialized Lua **table graph**. A value such as `["Youngster Calvin"]={187}` in `TrainersByName.txt` is a table reference, **not trainer ID 187**. Resolving the root ID-to-record references in `Trainers.txt`, consistent with `populateTrainerStats()` iterating IDs `0..863`, gives: [T1–T3]

| Calculator key | Calculator trainer index | Minimum set index | Game trainer ID |
| --- | ---: | ---: | ---: |
| `Youngster Calvin` | 0 | 0 | 318 |
| `Youngster Joey` | 32 | 103 | 322 |
| `Battle Girl Laura` | 19 | 59 | 426 |
| `Sailor Brenden` | 20 | 62 | 572 |
| `Battle Girl Lilith` | 21 | 64 | 573 |
| `Black Belt Cristian` | 22 | 67 | 574 |
| `Black Belt Takao` | 23 | 70 | 179 |
| `Battle Girl Jocelyn` | 24 | 73 | 425 |
| `Leader Brawly` | 25 | 77 | 266 |
| `Leader Roxanne` | 44 | 139 | 265 |

Calculator indices were reproduced by evaluating the complete data literal, trimming trainer names, taking each trainer's minimum Pokemon-set `index`, and sorting that minimum, exactly as `initializeTrainerSets()` does. There are 362 resulting trainer keys in this checkout. A flat regex is insufficient because some Pokemon sets contain nested IV objects. The initial tracker-derived IDs above were subsequently checked against the actual ROM's trainer records/scripts; Joey additionally has a positive active-encounter fixture check. [R4, R5, T1–T3, B1, F1]

The extracted table also contains other Calvin IDs `328..331` and other Brawly IDs `774..777`, with different parties. **Never map by trainer display name alone or OR every same-named ID.** First Calvin 318 is now identified by its complete ordered species/level roster and actual script at `0x08220CE4`; the rematch IDs are not substitutes. [B1, T2, D1 lines 20–23, R5]

The tracker labels `0x03005DA0` as its SaveBlock1 pointer, whereas the previously ROM-traced repository decoder uses that pointer for SaveBlock2. This is a concrete reason not to copy all of the tracker's address comments unquestioningly. [T1, R1, R2]

## 2. Defeated-trainer flags: verified Run & Bun accessors

The following are primary-source trace locations in the matching executable. Addresses are GBA virtual addresses (`0x08000000 + ROM file offset`). Function names here describe identified behavior, not supplied debug symbols. Literal pools were interpreted as data and branch/call targets followed; the conclusion does not come from linearly disassembling arbitrary bytes. [B1]

| ROM address | Trace and conclusion |
| --- | --- |
| `0x080BB3C0` | Flag-pointer accessor: flag 0 returns null; ordinary flag IDs through `0x3FFF` resolve to `*0x03005D9C + 0x1614 + (flagId >> 3)`. IDs at/above `0x4000` use a separate special-flag area, not SaveBlock1. |
| `0x080BB48C` | Flag getter: obtains that byte and tests bit `flagId & 7`. |
| `0x080BB414` | Flag setter: obtains the same byte and ORs `1 << (flagId & 7)` into it. |
| `0x080BB464` | Flag clearer: obtains the same byte and clears the same bit. |
| `0x080CFA68`, `0x080CFA80` | Trainer-ID getter/setter wrappers add `0x500`, then call the ordinary flag getter/setter. Thus trainer flags are **not a separate word-per-trainer array**. |
| `0x080CF4BC`, `0x080CF4D4` | Current opponent A/B flag IDs are `0x500 + u16(0x020381AE)` and `0x500 + u16(0x020381B0)`. |
| `0x080CFA28` | Marks opponent B when nonzero, then opponent A, using the ordinary setter. |
| `0x080CFBE0..0x080CFC52` | Normal post-battle callback reads outcome at `0x02023716`; its loss branch bypasses `0x080CFA28`, while the ordinary non-loss branch reaches that writer at `0x080CFC4E`. The outcome classifier at `0x080CF4EC` maps outcomes 2/3 to the loss branch; outcome 1 reaches the non-loss branch. Thus normal trainer victory writes defeated flags, not merely starting the encounter. Facility branches are distinct and not modeled as ordinary route progression. |
| `0x080B91EC..0x080B922A` | Script trainer-flag check/set handlers read a little-endian halfword operand through `0x080B6BBC`, then use the trainer wrappers. |

Implemented ordinary-trainer formula:

```text
saveBlock1 = readU32(0x03005D9C)
flagId = 0x500 + gameTrainerId
defeated = (readU8(saveBlock1 + 0x1614 + (flagId >> 3))
            & (1 << (flagId & 7))) != 0
```

The 864-record trainer table occupies `0x08398880..0x083A0F80`, stride 40; the latter address begins the independently known species-name table. Table access at `0x080CF0A4` computes `trainerId * 40`, reads party count at record `+0x20` and party pointer at `+0x24`. That routine also establishes party stride `0x2C` and level byte `+0x19`; species halfwords at `+0x1A` reproduce the complete ordered roster for each supported mapped encounter. This supports ordinary trainer IDs `0..863`, flags `0x500..0x85F`. The reader bounds-checks SaveBlock1 through the starter variable at `+0x1786`, beyond the end of the trainer flag bank at `+0x1720`. [B1, R1, R3, R9]

The public vanilla comparison below explains the mechanism, but its `+0x1270` flag offset is **not** used.

The owning source for **vanilla Emerald**, pinned below, implements:

```text
SetTrainerFlag(trainerId):
    FlagSet(TRAINER_FLAGS_START + trainerId)

TRAINER_FLAGS_START = 0x500
GetFlagPointer(id) = &gSaveBlock1Ptr->flags[id / 8]
FlagGet(id) = (byte >> (id & 7)) & 1
```

In that source `SaveBlock1.flags` is at `+0x1270`. `GetTrainerFlag()` also explicitly has different handling for Battle Pyramid and Trainer Hill. These facts are **proven for vanilla Emerald only**. [P3–P5]

### Validation boundary

Accessor and victory-writer traces establish the storage semantics independently of fixture expectations. The original two fixtures corroborate several set and unset nonadjacent trainer bits and out-of-order gym completion. The subsequent controlled Janice pair supplies direct behavioral corroboration of exactly the predicted ID/bit transition, not the sole evidence for these offsets. [B1, F1, F2]

The owning session must integrate the standalone reader before changing the main decoder's `coverage.progress`; this task deliberately did not edit decoder/types. The supposed `.jg0` Calvin acceptance expectation is **contradicted** by the real decoded flag, not “passed” or still an unexplored offset hypothesis. [B1, F1, R2, R9]

## 3. “Next required” is not “last trainer ID + 1”

### Existing calculator behavior

`getTrainerIndexByTrainerName`, `getTrainerNameByTrainerIndex`, and `getTrainerNameByPokemonIndex` operate on calculator ordering, not ROM trainer IDs. Set `index` values identify ordered Pokemon entries, not trainer flag numbers. Tests explicitly assert calculator index 0 is Calvin and index 1 is Rick. [R4–R6]

The supplied document explicitly marks optional sections at lines 1105, 1140, 1152, 1181, 1210, 1242, 2019, 2038, 2240, 2290, 2334, 2484, 2533, 2550, 2596 and 2633. Examples such as `Swimmer♀ Imani`, `Swimmer♂ Dominik`, `Ruin Maniac Foster`, `Swimmer♂ Chad` and `Triathlete Isabella` are absent from this checkout's calculator trainer keys. That supports the existing list as a useful curated planning order, **not proof that every listed encounter is mechanically mandatory or that all game branches are represented**. [D1, R5]

The list has mutually exclusive rival-team variants at Cycling Road, Bridge and Lilycove, as well as single/double alternatives for all four Elite Four members (calculator names use suffix `Double`, for example `Elite Four GlaciaDouble`). A naive “first calculator trainer whose flag is false” would eventually select an inapplicable alternative. The document's `[Boss]` marker is not a definition of “required.” [R5, D1 lines 3100–3171]

### Proposed selection rule

Represent progression as an ordered list of **encounter stages**, with explicit alternative branches, optionality and verified completion predicates; retain exact game IDs separately from calculator names.

1. Decode factual defeated state independently of the currently displayed/planned opponent.
2. Ignore explicitly optional stages for automatic advancement; keep them manually selectable. In particular, skip the optional double battles `Bird Keeper Josue & Andres` (Mega Beedrill), `Cool Trainer Carolina & Cory` (Mega Lopunny), and `Ruin Maniac Garrison & Jani` (Mega Audino).
3. Resolve branch variants using verified script/story/starter state, not an arbitrary ordering of team variants.
4. Search the curated required-stage order for the **earliest incomplete applicable stage**. Later completed gym trainers must not advance past an earlier incomplete stage.
5. Unknown requiredness, unmapped completion, or an unresolved applicable branch blocks a confident jump; return an explicit unresolved result and retain the user's current selection.
6. During a positively identified live trainer encounter, a separate “current battle” result may select that opponent. Do not conflate this with next-required progression; a wild battle has no trainer, and stale outside-battle opponent RAM is ignored.

The resolver follows the supported planner's curated route, **not proof that game geometry/story scripts make every NPC impossible to bypass**. Ordering is supported by the battle document and existing calculator data, not inferred from which flags happen to be unset. [D1, R4, R5, R7]

The scan resolves Calvin only if actual trainer flag 318 is unset. In both original files its result is Joey despite later gym victories. `resolveNextRequiredCalculatorTrainer` returns `status: 'resolved'` with the basis literal, or `status: 'unknown'` with a reason. Both flags must be set to advance past a combined pair; one set and one unset returns unknown rather than incorrectly scheduling either a completed whole pair or an unsupported individual encounter. A rival stage instead needs only the flag for its applicable character and starter combination. [B1, F1, F2, R7, R10]

Do not silently treat an entire prerequisite chain as complete because a later boss was defeated. Any such shortcut needs evidence from the actual gating scripts, especially when testing with manually advanced saves. [Proposed behavior]

### Supported static mapping and primary script citations

The following tables give the entire resolvable prefix. Full calculator parties were evaluated from the actual data literal (not a regex), ordered by Pokemon-set index, and compared to the 864 ROM trainer records. The match signature is **ordered species/form and level**; species gender is preserved and only punctuation/case is normalized. For Mega forms, held item `u16` at party `+0x1C` is decoded with the existing item table and the calculator's `MEGA_STONES[item][baseSpecies]` conversion is applied consistently to both sides. No regional/form guessing or fuzzy name matching is used. This does not assert that every ability/move/item matches. [B1, R5, R11]

Candidate IDs also require structurally consistent trainer-battle operands in the script region. The actual command table at `0x0820FEA0` maps opcode `0x5C` to `0x080B91A4`, which passes the command arguments to `0x080CF674`; its descriptor loader at `0x080CF5B4` consumes the type byte followed by the trainer-ID halfword into `0x020381AE`. Descriptors at `0x086253C0`/`0x08625408` and halfword reader `0x080CF4AC` confirm the operand interpretation. The local matcher scanned script file offsets `0x200000..0x350000`, requiring this command, supported type `0..12`, zero local-ID operand, ordinary trainer ID `<864`, and ROM-range first text pointer. Only a unique roster match among these script-backed trainer records was retained. A script-shaped occurrence alone is not the mapping proof; the full independent roster comparison is required. [B1]

For combined calculator keys containing `&`, a mapping is retained only when there is no single-record match and exactly one ordered split of the party matches two distinct, individually unique script-backed trainer records. The document explicitly describes double battles (for example Jerry/Johnson at line 239, Brandi/Aisha at 325, Tyron/Celina at 373, Shawn/Angelo at 439); the calculator combines their parties in that order. The normal victory writer `0x080CFA28` sets both opponents' flags, not one invented combined flag. Across all bundled mappings, no game ID is reused by different calculator encounters. Every bundled mapping was compared back to the local matcher's result before the scratch script was removed. These are deterministic metadata values, not executable ROM bytes or runtime ROM inspection. [B1, D1, R5, R10]

| Calculator order | Exact calculator key | Game ID | One actual trainer-battle command address |
| ---: | --- | ---: | --- |
| 0 | Youngster Calvin | 318 | `0x08220CE4` |
| 1 | Bug Catcher Rick | 615 | `0x08220D92` |
| 2 | Youngster Allen | 333 | `0x08220DFF` |
| 3 | Lass Tiana | 603 | `0x08220DE8` |
| 4 | Triathlete Mikey | 319 | `0x082224F2` |
| 5 | Fisherman Darian | 696 | `0x08222751` |
| 6 | Lady Cindy | 114 | `0x08222665` |
| 7 | Team Aqua Grunt Petalburg Woods | 10 | `0x08221C91` |
| 8 | Fisherman Elliot | 339 | `0x08223859` |
| 9 | Ruin Maniac Georgie | 340 | `0x082238BB` |
| 10 | Tuber Chandler | 698 | `0x08223F79` |
| 11 | Tuber Lola | 57 | `0x08223E9C` |
| 12 | Sailor Edmond | 491 | `0x08223E23` |
| 13 | Fisherman Bill | 490 | `0x08223E0C` |
| 14 | Tuber Ricky | 64 | `0x08223E3A` |
| 15 | Tuber Hailey | 697 | `0x08223F90` |
| 16 | Camper Gavi | 334 | `0x082249C7` |
| 17 | Team Aqua Grunt Museum #1 | 20 | `0x08241632` |
| 18 | Team Aqua Grunt Museum #2 | 21 | `0x08241661` |
| 19 | Battle Girl Laura | 426 | `0x082322C4` |
| 20 | Sailor Brenden | 572 | `0x082322E6` |
| 21 | Battle Girl Lilith | 573 | `0x0823232A` |
| 22 | Black Belt Cristian | 574 | `0x08232308` |
| 23 | Black Belt Takao | 179 | `0x08232280` |
| 24 | Battle Girl Jocelyn | 425 | `0x082322A2` |
| 25 | Leader Brawly | 266 | `0x08232176` |
| 26 | Bug Catcher Lyle | 616 | `0x08264B07` |
| 27 | Bug Maniac James | 621 | `0x08264B1E` |
| 28 | Rich Boy Winston | 136 | `0x082225B7` |
| 29 | Fisherman Ivan | 337 | `0x082224DB` |
| 30 | Twins Gina And Mia | 483 | `0x08222713` |
| 31 | Lass Haley | 604 | `0x08222509` |
| 32 | Youngster Joey | 322 | `0x082284A9` |
| 33 | Lass Janice | 605 | `0x0822859C` |
| 34 | Rich Boy Dawson | 694 | `0x08228678` |
| 35 | School Kid Jerry & Johnson | 273, 754 | `0x082284D7`, `0x082286A6` |
| 36 | Bug Catcher Jose | 617 | `0x082284C0` |
| 37 | Lady Sarah | 695 | `0x08228661` |
| 38 | School Kid Karen | 280 | `0x082285B3` |
| 39 | Hiker Clark | 631 | `0x08228585` |
| 40 | Hiker Devan | 753 | `0x0822868F` |
| 41 | Youngster Josh | 320 | `0x08249CD0` |
| 42 | Youngster Tommy | 321 | `0x08249CE7` |
| 43 | Hiker Marc | 571 | `0x08249CFE` |
| 44 | Leader Roxanne | 265 | `0x08249C1E` |
| 45 | Hiker Mike | 635 | `0x082639FA` |
| 46 | Breeder Lydia | 545 | `0x0822900E` |
| 47 | Breeder Corgi | 227 | `0x08229134` |
| 48 | Psychic Brandi & Aisha | 756, 757 | `0x0822922A`, `0x08229241` |
| 49 | Battle Girl Luna | 755 | `0x08229213` |
| 50 | Triathlete Dylan | 364 | `0x08229070` |
| 51 | Triathlete Maria | 369 | `0x082290D2` |
| 52 | Breeder Isaac | 538 | `0x08228FAC` |
| 53 | Sr. And Jr. Anna And Meg | 287 | `0x0822914B` |
| 54 | Trainer Chelle Daycare | 855 | `0x082292C3` |
| 55 | Camper Tyron & Celina | 704, 705 | `0x08226740`, `0x08226757` |
| 56 | Picnicker Bianca | 706 | `0x08226729` |
| 57 | Kindler Hayden | 707 | `0x08226712` |
| 58 | Fisherman Dale | 341 | `0x08224845` |
| 59 | Psychic Edward | 232 | `0x082247B5` |
| 60 | Guitarist Kirk | 191 | `0x08244101` |
| 61 | Battle Girl Vivian | 649 | `0x08244146` |
| 62 | Youngster Ben | 323 | `0x0824412F` |
| 63 | Guitarist Shawn & Angelo | 194, 802 | `0x08244118`, `0x0824415D` |
| 64 | Leader Wattson | 267 | `0x08243FB2` |
| 65 | Psychic Jaclyn | 243 | `0x082247CC` |
| 66 | Triathlete Abigail | 358 | `0x08224903` |
| 67 | Triathlete Anthony | 352 | `0x08224873` |
| 68 | Triathlete Alyssa | 701 | `0x08224A0D` |
| 69 | Triathlete Benjamin | 353 | `0x0822488A` |
| 70 | Triathlete Jacob | 351 | `0x0822485C` |
| 71 | Triathlete Jasmine | 359 | `0x082248EC` |

The remaining unambiguous single/pair mappings are bundled in [R10], including gauntlet members beyond Lavaridge, but **mapping coverage is not route-resolution coverage**. Seven calculator entries remain unmapped; see [Lavaridge and later mappings](#lavaridge-and-later-mappings). No name-only match, rematch aggregation or branch skip fills those gaps; a form-name difference is accepted only when levels, held items and every move still match a single ROM record. [B1, R7, R10]

### Lavaridge and later mappings

The earlier matcher rejected the eight Lavaridge entries only because their trainer-battle commands carry a **nonzero local-ID operand** (1–5), which its script filter required to be zero. Their complete ordered rosters — species, level, held item and all four moves — match exactly one ROM record each, and the ROM record names match the calculator names. Ninja Boy Gren and Bug Maniac Jeffrey failed on form naming only (the ROM species field holds base `Greninja` / `Vivillon` where the calculator uses `Greninja-Ash`, `Vivillon-Fancy` and `Vivillon-Pokeball`); their levels, items and moves are a unique exact match. [B1, R5]

The **Beat Brian and Casey** snapshot independently corroborates all ten: every listed flag is unset in `after-expert-nancy.jg0` and set in the later snapshot, and Brian and Casey's own flag 286 is set. The pair is not controlled (many other flags also changed), so this is corroboration of plausibility rather than a single-victory proof; the mapping itself rests on the unique full-roster match. [B1, F3]

| Calculator order | Exact calculator key | Game ID | Trainer-battle command (type, local ID) |
| ---: | --- | ---: | --- |
| 146 | Kindler Jace | 204 | `0x082344DB` (2, 1) |
| 147 | Kindler Cole | 201 | `0x0823443F` (2, 2) |
| 148 | Cool Trainer Gerald | 648 | `0x082344C0` (2, 3) |
| 149 | Kindler Keegan | 205 | `0x0823448A` (2, 2) |
| 150 | Kindler Axle | 203 | `0x0823446F` (2, 4) |
| 151 | Kindler Jeff | 202 | `0x082344F6` (2, 3) |
| 152 | Battle Girl Danielle | 650 | `0x082344A5` (2, 5) |
| 153 | Hiker Eli | 501 | `0x08234511` (2, 4) |
| 188 | Ninja Boy Gren | 651 | `0x0822A138` (0, 0) |
| 203 | Bug Maniac Jeffrey | 226 | `0x0822AF84` (2, 0) |

With these mappings the Brian and Casey snapshot resolves to **Bird Keeper Josue & Andres** (738, 737), whose flags are both unset; every earlier applicable stage is complete.

Still unmapped, in calculator order:

| Calculator order | Exact calculator key | Candidate | Blocker |
| ---: | --- | --- | --- |
| 235 | Aqua Leader Archie Mt Pyre | 859 | Unique level/move/item match, but no `trainerbattle` (`0x5C`) command references it; the battle is started by another script mechanism that has not been traced. |
| 236 | Trainer Chelle Mt Pyre | 860 | Same as Archie Mt Pyre. |
| 284 | Trainer Steven Space Center | 863 | Same; likely a scripted multi battle. |
| 298 | Aqua Leader Archie Seafloor Cavern | none | No ROM record matches the calculator's levels and moves. |
| 331 | Triathlete Darren | 540 | Unique match with `trainerbattle` at `0x0826D641`, except form naming (`Pikachu-World`). Not yet corroborated by a snapshot. |
| 351 | Expert Timothy | 307 | Unique match with `trainerbattle` at `0x08227FAE`; only Mega conversion differs. Not yet corroborated by a snapshot. |
| 361 | Champion Wallace | 335 | Unique match with `trainerbattle` at `0x0825F30A`, except `Kyogre-Primal` (Blue Orb) form naming. Not yet corroborated by a snapshot. |

Mapping Darren, Timothy or Wallace would not change any current resolution because the resolver stops at Archie Mt Pyre first.

### Rival branch and the post-Nancy snapshot

The Cycling Road, Bridge and Lilycove scripts read the saved starter variable `0x4023`, not Pokédex ownership. The script copy handler at `0x080B7318` uses the variable pointer accessor at `0x080BB300`; the latter places `0x4023` at SaveBlock1 `+0x1740 + 2 * (0x4023 - 0x4000)`. The player-gender command at `0x080B94CC` reads SaveBlock2 (`*0x03005DA0`) `+8`. For each playable character, the scripts compare the starter value against 0, 1 and 2, yielding Blaziken, Swampert and Sceptile respectively. The full ordered parties (species and levels) match the calculator variants. [B1, R10]

| Rival stage | Starter 0: Blaziken | Starter 1: Swampert | Starter 2: Sceptile | First battle command by character (0 / 1) |
|---|---|---|---|---|
| Cycling Road | 533 / 524 | 536 / 527 | 530 / 521 | `0x08224BE2` / `0x08224C61` |
| Bridge | 534 / 525 | 537 / 528 | 531 / 522 | `0x08229D3D` / `0x08229DBC` |
| Lilycove | 665 / 662 | 666 / 663 | 664 / 661 | `0x082175BA` / `0x082175EA` |

`after-expert-nancy.jg0` has starter choice `0`, character `0`, and defeated flags set for Cycling Road Blaziken `533` and Nancy `472`. The earlier applicable encounters are complete and Tyra and Ivy's flag `679` is unset, making **Sr. And Jr. Tyra And Ivy** the next documented-route encounter. The two later rival stages are mapped; the Bridge stage is now reachable by route resolution because Lavaridge is mapped.

## 4. Actual documented no-healing / no-PokéCenter boundaries

All twelve ranges already in `initializeTrainerMetadata()` agree with explicit document statements. Names below are **exact calculator keys**, not necessarily document display names. Endpoints are inclusive for group membership. The restriction applies to transitions **within** a group; an inclusive membership annotation does not prove that healing is unavailable before entering its first fight or after leaving its last. [R7, D1]

| Kind | First trainer key | Last trainer key | Document lines |
| --- | --- | --- | --- |
| Consecutive; no healing between fights | `Team Aqua Grunt Museum #1` | `Team Aqua Grunt Museum #2` | 127–138 |
| Consecutive; no healing between fights | `Winstrate Victor` | `Winstrate Vicky` | 651–670 |
| No PokéCenter access | `Pokémaniac Steve` | `Collector Hector` | 876–914 |
| No PokéCenter access | `Triathlete Julio` | `Picnicker Diana` | 990–1005 |
| No PokéCenter access | `Cool Trainer Gerald` | `Kindler Axle` | 1031–1046 |
| No PokéCenter access | `Psychic Kayla` | `Team Aqua Grunt Mt Pyre #2` | 1744–1768 |
| Consecutive; no healing between fights | `Team Aqua Grunt Mt Pyre #1` | `Team Aqua Grunt Mt Pyre #2` | 1757–1768 |
| Consecutive; no healing between fights | `Leader Tate` | `Leader Liza` | 2137–2150 |
| Consecutive; no healing between fights | `Team Magma Grunt Space Center #5` | `Team Magma Grunt Space Center #7` | 2185–2198 |
| No PokéCenter access | `Team Aqua Grunt Seafloor Cavern #3` | `Team Aqua Grunt Seafloor Cavern #4` | 2379–2392 |
| No PokéCenter access | `Lass Andrea & Connie` | `Beauty Bridget` | 2696–2712 |
| Consecutive; no healing between fights | `Lady Brianna` | `Lass Pearl` | 2738–2752 |

Important details:

- **Mt Pyre is nested:** Kayla, Zander, Grunt 1, Grunt 2 form a no-PokéCenter group; the last two additionally have no healing between consecutive battles. The original single `gauntlet` object lost this distinction: the later broad `markGauntlet('Psychic Kayla', ... )` overwrote the earlier consecutive metadata on the grunts. The implementation now preserves both memberships in `gauntlets` and both restrictions in the healing reason. [R7, D1 lines 1744–1768]
- Seafloor's note specifically names **3 and 4**. Do not extend it to Grunt 5, Shelly, Archie, or the whole cave on the basis of the location name. Likewise Space Center's consecutive segment is **5 through 7**, not Maxie/Tabitha/Steven. [D1 lines 2185–2214, 2379–2419]
- “No PokéCenter” does not establish “no healing items,” “no field healing move,” “no PC withdrawal,” or “no team/item changes.” Conversely, “no healing between consecutive battles” must not disable healing moves used **during** the battles. Keep restrictions capability- and phase-specific. [D1's distinct wording; proposed modeling]
- The document does not establish the overworld entry/exit triggers, irreversible doors, escape behavior, or a dynamic gauntlet-active save flag. Trainer ordering alone cannot prove that the loaded player is physically trapped. A static trainer annotation is sufficient for a **planning transition** policy, not for asserting actual present-day map access. [D1; evidence boundary]
- The supplied document lists League teams but does not state its healing policy. Do not infer a League-wide no-healing constraint from ordinary Pokemon conventions. [D1 lines 3097–3171]

### Conservative policy and implemented snapshot blocker

For save-driven controls, use an explicit capability state such as `allowed | forbidden | unknown`, with an evidence/reason field. Disable the PokéCenter action for `forbidden`; for `unknown`, do not execute or advertise a verified heal—show the unresolved state rather than permanently asserting a game prohibition. A documented internal gauntlet transition can be `forbidden` in the planner even while present overworld access remains `unknown`. A supported exit is needed to restore `allowed`; absence of a matching restricted trainer is not proof of access. [Proposed policy]

The implemented blocker is narrower than actual entry/location detection: for a completely mapped documented group, it requires one or more completely beaten encounters at the start, then only entirely unbeaten encounters through the end. Any unknown member, partially beaten pair, or out-of-order victory pattern makes that group unresolved. An entirely unbeaten group does not block; a fully beaten group stops supplying its restriction. An unfinished consecutive group blocks both between-battle healing and PokéCenter preparation; an unfinished PokéCenter-only group leaves other healing unknown. Nested groups combine restrictions. A separate active-battle check still blocks PokéCenter preparation. No branch returns `available`, and these preparation restrictions never forbid combat healing moves. A blackout/escape may leave this historical prefix without an actual current lock; the reason explicitly labels the restriction conservative and current location/entry/exit unproven. [D1, B1, R7, R10]

| Documented group | Ordered game trainer IDs used for the conservative prefix check |
| --- | --- |
| Museum | 20, 21 |
| Winstrates | 292, 299, 606, 312 |
| Steve–Hector | 143, 629, 628, 183, 427, 752, 513 |
| Julio–Diana | 566, 216, 474 |
| Gerald–Axle | 648, 205, 203 |
| Kayla–Mt Pyre #2 | 247, 31, 857, 858 |
| Mt Pyre #1–#2, nested | 857, 858 |
| Tate–Liza | 861, 862 |
| Space Center #5–#7 | 588, 589, 590 |
| Seafloor #3–#4 | 8, 14 |
| Andrea & Connie–Bridget | (613 **and** 128), 129 |
| Brianna–Pearl | 118, 502 |

These are supported completion predicates, not decoded physical map/door/entry states. Static selected-trainer metadata remains useful even where snapshot detection is unknown. [R7, R10]

## 5. Exact integration surface

### Existing symbols, safe hooks for the implementing session

- `src/exporter/run-and-bun/memory.ts`: `SnapshotMemory.u8/u16/u32/bytes/pointer`, `decompressJohnGbaState`; reusable bounds-checked RAM access. [R3]
- `src/exporter/run-and-bun/decoder.ts`: `decodeRunAndBunMemory`, `decodeRunAndBunSnapshot`; constructs `GameStateSnapshot`, resolves save-block pointers. It had `coverage.progress: 'not-decoded'` at the initial research read; the coordinating session owns integration and any subsequent change. [R2]
- `src/exporter/run-and-bun/types.ts`: `GameStateSnapshot`, `BattleMemory.activity`, `BattleMemory.phase`; activity is known but phase remains unknown. Do not attach fabricated progress facts to these types merely to satisfy UI integration. [R2, R8]
- `src/exporter/run-and-bun/box-export.ts`: `snapshotToBoxExport` retains `gameStateSnapshot` alongside conventional sets. This is an existing channel for future validated progress facts; no new private fixture export is required. [R1]
- `src/extensions/trainer-sets.data.ts`: `TrainerSets`, `TrainerNames` are team/name data, not game trainer constants. [R5]
- `src/extensions/trainer-sets.ts`: `getTrainerNameByTrainerIndex`, `getTrainerIndexByTrainerName`, `getTrainerNameByPokemonIndex`, `OpposingTrainer`; use name-to-calculator-index conversion only **after** validated encounter resolution. [R4]
- `src/extensions/trainer-sets.metadata.ts`: `TrainerMetadata`, `getTrainerMetadata`, internal `initializeTrainerMetadata`, `markGauntlet`, `createFieldForTrainers`. Nested groups and existing field metadata are preserved. [R7]

### Implemented metadata-only API

```ts
getTrainerHealingAvailability(trainer: string | number): TrainerHealingAvailability
```

The numeric input is a **calculator trainer index**, not a game trainer ID or Pokemon-set index. `TrainerMetadata.healing` and the helper return `{ healing, pokecenter, reason }`:

- Every annotated gauntlet has `pokecenter: 'unavailable'`.
- Consecutive/no-healing groups additionally have `healing: 'unavailable'`.
- PokéCenter-only annotations leave other healing `unknown`, not forbidden.
- Unknown names, invalid indices and unannotated trainers return both capabilities as `unknown` with an explicit unverified-access reason. The helper never invents an `available` result.

These are **planning restrictions between battles within the annotated group**, not assertions about the player's current overworld location, healing moves during combat, pre-entry preparation or post-exit access. This static helper does not read save flags; the separate progress API below now reads the ROM-proven flags. No UI auto-selection was implemented in this task.

`TrainerMetadata.gauntlets` retains every `TrainerGauntlet` membership, including starting/ending calculator names, relative `index`, `size`, and `consecutive`. The compatibility `gauntlet` property remains available; consecutive membership takes precedence there, so both Mt Pyre grunts retain their no-healing primary group as well as the enclosing no-PokéCenter membership. [R7]

Focused tests cover all twelve ranges' endpoints, name/index lookup, Seafloor and Space Center exclusions, nested Mt Pyre membership/reasons, existing weather metadata, and unknown/invalid inputs. Initial metadata-only validation passed 3 suites / 39 tests; the combined progress validation below supersedes that count.

### Implemented standalone progress and resolver APIs

```ts
// src/exporter/run-and-bun/progress.ts — independent of calculator, DOM, storage and ROM files
readRunAndBunProgress(memory: SnapshotMemory): RunAndBunProgress

interface RunAndBunProgress {
  defeatedTrainerIds: number[]; // ordinary trainer-flag bank, IDs 0..863
  battleActivity: 'in-battle' | 'outside-battle';
  battleTypeFlagsRaw: number;
  opponentTrainerIdA: number | null;
}

// src/extensions/trainer-sets.metadata.ts
resolveNextRequiredCalculatorTrainer(progress: RunAndBunProgress): NextRequiredCalculatorTrainer
getSnapshotHealingAvailability(progress: RunAndBunProgress):
  TrainerHealingAvailability & { gauntlet: 'unfinished' | 'unknown' }
```

`NextRequiredCalculatorTrainer` is exactly:

```ts
interface CalculatorTrainerCandidate {
  trainerName: TrainerNames;
  trainerIndex: number; // ordinal trainer index, NOT legacy selectTrainer's Pokemon-set index
  gameTrainerId: number; // primary ROM record; combined-pair completion requires both metadata IDs
  basis: 'documented-main-route-order';
}

type NextRequiredCalculatorTrainer =
  | ({ status: 'resolved' } & CalculatorTrainerCandidate)
  | { status: 'unknown'; reason: string };
```

`TrainerMetadata.progress` exposes `{ gameTrainerId, gameTrainerIds: readonly number[], mainRouteOrder }` for the 346 mapped encounters. The singular ID is the primary/first party's ROM record; every ID in the plural array is required for completed combined encounters. The resolver's `trainerIndex` and metadata `mainRouteOrder` are **ordinal calculator trainer indices**. Legacy `selectTrainer(value)` instead expects a **Pokemon-set index**: derive the minimum entry in `PokemonIndexToTrainerMap` whose trimmed name matches `trainerName`. Do not pass `trainerIndex` directly. Skip legacy selection when that trainer already matches, because its same-trainer early return follows clearing the opponent list. [R4, R7, R10; integration behavior supplied by coordinating session]

An unset ordinary flag means undefeated, not mechanically required. The `resolved` branch is authorized only for the documented-route semantics identified by its basis literal. No `complete` result is claimed, because some later encounters still have no verified mapping. [B1, R7, R10]

The raw reader gates opponent A on both actual `gMain.inBattle` and trainer-battle bit `8`; outside-battle opponent RAM may be stale. It does not interpret opponent B, facility IDs or transition phase as an identified current encounter. `getSnapshotHealingAvailability` returns `pokecenter: 'unavailable'` during an active battle or the conservative unfinished-group condition above, otherwise `unknown`. Its `healing` field concerns between-battle preparation only. `gauntlet: 'unfinished'` is completion evidence, **not an `in-gauntlet` assertion**; otherwise it is `unknown`. Party write-back checks snapshot restrictions first, so changing calculator selection cannot evade a snapshot blocker. It then applies the selected trainer's gauntlet restrictions only for groups whose opening encounter has a defeated flag or is unmapped, allowing party setup when the opening encounter is known to be unbeaten. Planning annotations are unchanged. [B1, R7, R9, R10]

Validation command:

```powershell
npm test -- --runInBand --runTestsByPath src\exporter\run-and-bun\progress.spec.ts src\extensions\trainer-sets.metadata.spec.ts src\extensions\trainer-sets.spec.ts src\extensions\ux\store\fieldSlice.spec.ts
```

**4 suites / 52 tests passed.** Cases cover flag packing/range bounds, a relocated pointer, stale opponents, wild versus trainer battles, same-name rematch flags, out-of-order gym wins, Janice-to-Dawson advancement, both flags of a pair and its partial-completion barrier, the first unsupported branch, the final supported pre-rival stage, conservative snapshot group boundaries and nested restrictions, and actual-versus-planned healing. [R7, R9]

The actual exported functions were additionally run read-only against **all four** compressed private states: original `.jg0` resolves Joey/index 32/ID 322 with no live opponent and unknown overworld access; `.jg2` resolves the same Joey and observes live opponent 322 with PokéCenter preparation unavailable; Before Janice resolves Janice/index 33/ID 605; After Janice resolves Dawson/index 34/ID 694. All four have actual gauntlet status unknown. The latter pair changes exactly ID 605 and no other ordinary trainer flag. No fixture data or ROM bytes are required by the synthetic tests. [F1, F2, R7, R9]

## Reproduction and stopping boundary

Local checks used Python 3 (`py -3`, because `python` selects Python 2 here), `gzip.decompress`, little-endian `struct.unpack_from` and installed Capstone 5.0.7, reading fixture paths provided in the assignment. The initial probes wrote no scratch files; later investigation/fixture-check scripts were created within the checkout and removed after validation. No decompressed fixture copies or ROM copies were written. Public source was fetched read-only; no fixture/ROM bytes were sent with requests. Trainer graph references were resolved before comparing IDs, avoiding the `{187}`/318 indexing trap. All runtime implementation is ordinary TypeScript plus small static ID/name metadata, not disassembled instructions. [B1, F1]

Remaining progression work needs verified mappings for the seven unmatched calculator entries, starting with Aqua Leader Archie Mt Pyre, whose battle is not started by an ordinary `trainerbattle` command. Mapping a later trainer does not authorize jumping an earlier gap. Actual overworld healing permission still needs **gauntlet-specific entry, abort/blackout and exit paths**. The conservative historical-prefix blocker does not supply those facts. Controlled snapshots around those transitions would corroborate a trace.

## Sources

- **[D1]** User-supplied **Trainer Battles.txt**, 3,171 lines, attachment ending `Trainer Battles.txt` supplied in this research assignment. All line references are 1-based. Primary source for the battle-order/team annotations and explicit gauntlet statements; it does not contain save-memory offsets or trainer numeric constants.
- **[F1]** Private local fixture observations, `.jg0` outside battle and `.jg2` Joey encounter, supplied in this assignment. No public links or fixture copies are included.
- **[F2]** Private local controlled **BeforeLassJanice.jg0 / AfterLassJanice.jg1** victory pair supplied subsequently in this assignment. Re-read locally using the actual exported reader/resolver; no fixture copies or identifying player records are included.
- **[F3]** Private local **Beat Brian and Casey.jg0** outside-battle snapshot (starter choice 0, character 0, 237 defeated trainer flags), compared against the earlier `after-expert-nancy.jg0`. Not a controlled single-victory pair; no fixture copies are included.
- **[B1]** User-supplied matching-version reference ROM, SHA-256 `68ec5b0c02e6def8da8dc2b1857b269505418803d44cc2b816fb7471587bf89d`, verified locally against bundled `REFERENCE_ROM_SHA256` before disassembly. Primary-source trace citations are the virtual addresses in sections 2 and 3. No executable instructions, binary assets or ROM file are attached or committed.
- **[R1]** [Decoder README](../../src/exporter/run-and-bun/README.md) and [previous ROM-traced decoder research, commit 0b1647a](https://github.com/tnclark8012/runbuncalc/blob/0b1647a9a978d6aa20008ec38c2a91a14e6a4647/docs/research/run-and-bun-decoder.md), especially sections 3 and 10; known representation/layout differences and undecoded progress boundary.
- **[R2]** [Current decoder](../../src/exporter/run-and-bun/decoder.ts). Read during concurrent parent work; exact line numbers may change.
- **[R3]** [Snapshot memory reader](../../src/exporter/run-and-bun/memory.ts).
- **[R4]** [Trainer ordering and lookup](../../src/extensions/trainer-sets.ts).
- **[R5]** [Calculator trainer team data](../../src/extensions/trainer-sets.data.ts).
- **[R6]** [Trainer lookup tests](../../src/extensions/trainer-sets.spec.ts).
- **[R7]** [Existing trainer metadata](../../src/extensions/trainer-sets.metadata.ts); introduced by [a22c4e9](https://github.com/tnclark8012/runbuncalc/commit/a22c4e9b5d9dfcf763b8ada26d5d88dde6438c35).
- **[R8]** [Snapshot types](../../src/exporter/run-and-bun/types.ts). Read during concurrent parent work.
- **[R9]** [Standalone progress reader](../../src/exporter/run-and-bun/progress.ts) and [synthetic tests](../../src/exporter/run-and-bun/progress.spec.ts).
- **[R10]** [Verified trainer ID metadata](../../src/extensions/trainer-progress.data.ts), 355 calculator entries / 410 distinct ROM trainer IDs; based on ordered roster matches and battle scripts, with unsupported entries deliberately absent.
- **[R11]** Existing [decoder species/item data](../../src/exporter/run-and-bun/data.ts) and [Mega-form conversion](../../src/exporter/run-and-bun/box-export.ts), which uses the installed calculator's `MEGA_STONES` mapping. The same item-plus-base-species conversion was used only during local metadata matching, not added as runtime ROM logic.
- **[P1]** [Game author's public dex tree, ec19ad0](https://github.com/dekzeh/runandbundex/tree/ec19ad0b0363cbab39657a116ddf9b6c7f18f3ab): abilities, locations/wild encounters, moves and species; no trainer scripts or save structs in the examined tree.
- **[P2]** [Game author's calculator](https://github.com/dekzeh/calc), README and source tree examined 2026-12-09; this is calculator code, not a published game decompilation.
- **[P3]** Vanilla Emerald [battle setup](https://github.com/pret/pokeemerald/blob/6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516/src/battle_setup.c) and [opponent constants](https://github.com/pret/pokeemerald/blob/6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516/include/constants/opponents.h).
- **[P4]** Vanilla Emerald [event-data flag accessors](https://github.com/pret/pokeemerald/blob/6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516/src/event_data.c).
- **[P5]** Vanilla Emerald [flag constants](https://github.com/pret/pokeemerald/blob/6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516/include/constants/flags.h) and [SaveBlock1 definition](https://github.com/pret/pokeemerald/blob/6794a61d4d2d1efdc5a8002bd0fd05ac2a06f516/include/global.h).
- **[T1]** Independently authored tracker [GameSettings.lua, 0cc5add](https://github.com/Yascob99/run-and-bun-tracker/blob/0cc5adde25b13f94203ae40ef955f3333014e196/run-and-bun-tracker/GameSettings.lua): `gBattleOpponentA`, table address/stride, `populateTrainerStats()`, and the conflicting save-pointer comment.
- **[T2]** Same tracker [Trainers.txt](https://github.com/Yascob99/run-and-bun-tracker/blob/0cc5adde25b13f94203ae40ef955f3333014e196/run-and-bun-tracker/data/Trainers.txt): serialized graph of 864 indexed trainer records.
- **[T3]** Same tracker [TrainersByName.txt](https://github.com/Yascob99/run-and-bun-tracker/blob/0cc5adde25b13f94203ae40ef955f3333014e196/run-and-bun-tracker/data/TrainersByName.txt) and [README](https://github.com/Yascob99/run-and-bun-tracker/blob/0cc5adde25b13f94203ae40ef955f3333014e196/README.md): name graph and author's own limitations; neither is official game source.
