/**
 * Core types for ClawMPP payment integration.
 */

export interface ClawMPPConfig {
  enabled: boolean;
  tempo?: {
    address?: string;
    testnet?: boolean;
    /** Initial session deposit in human-readable units (e.g. "1" for $1). Enables session payment channels. */
    deposit?: string;
    /** Max session deposit cap in human-readable units. Caps the server's suggestedDeposit. */
    maxDeposit?: string;
  };
  stripe?: {
    spt_source?: string;
  };
  limits: {
    per_call: number;
    per_session: number;
    daily: number;
  };
  auto_approve_under: number;
  allowed_services: string[];
  blocked_services: string[];
}

export interface TransactionRecord {
  id: string;
  timestamp: string;
  service: string;
  url: string;
  amount: number;
  currency: string;
  method: 'tempo' | 'stripe';
  intent: 'charge' | 'session';
  txHash?: string;
  status: 'completed' | 'failed' | 'denied';
  challengeId: string;
}

export interface SpendingSummary {
  session: {
    total: number;
    count: number;
    byService: Record<string, { total: number; count: number }>;
    startTime: string;
    durationMs: number;
  };
  daily: {
    total: number;
    date: string;
  };
  remaining: {
    perCall: number;
    session: number;
    daily: number;
  };
}

export interface ApprovalRequest {
  service: string;
  amount: number;
  currency: string;
  url: string;
  description?: string;
}

export type ApprovalCallback = (request: ApprovalRequest) => Promise<boolean>;

export class PaymentDeniedError extends Error {
  constructor(
    public service: string,
    public amount: number,
    public reason: string,
  ) {
    super(`Payment denied for ${service}: $${amount.toFixed(4)} — ${reason}`);
    this.name = 'PaymentDeniedError';
  }
}

export class PaymentError extends Error {
  constructor(
    public service: string,
    public cause: unknown,
  ) {
    super(`Payment failed for ${service}: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'PaymentError';
  }
}
