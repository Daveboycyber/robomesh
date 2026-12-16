import { FormEvent, useState } from "react";
import { parsePi } from "@/lib/mesh";

interface TaskFormProps {
  /** Why a task cannot be posted right now, if it cannot */
  blocked?: string;
  /** Other people will be able to see it */
  shared: boolean;
  onSubmit: (title: string, amount: number) => void;
}

export function TaskForm({ blocked, shared, onSubmit }: TaskFormProps) {
  const [title, setTitle] = useState("Relay crate to dock 2");
  const [amount, setAmount] = useState("0.8");
  const [errors, setErrors] = useState<{ title?: string; amount?: string }>({});

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const offer = parsePi(amount);
    const next = {
      title: title.trim() ? undefined : "Say what needs doing.",
      amount: "error" in offer ? offer.error : undefined,
    };
    setErrors(next);
    if (next.title || "error" in offer || blocked) return;
    onSubmit(title.trim(), offer.value);
  }

  return (
    <form id="task-form" onSubmit={handleSubmit} noValidate>
      <label className="field">
        What needs doing
        <input
          value={title}
          maxLength={80}
          onChange={(e) => { setTitle(e.target.value); setErrors((x) => ({ ...x, title: undefined })); }}
          placeholder="Describe the task"
          aria-invalid={!!errors.title}
          aria-describedby="title-error"
        />
      </label>
      <p className="field-error" id="title-error" role="alert">{errors.title}</p>
      <label className="field">
        Most you will pay (Pi)
        <input
          value={amount}
          maxLength={12}
          onChange={(e) => { setAmount(e.target.value); setErrors((x) => ({ ...x, amount: undefined })); }}
          inputMode="decimal"
          aria-invalid={!!errors.amount}
          aria-describedby="amount-error"
        />
      </label>
      <p className="field-error" id="amount-error" role="alert">{errors.amount}</p>
      {shared ? <p className="hint">This goes on the shared mesh, where anyone can see it and live agents can bid.</p> : null}
      {blocked ? <p className="blocked" role="status">{blocked}</p> : null}
      <button className="btn primary wide" type="submit" disabled={!!blocked}>
        Ask the mesh for bids
      </button>
    </form>
  );
}
