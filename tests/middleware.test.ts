import { describe, it, expect } from 'vitest';
import { PaymentDeniedError, PaymentError } from '../src/types.js';
import { SpendingController } from '../src/spending/controller.js';
import type { ClawMPPConfig, ApprovalCallback } from '../src/types.js';

function makeConfig(overrides: Partial<ClawMPPConfig> = {}): ClawMPPConfig {
  return {
    enabled: true,
    limits: { per_call: 1.00, per_session: 20.00, daily: 100.00 },
    auto_approve_under: 0.25,
    allowed_services: [],
    blocked_services: [],
    ...overrides,
  };
}

describe('PaymentDeniedError', () => {
  it('includes service, amount, and reason', () => {
    const err = new PaymentDeniedError('api.example.com', 0.50, 'exceeds per-call limit');
    expect(err.name).toBe('PaymentDeniedError');
    expect(err.service).toBe('api.example.com');
    expect(err.amount).toBe(0.50);
    expect(err.reason).toBe('exceeds per-call limit');
    expect(err.message).toContain('api.example.com');
    expect(err.message).toContain('0.5000');
  });
});

describe('PaymentError', () => {
  it('wraps underlying errors', () => {
    const cause = new Error('network timeout');
    const err = new PaymentError('api.example.com', cause);
    expect(err.name).toBe('PaymentError');
    expect(err.service).toBe('api.example.com');
    expect(err.message).toContain('network timeout');
  });
});

describe('Middleware denial/approval flow (via SpendingController)', () => {
  it('denies payment when per-call limit exceeded', async () => {
    const config = makeConfig({ limits: { per_call: 0.50, per_session: 20, daily: 100 } });
    const controller = new SpendingController(config, async () => true);

    const result = await controller.checkAndApprove('api.example.com', 0.75, 'https://api.example.com/v1');
    expect(result.approved).toBe(false);
    expect(result.reason).toContain('per-call limit');
  });

  it('allows payment exactly at per-call limit', async () => {
    const config = makeConfig({ limits: { per_call: 1.00, per_session: 20, daily: 100 } });
    const controller = new SpendingController(config, async () => true);

    const result = await controller.checkAndApprove('api.example.com', 1.00, 'https://api.example.com/v1');
    expect(result.approved).toBe(true);
  });

  it('denies when session total reaches limit exactly', async () => {
    const config = makeConfig({ limits: { per_call: 1.00, per_session: 2.00, daily: 100 } });
    const controller = new SpendingController(config, async () => true);

    await controller.recordSpend('api.example.com', 1.00);
    // 1.00 + 1.00 = 2.00 >= 2.00 → denied
    const result = await controller.checkAndApprove('api.example.com', 1.00, 'https://api.example.com/v1');
    expect(result.approved).toBe(false);
    expect(result.reason).toContain('session limit');
  });

  it('denies when daily total reaches limit exactly', async () => {
    const config = makeConfig({ limits: { per_call: 5.00, per_session: 200, daily: 10.00 } });
    const controller = new SpendingController(config, async () => true);

    await controller.recordSpend('api.example.com', 5.00);
    // 5.00 + 5.00 = 10.00 >= 10.00 → denied
    const result = await controller.checkAndApprove('api.example.com', 5.00, 'https://api.example.com/v1');
    expect(result.approved).toBe(false);
    expect(result.reason).toContain('daily limit');
  });

  it('auto-approves small amounts without prompting', async () => {
    const approvals: unknown[] = [];
    const callback: ApprovalCallback = async (req) => { approvals.push(req); return true; };
    const controller = new SpendingController(makeConfig({ auto_approve_under: 0.50 }), callback);

    const result = await controller.checkAndApprove('api.example.com', 0.25, 'https://api.example.com/v1');
    expect(result.approved).toBe(true);
    expect(approvals).toHaveLength(0);
  });

  it('prompts for approval on larger amounts', async () => {
    const approvals: unknown[] = [];
    const callback: ApprovalCallback = async (req) => { approvals.push(req); return true; };
    const controller = new SpendingController(makeConfig({ auto_approve_under: 0.10 }), callback);

    const result = await controller.checkAndApprove('api.example.com', 0.50, 'https://api.example.com/v1');
    expect(result.approved).toBe(true);
    expect(approvals).toHaveLength(1);
  });

  it('denies blocked services', async () => {
    const controller = new SpendingController(
      makeConfig({ blocked_services: ['blocked.com'] }),
      async () => true,
    );

    const result = await controller.checkAndApprove('blocked.com', 0.01, 'https://blocked.com/api');
    expect(result.approved).toBe(false);
    expect(result.reason).toContain('blocked');
  });

  it('tracks spending across multiple payments', async () => {
    const controller = new SpendingController(makeConfig(), async () => true);

    await controller.recordSpend('a.com', 1.00);
    await controller.recordSpend('b.com', 2.00);
    await controller.recordSpend('a.com', 0.50);

    const summary = controller.getSummary();
    expect(summary.session.total).toBeCloseTo(3.50);
    expect(summary.session.count).toBe(3);
    expect(summary.session.byService['a.com'].total).toBeCloseTo(1.50);
    expect(summary.session.byService['b.com'].total).toBeCloseTo(2.00);
  });
});

// Integration tests for the middleware itself require mppx and a live Tempo testnet.
// Those are in integration.test.ts and run separately.
