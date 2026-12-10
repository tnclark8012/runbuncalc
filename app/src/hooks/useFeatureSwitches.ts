import {useCallback, useEffect, useState} from 'react';
import {
  FEATURE_SWITCHES, isFeatureEnabled, isFeatureSwitchSupported, setFeatureSwitch, type FeatureSwitchId,
} from '../../../src/extensions/feature-switches';
import {getApkVersion} from '../app-version';
import type {FeatureSwitchView} from '../components/FeatureSwitchesPage/FeatureSwitchesPageProps';

export function useFeatureSwitches() {
  const [apkVersion, setApkVersion] = useState<number | null | undefined>(undefined);
  const [, setRevision] = useState(0);
  useEffect(() => {
    void getApkVersion().then(setApkVersion);
  }, []);
  const onToggle = useCallback((id: string, enabled: boolean) => {
    setFeatureSwitch(id as FeatureSwitchId, enabled);
    setRevision(value => value + 1);
  }, []);
  const version = apkVersion ?? null;
  const switches: FeatureSwitchView[] = FEATURE_SWITCHES.map(entry => ({
    id: entry.id, label: entry.label, description: entry.description,
    enabled: isFeatureEnabled(entry.id, version),
    unsupportedReason: apkVersion === undefined && 'minApkVersion' in entry ? 'Checking the installed app version...'
      : isFeatureSwitchSupported(entry.id, version) ? null
        : `Requires app version ${(entry as {minApkVersion?: number}).minApkVersion} or newer${version === null ? '' : ` (installed: ${version})`}.`,
  }));
  return {switches, onToggle};
}
