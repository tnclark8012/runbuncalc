import {Capacitor, registerPlugin} from '@capacitor/core';

const diagnostics = registerPlugin<{getAppInfo(): Promise<{versionCode?: unknown}>}>('Diagnostics');
let cached: Promise<number | null> | null = null;

/** The installed APK's versionCode, or null in a browser or when it cannot be read. */
export function getApkVersion(): Promise<number | null> {
  cached ??= (async () => {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('Diagnostics')) return null;
    try {
      const version = Number((await diagnostics.getAppInfo()).versionCode);
      return Number.isInteger(version) ? version : null;
    } catch {
      return null;
    }
  })();
  return cached;
}
