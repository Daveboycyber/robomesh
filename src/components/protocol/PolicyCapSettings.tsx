import React from 'react';

export interface PolicyCapValues {
  autoAwardEnabled: boolean;
  maxBudgetUsd: number;
  maxEtaSeconds: number;
  maxPerTaskUsd: number;
  maxPerHourUsd: number;
  maxPerRobotDayUsd: number;
  graceWindowSeconds: number;
  maxRedispatches: number;
}

export interface PolicyCapSettingsProps {
  value: PolicyCapValues;
  onChange: (next: PolicyCapValues) => void;
}

export const DEFAULT_POLICY_CAPS: PolicyCapValues = {
  autoAwardEnabled: true,
  maxBudgetUsd: 40,
  maxEtaSeconds: 300,
  maxPerTaskUsd: 50,
  maxPerHourUsd: 200,
  maxPerRobotDayUsd: 500,
  graceWindowSeconds: 90,
  maxRedispatches: 2,
};

export function PolicyCapSettings({ value, onChange }: PolicyCapSettingsProps) {
  const update = <K extends keyof PolicyCapValues>(key: K, nextVal: PolicyCapValues[K]) => {
    onChange({ ...value, [key]: nextVal });
  };

  return (
    <section className="protocol-policy-card" aria-label="Protocol Policy & Spending Caps">
      <header className="protocol-policy-header">
        <h3>Protocol Policy &amp; Guardrails</h3>
        <label className="protocol-toggle">
          <input
            type="checkbox"
            checked={value.autoAwardEnabled}
            onChange={(e) => update('autoAwardEnabled', e.target.checked)}
          />
          <span>Auto-Award Enabled</span>
        </label>
      </header>

      <div className="protocol-grid">
        <label>
          <span>Max Task Budget ($)</span>
          <input
            type="number"
            min={1}
            max={value.maxPerTaskUsd}
            value={value.maxBudgetUsd}
            onChange={(e) => update('maxBudgetUsd', Number(e.target.value))}
          />
        </label>
        <label>
          <span>Max ETA (sec)</span>
          <input
            type="number"
            min={10}
            value={value.maxEtaSeconds}
            onChange={(e) => update('maxEtaSeconds', Number(e.target.value))}
          />
        </label>
        <label>
          <span>Per-Task Cap ($)</span>
          <input
            type="number"
            min={1}
            value={value.maxPerTaskUsd}
            onChange={(e) => update('maxPerTaskUsd', Number(e.target.value))}
          />
        </label>
        <label>
          <span>Hourly Cap ($)</span>
          <input
            type="number"
            min={1}
            value={value.maxPerHourUsd}
            onChange={(e) => update('maxPerHourUsd', Number(e.target.value))}
          />
        </label>
        <label>
          <span>SLA Grace Window (sec)</span>
          <input
            type="number"
            min={15}
            value={value.graceWindowSeconds}
            onChange={(e) => update('graceWindowSeconds', Number(e.target.value))}
          />
        </label>
        <label>
          <span>Max Auto Re-Dispatches</span>
          <input
            type="number"
            min={0}
            max={5}
            value={value.maxRedispatches}
            onChange={(e) => update('maxRedispatches', Number(e.target.value))}
          />
        </label>
      </div>
    </section>
  );
}
