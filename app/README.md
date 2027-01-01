# RnB Calc

The Android companion bundles the calculator's `index.html` locally inside
Capacitor, with React/TypeScript app settings. Android save access
uses the Storage Access Framework; no root or broad storage permission is
requested. Internet permission is used only to fetch public calculator updates
from GitHub; saves remain local. Android 17+ (API 37) is required.

## Layout

- `src/`: web UI, presentational components, hooks, and typed native-plugin contract.
- `android/`: checked-in Capacitor host, local `SaveAccess` plugin, storage adapters,
  Gradle wrapper, and native tests.
- `capacitor.config.ts`: application identity and bundled web directory.

`dist/`, copied Android web assets, and generated Capacitor plugin configuration
are ignored. Recreate them with `android:sync`, not manual edits. The app build
first builds the root calculator, then copies its pages, bundles and assets.
The installed app opens the calculator; `settings.html` configures file access.

## Development

### App icon

The launcher uses the supplied pixel-art Wigglytuff-at-a-laptop artwork, with
lettering removed for readability. `assets/icon.png` is the approved 1024px
master. The generator updates all Android density variants, round icons,
transparent adaptive foreground layers, and the matching teal background.
Round and adaptive variants trim the original frame and white margin; Android
controls the adaptive icon's final shape.

To regenerate from the repository root:

```sh
python3 -m venv /tmp/runbuncalc-icon-tools
/tmp/runbuncalc-icon-tools/bin/pip install -r app/scripts/requirements.txt
/tmp/runbuncalc-icon-tools/bin/python app/scripts/generate-icons.py
```

Icon-only changes do not require a web build or Capacitor sync; rebuild the
Android app to see them.

### Building

Install Node 22+, JDK 21, Android SDK platform `android-37.0`, and build-tools
`37.0.0`. Set
`ANDROID_HOME` to your SDK directory and `JAVA_HOME` to JDK 21.

```sh
npm ci
npm ci --prefix app
npm --prefix app run android:build
```

The APK is `android/app/build/outputs/apk/debug/app-debug.apk` relative to this
directory. Open the native project in Android Studio with
`npm --prefix app run android:open`. After web changes, run
`npm --prefix app run android:sync` before rebuilding/relaunching Android.
`npm --prefix app run dev` first builds the calculator, then watches app assets;
it does not watch calculator source, serve a website, or update the installed APK.

On Windows, run **Deploy Android to emulator** from the Copilot app's repository
scripts to build and install your current checkout on `RunBunCalc_API37_Play`.
Use the build prerequisites above and put the Android CLI (`android.exe`) on
`PATH`. The script starts the AVD if needed, keeps existing app data, and opens
RnB Calc if Android is unlocked. To use a different existing AVD, run
`powershell.exe -NoProfile -File .\app\scripts\deploy-android-emulator.ps1 -Avd <name>`
from the repository root.

Gradle resolves Robolectric's instrumented API 37 runtime and copies it to
`android/app/build/robolectric-sdk` before unit tests. Tests use that local directory
in offline mode instead of downloading from Maven Central during test startup.
The runtime is resolved exclusively from Google's Maven Central mirror to avoid
Maven Central's rate-limited endpoint. CI saves the Gradle cache on branches and
pull requests as well as the default branch; GitHub scopes those caches to their
branch or PR merge ref. When upgrading
Robolectric or changing the tests' `@Config(sdk = 37)`, update the `robolectricSdk`
dependency in `android/app/build.gradle` to match.

For web type checking and bundling only, use `npm --prefix app run build`.
The calculator still works in a browser; native Sync and its settings link appear
only on Android. Browser users can use the existing standalone snapshot decoder
and Import box. The settings page explicitly reports native access as unsupported
outside Android.

## Sync into the calculator

1. Open **App settings** from the calculator.
2. Choose your **John GBA save folder**, then tap a save-state tile. Each tile
   pairs a `.jg0` snapshot with the same filename's `.js0` screenshot
   (for example, `save.jg0` and `save.js0`). The screenshot is on the left and
   the filename without its extension is the label. The selected tile is marked
   **Connected** and its `.jg0` is used for Sync. Only slot 0 is supported,
   with one tile per game filename. No ROM file is required.
   Existing connections are retained; choose a folder to switch a legacy
   single-file connection to the tile picker.
3. Return to the calculator. After the emulator finishes writing a snapshot, tap
   **Sync** to reread the selected snapshot, decode, and import boxes and party.

**Sync replaces existing calculator collections**, including manual set edits,
just like Import box, but **keeps your planned party** (order and held items)
when every member is still owned in the save (party or PC, not an egg).
Otherwise the save's party is used and the status explains why. Use
**Sync (replace party)** to always take the save's party. If the save's party
differs from the one last written by the Poké Center, a one-time warning is shown.
No JSON download or second import step is needed.
Nicknames become set names, with numbered duplicates. The richer game-state
snapshot is retained in collection metadata for future planner integration;
it does not hydrate the simulator. The app bundles the decoder's small lookup
tables for the reference Run & Bun revision, not the ROM. Other ROM revisions or
modified games are not verified; snapshot validation cannot identify every
incompatible revision. The decoder's layout limits and unknown battle phase
still apply. Battery `.sav` files and `.jsN`
previews are not snapshots.

After Sync, the calculator selects the first undefeated trainer in the verified
portion of the documented main-route order. Already defeated later trainers do
not skip earlier undefeated encounters. This is a route-order recommendation,
not proof of the next mechanically mandatory battle or current map position.
When progression is unsupported, the current trainer is retained and the Sync
status explains why. Writing the party back does not change trainer selection.

Read/decode/conversion failures are reported without importing partial data.
Missing or revoked documents require reselection in settings. Sync is manual
unless the **Auto-load newer saves** feature switch is enabled (off by default):
then, when you return to the calculator and the snapshot's timestamp/size changed,
it syncs automatically (keeping the planned party). A failed decode leaves the
calculator unchanged and is retried on the next return. It is not a watcher or
live emulator-memory connection. During Sync, snapshot bytes
are not uploaded,
cached in web storage, bundled in the APK, or written to an intermediate file.
No ROM is read during Sync.

## Sync the party back to the game

The **App** section has a Pokemon Center-style **Sync party to game** button,
immediately left of **Report bug**. Arrange the visible party in the desired order,
then use this button. The intended loop is: beat a trainer, save in the emulator,
plan the next fight here, tap the Poké Center, then reload in the emulator.
If the snapshot is newer than the calculator's (for example, you saved after a
battle), it is synced first, keeping the planned party, and then written. If the
planned party can no longer be kept, the newer save is synced but nothing is written. If the
snapshot folder was connected by an older APK, reconnect it in App settings to
grant write access. Legacy single-file connections cannot create a sibling backup.

The writer moves existing Pokemon between the party and PC without duplicating
them, preferring vacated PC slots for displaced party members. It applies held
items from the saved sets (and the current item control for the selected party
member), balancing changes against the bag and selected Pokemon's held items.
If needed, it takes additional copies from Pokemon remaining in the PC, including
displaced party members. Bag copies are used first; other boxed items are untouched. Missing items, full
PC/bag storage, unsupported items and ambiguous Pokemon identities stop the write.
Imported mega-form aliases refer to the same original Pokemon, not a second copy.

The temporary `POKECENTER_NICKNAME_OVERRIDE.enabled` switch in
`src/exporter/run-and-bun/pokecenter-nicknames.ts` is currently disabled, preserving
original nicknames. When enabled, it renames the written party, in visible party order, to `Baby`, `2`, `Coming`,
`June`, `2027`, `!` (using only occupied slots). Boxed Pokemon are not renamed.
Set the switch to `true` to enable renaming. For removal, delete that module
and its import/call in `party-writer.ts`, along with its focused tests and this
paragraph. Calculator collection names stay unchanged until the next regular Sync.

Only the selected player Pokemon's displayed current HP and major status are
copied (also after syncing a newer save). Other new party members receive full HP
and cleared status. **Writing never revives a Pokemon:** a fainted party member
stays at 0 HP and a warning is shown. Pokemon withdrawn from the PC are assumed alive
(Gen 3 box records do not store HP). Moves, PP,
stats, level, experience, IVs/EVs and all other stored attributes are preserved;
boxed Pokemon's party-only stats are derived using the decoder's withdrawal
conversion. Edited calculator stats/levels are not written; HP exceeding the
original Pokemon's maximum is rejected.

The button's availability is checked when the calculator loads, when you return
to it, and after a sync or party write, not continuously while it is open.
The button is disabled without write access. Snapshots saved during battle, or
with an unavailable timestamp, are rejected. The file is read fresh on every tap,
and its timestamp **and SHA-256** are checked again before writing. Native storage creates or replaces the exact sibling
`<filename.ext>.bak`, verifies its bytes, then rechecks the snapshot revision before
overwriting. A failed backup leaves the snapshot untouched. A failed/unconfirmed
overwrite reports the backup's name instead of reporting success. Successful writes
are reread and verified without discarding calc edits.

You can sync your planned party before a selected gauntlet if the snapshot confirms
its first encounter is unbeaten. Write-back remains blocked during battles, when
the selected gauntlet has started or its first encounter is unmapped, and when the
freshly read save establishes an unfinished mapped gauntlet even if a different
trainer is selected. Defeat flags do not prove actual gauntlet entry, exit, or location.

**Pause the emulator while writing, then reload the updated snapshot before
continuing play.** This does not change the emulator's already-running memory or
battery `.sav`. With the **Stamp save-state screenshots** feature switch (on by
default, requires APK 0.3.0 / versionCode 3), the paired `.js0` screenshot (a
240×160 JPEG) is re-encoded with the app icon in its bottom-right corner after a
verified write, so the edited save is recognizable in the emulator. The screenshot
has no backup; a stamping failure is only a warning. Android document providers do not offer an atomic
compare-and-swap against an external emulator writer; the revision checks and backup
reduce that risk but cannot eliminate a concurrent write after the final check.

## Feature switches

**App settings → Feature switches** lists optional behaviour, stored per device in
`localStorage` (`featureSwitches`). Switches are defined in
`src/extensions/feature-switches.ts` with a default and an optional
`minApkVersion` (Android `versionCode`). On an older APK, or in a browser, such a
switch resolves to disabled and is greyed out with the required version. Gate on
`versionCode` rather than `nativeCompatibility`, which must match exactly for web
updates.

## Bug reports (Android and browser)

The calculator's center column has an **App** section above Notes. Select
**Report bug** to prepare a diagnostic ZIP locally. The first report explains
public sharing; acknowledgment is remembered on that device/browser.

1. Review the capture status and any missing diagnostics.
2. Select **Save ZIP and open GitHub**. Android asks where to save the ZIP;
   browsers download it. The ZIP filename is copied to the clipboard when
   possible, or displayed for manual copying.
3. In the GitHub issue editor, describe the bug and expected behavior, then use
   the paperclip to attach the saved ZIP. Review its contents before posting.
   The filename on the clipboard does not attach the file.

The ZIP includes calculator controls (including unsaved notes), app-specific
stored collections/settings, selected calculator runtime state, available decoded
JG snapshots, a visible-viewport screenshot, and build/environment metadata.
On Android it also reads the **currently connected JG file at report time**.
That file may differ from the previously synced decoded snapshot; both are
labelled separately. No additional JG copy is retained at sync time, and ROMs
are not included. Native screenshots exclude Android system UI; browser
screenshots render the visible page DOM and may differ from native rendering.

Missing/disconnected JG data or other capture failures are listed in
`manifest.json` and the report dialog; partial reports are allowed. A failed
or cancelled Android ZIP save does not open GitHub. Browser downloads must be
checked by the user because the page cannot verify that a download was retained.
Nothing is uploaded automatically, and the app needs no GitHub token. Attaching
the ZIP to a public issue makes its save, notes, and screenshot public.
This is export-only, not an automatic restore, interaction-history, or RNG replay.

Android keeps the prepared ZIP in memory, not in activity saved state, while
the document picker is open. If Android destroys the app during the picker,
prepare the report again; the ZIP payload is not restored.

## GitHub APK builds

Web-only update bundles have a separate [release pipeline](../docs/web-releases.md)
with continuous and stable channels, CI-run promotion, and version tags.
The app automatically checks the continuous channel after the calculator starts.
App settings shows update status and offers a manual check. Downloads are
verified using the pinned Ed25519 public key, native compatibility generation,
archive size, and SHA-256, then extracted into app-private storage with path,
file-count, and expanded-size limits.

Updates never replace an open calculator automatically. Fully close and reopen
the app, or tap **Relaunch to apply update** in settings once a download is
pending, to activate a staged update. The first launch must acknowledge calculator
initialization within 30 foreground seconds; otherwise the app restores the
previous working download or the calculator bundled in the APK. Killing the app
before that acknowledgement also rolls back on the next launch. A failed
version is not downloaded again until the channel points to a different
version. The installed calculator works offline, including first use, and
network/signature/download failures leave it intact and appear in settings.
Automatic checks run once per activity lifetime, not continuously in the
background; there is no mobile-data restriction.

This APK supports native compatibility generation 3, which adds guarded snapshot
party writes and writable folder grants, while retaining startup acknowledgement.
Earlier-generation web releases are intentionally rejected. Merge this change and
wait for its generation-3 web release before
expecting a successful update check. Native changes, pinned-key changes, or
incompatible web changes still need a new APK. Installing a new APK discards
downloaded web versions in favor of its bundled assets; imported collections
and document grants are not cleared. Updates retain the same local WebView
origin, so browser storage stays local and is not reset by activation.

For a device acceptance check: install this APK, launch offline, then go online
and check for updates. Confirm a pending version appears without reloading the
calculator; fully close/reopen and verify the active version, save access, and
collections. Reopen offline. Exercise invalid signatures, interrupted downloads,
and a signed test bundle without startup acknowledgement in a nonproduction
test channel/build; verify rollback and quarantine without touching production
channel assets. Native automated tests cover signature/compatibility validation,
archive tampering/traversal/size limits, and persisted activation/rollback.

APK distribution remains separate:

The **RnB Calc Android** workflow builds the web UI, syncs Capacitor, runs Android
unit tests and lint, and uploads `rnb-calc-debug` containing `app-debug.apk`.
It runs for app or calculator changes on pushes and pull requests, or manually after the
workflow exists on the default branch. Review/approve a run if GitHub requires it.
Signed-in GitHub users can download the ZIP artifact from a successful run,
extract the APK, and sideload it without a Play Store account.

Artifacts expire after 14 days. The hosted runner's debug key is not a stable
release signing key: a later APK may require uninstalling the previous build.
Uninstalling clears the saved connection and its permissions. Do not confuse
this with force-stop/reopen, which retains the same installed build.
The app has a different application ID from the throwaway prototype and requires
its own initial document grant.

## Storage boundary

The web UI calls the typed `SaveAccessPlugin` contract in
`src/storage/save-access.ts`. It never persists an absolute filesystem path,
requests arbitrary file reads, or persists snapshot bytes. Plugin calls return
connection state, metadata, or the latest read's byte count and SHA-256.
For manual sync, `readSelected({target, includeData: true})` also returns bounded
base64 data from that selected document to the local decoder. Diagnostic reads
omit data. The UI and Sync use only `snapshot` (the default, preserving the
original shell connection). The native contract retains the legacy `rom` target
for compatibility; previous ROM grants/selections are not read or required.

On Android:

- `SaveAccessPlugin` owns document-picker callbacks, operation serialization, and
  promise rejection with explicit error codes.
- `SaveDocumentRepository` owns granted URI access, provider queries, validating
  child selections, replacing/releasing grants, and background file reads.
- `SaveSelectionStore` owns a versioned, app-private record of selected document
  URIs. Android, not that record, owns the persisted permission grant.
- `SaveFileReader` streams and hashes bytes; sync additionally captures at most
  32 MiB for transfer to the WebView.

All document I/O and preference commits run off the UI thread. Picker
cancellation leaves the previous connection unchanged. Access is checked again
when reading; revoked grants and deleted documents require reselection.
**Forget connection** clears that selection and releases its known grant unless
the other connection still uses it (for example, both selected the same folder).
Invalid/unknown preference schemas are reported explicitly and require forgetting
the connection; migrations must be added when a future schema changes.
Backup is disabled because restoring URI strings would not restore permission.

Connecting a different folder clears the old selected file. Folder listings
check at most 200 direct child snapshots for matching screenshots, with explicit truncation; subfolders
require their own selection. Reads have an explicit 32 MiB limit. Metadata is
checked before and after a read to detect common concurrent-write cases, but
providers may omit metadata or reuse timestamps: this is not an atomic snapshot
guarantee. Wait for the emulator to finish saving.

The snapshot folder list shows only matching `.jg0`/`.js0` pairs
(case-insensitive). Other slots, unpaired files, and directories
are not shown. Screenshot documents are displayed locally through Capacitor's
content-URI bridge using the folder's read grant; they are not uploaded or decoded
as snapshots. A screenshot that cannot be displayed is marked unavailable, but
its snapshot can still be selected. **Refresh folder** reloads the listing after
the emulator creates or removes saves. Only `.jg0` documents can become the
snapshot selection; previews and other extensions are rejected before changing it.

Settings retains the read/hash tools under **Connection diagnostics**. The calculator's Sync uses the
same granted-document boundary and the reusable Run & Bun decoder, then calls
the same validated box-import function used by the browser's Import box button.
No arbitrary URI reader is exposed.

## Device acceptance check

Choose a local save folder and verify that only matching `.jg0`/`.js0` pairs
appear, with screenshots and extension-free labels. Select a tile, read it,
force-stop/reopen the app, and read again without another picker. Verify that
the connected tile is retained and choosing another tile changes the snapshot
used by Sync. Configure only the snapshot, return to
the calculator and sync; check party/box counts and nicknames. Change the
snapshot in the emulator, sync again, and verify the imported changes survive
force-stop/reopen. Verify Sync ignores a missing/revoked legacy ROM selection.
Test cancellation, forgetting the snapshot connection (including a folder shared
with a legacy ROM selection), replacing a folder, revoked/missing access, and invalid snapshots.
Failed reads/decodes must leave the previous imported collection intact.

The earlier lightweight-shell prototype passed the central read/reopen/changed
hash trial on the user's phone. That is evidence for the Android storage approach,
not a completed device trial of this integrated Capacitor app.
