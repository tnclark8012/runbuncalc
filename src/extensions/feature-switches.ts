export interface FeatureSwitchDefinition {
  id: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
  /** Android versionCode required for native support; unknown versions (browser, old APK) are treated as too old. */
  minApkVersion?: number;
}

export const FEATURE_SWITCHES = [
  {
    id: 'autoLoadStaleSave',
    label: 'Auto-load newer saves',
    description: 'When you return to the calculator and the connected snapshot changed, sync it automatically, keeping your planned party.',
    defaultEnabled: false,
  },
  {
    id: 'stampSaveScreenshot',
    label: 'Stamp save-state screenshots',
    description: 'After a Poké Center write, overlay the app icon on the snapshot\'s .js0 screenshot so the edited save is recognizable in the emulator.',
    defaultEnabled: true,
    minApkVersion: 3,
  },
] as const satisfies readonly FeatureSwitchDefinition[];

export type FeatureSwitchId = typeof FEATURE_SWITCHES[number]['id'];

const STORAGE_KEY = 'featureSwitches';

function overrides(storage: Storage): Partial<Record<FeatureSwitchId, boolean>> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? parsed as Partial<Record<FeatureSwitchId, boolean>> : {};
  } catch {
    return {};
  }
}

function definition(id: FeatureSwitchId): FeatureSwitchDefinition {
  return FEATURE_SWITCHES.find(entry => entry.id === id)!;
}

export function isFeatureSwitchSupported(id: FeatureSwitchId, apkVersion: number | null): boolean {
  const minimum = definition(id).minApkVersion;
  return minimum === undefined || (apkVersion !== null && apkVersion >= minimum);
}

/** The user's choice, or the default, regardless of APK support. */
export function getFeatureSwitchPreference(id: FeatureSwitchId, storage: Storage = localStorage): boolean {
  const value = overrides(storage)[id];
  return typeof value === 'boolean' ? value : definition(id).defaultEnabled;
}

export function isFeatureEnabled(id: FeatureSwitchId, apkVersion: number | null, storage: Storage = localStorage): boolean {
  return isFeatureSwitchSupported(id, apkVersion) && getFeatureSwitchPreference(id, storage);
}

export function setFeatureSwitch(id: FeatureSwitchId, enabled: boolean, storage: Storage = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify({...overrides(storage), [id]: enabled}));
}
