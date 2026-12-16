import { FormEvent, useState } from "react";

const MISSION_PRESETS = [
  { label: "Warehouse Pallet · 1.20 π", title: "Relay crate to dock 2", amount: "1.20" },
  { label: "Aerial Survey · 0.65 π", title: "Thermal scan roof sector B", amount: "0.65" },
  { label: "Last-Mile Drop · 0.45 π", title: "Deliver medical kit to gate 4", amount: "0.45" },
];

interface TaskFormProps {
  onSubmit: (title: string, amount: number) => void;
  disabled?: boolean;
}

export function TaskForm({ onSubmit, disabled }: TaskFormProps) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (!title.trim() || !(n > 0)) return;
    onSubmit(title.trim(), n);
    setTitle("");
    setAmount("");
  }

  const canSubmit = Boolean(title.trim()) && Number(amount) > 0 && !disabled;

  return (
    <form id="task-form" onSubmit={handleSubmit}>
      <div className="preset-row" aria-label="Mission presets">
        {MISSION_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="preset-btn"
            disabled={disabled}
            onClick={(e) => {
              setTitle(p.title);
              setAmount(p.amount);
              e.currentTarget.blur();
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      <label className="field">
        Mission objective
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Relay crate from bay 2 to dock 4"
          disabled={disabled}
        />
      </label>
      <label className="field">
        Budget ceiling (π)
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.80"
          inputMode="decimal"
          disabled={disabled}
        />
      </label>
      <button
        className="btn btn-primary"
        type="submit"
        disabled={!canSubmit}
        style={{ marginTop: 12 }}
      >
        Broadcast to mesh
      </button>
    </form>
  );
}
