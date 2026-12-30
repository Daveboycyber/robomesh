import React from 'react';

export interface SealedDisputeBundle {
  jobId: string;
  robotId: string;
  reason: string;
  bundleHash: string;
  escalatedAtIso: string;
}

export interface DisputeAppealPanelProps {
  bundle: SealedDisputeBundle | null;
  onApprovePayout: (jobId: string) => void;
  onRefundOperator: (jobId: string) => void;
}

export function DisputeAppealPanel({
  bundle,
  onApprovePayout,
  onRefundOperator,
}: DisputeAppealPanelProps) {
  if (!bundle) {
    return null;
  }

  return (
    <section className="protocol-dispute-panel" aria-label="Dispute & Appeal Review">
      <h4>Human Escalation / Dispute Review</h4>
      <p>
        <strong>Job:</strong> {bundle.jobId} · <strong>Robot:</strong> {bundle.robotId}
      </p>
      <p>
        <strong>Reason:</strong> {bundle.reason}
      </p>
      <p>
        <strong>Sealed Bundle Hash:</strong> <code>{bundle.bundleHash}</code>
      </p>
      <div className="protocol-dispute-actions">
        <button type="button" onClick={() => onApprovePayout(bundle.jobId)}>
          Approve Pi Payout
        </button>
        <button type="button" onClick={() => onRefundOperator(bundle.jobId)}>
          Refund Operator
        </button>
      </div>
    </section>
  );
}
