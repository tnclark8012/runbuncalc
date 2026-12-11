import {FEATURE_SWITCHES, getFeatureSwitchPreference, isFeatureEnabled, setFeatureSwitch} from './feature-switches';

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe('feature switches', () => {
  it('uses defaults until the user overrides them, and ignores corrupt settings', () => {
    const storage = new MemoryStorage();
    expect(isFeatureEnabled('autoLoadStaleSave', 3, storage)).toBe(false);
    setFeatureSwitch('autoLoadStaleSave', true, storage);
    expect(isFeatureEnabled('autoLoadStaleSave', null, storage)).toBe(true);
    storage.setItem('featureSwitches', '{bad json');
    expect(getFeatureSwitchPreference('autoLoadStaleSave', storage)).toBe(false);
  });

  it('resolves to disabled on an older or unknown APK while keeping the preference', () => {
    const storage = new MemoryStorage();
    const minimum = FEATURE_SWITCHES.find(entry => entry.id === 'stampSaveScreenshot')!.minApkVersion;
    expect(isFeatureEnabled('stampSaveScreenshot', minimum, storage)).toBe(true);
    expect(isFeatureEnabled('stampSaveScreenshot', minimum - 1, storage)).toBe(false);
    expect(isFeatureEnabled('stampSaveScreenshot', null, storage)).toBe(false);
    expect(getFeatureSwitchPreference('stampSaveScreenshot', storage)).toBe(true);
  });
});
