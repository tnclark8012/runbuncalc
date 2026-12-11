import type {FeatureSwitchesPageProps} from './FeatureSwitchesPageProps';

export function FeatureSwitchesPage({switches, onToggle}: FeatureSwitchesPageProps) {
  return <section aria-labelledby="feature-switches-title">
    <h2 id="feature-switches-title">Feature switches</h2>
    {switches.map(entry => {
      const describedBy = `feature-${entry.id}-description`;
      return <div className="feature-switch" key={entry.id}>
        <label>
          <input type="checkbox" checked={entry.enabled} disabled={entry.unsupportedReason !== null}
            aria-describedby={describedBy} onChange={event => onToggle(entry.id, event.target.checked)} />
          {' '}{entry.label}
        </label>
        <p id={describedBy}>{entry.description}{entry.unsupportedReason && <> <strong>{entry.unsupportedReason}</strong></>}</p>
      </div>;
    })}
  </section>;
}
