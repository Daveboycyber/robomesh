import React from 'react';

export interface ProtocolStatusBadgeProps {
  escrowStatus: 'locked' | 'released' | 'refunded';
  piEnv: 'mainnet' | 'testnet' | 'mock';
  slaAction: 'ok' | 'grace_warning' | 'redispatch' | 'escalate_human';
  redispatchCount: number;
  maxRedispatches?: number;
}

export function ProtocolStatusBadge({
  escrowStatus,
  piEnv,
  slaAction,
  redispatchCount,
  maxRedispatches = 2,
}: ProtocolStatusBadgeProps) {
  return (
    <div className="protocol-status-bar" aria-label="Escrow and SLA Status">
      <span className={`badge escrow-${escrowStatus}`}>
        Pi ({piEnv}): {escrowStatus.toUpperCase()}
      </span>
      <span className={`badge sla-${slaAction}`}>
        SLA: {slaAction.replace('_', ' ').toUpperCase()}
      </span>
      <span className="badge redispatch-count">
        Re-dispatches: {redispatchCount}/{maxRedispatches}
      </span>
    </div>
  );
}
