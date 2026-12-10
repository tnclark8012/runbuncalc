export interface FeatureSwitchView {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  /** Present when the installed APK is too old (or unknown) for this switch. */
  unsupportedReason: string | null;
}

export interface FeatureSwitchesPageProps {
  switches: FeatureSwitchView[];
  onToggle(id: string, enabled: boolean): void;
}
