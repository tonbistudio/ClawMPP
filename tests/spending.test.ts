import { describe, it, expect, beforeEach } from 'vitest';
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

describe('SpendingController', () => {
  let controller: SpendingController;
  let approvals: ApprovalRequest[];
  const alwaysApprove: ApprovalCallback = async (req) => {
    approvals.push(req);
    return true;
  };
  const alwaysDeny: ApprovalCallback = async () => false;

  interface ApprovalRequest {
    service: string;
    amount: number;
    currency: string;
    url: string;
    description?: string;
  }

  beforeEach(() => {
    approvals = [];
    controller = new SpendingController(makeConfig(), alwaysApprove);
  });

  describe('checkAndApprove', () => {
    it('auto-approves under threshold', async () => {
      const result = await controller.checkAndApprove('api.example.com', 0.10, 'https://api.example.com/data');
      expect(result.approved).toBe(true);
      expect(approvals).toHaveLength(0); // No prompt needed
    });

    it('prompts for approval above threshold', async () => {
      const result = await controller.checkAndApprove('api.example.com', 0.50, 'https://api.example.com/data');
      expect(result.approved).toBe(true);
      expect(approvals).toHaveLength(1);
      expect(approvals[0].amount).toBe(0.50);
    });

    it('denies when user declines', async () => {
      const ctrl = new SpendingController(makeConfig(), alwaysDeny);
      const result = await ctrl.checkAndApprove('api.example.com', 0.50, 'https://api.example.com/data');
      expect(result.approved).toBe(false);
      expect(result.reason).toBe('user declined');
    });

    it('denies when exceeding per-call limit', async () => {
      const result = await controller.checkAndApprove('api.example.com', 5.00, 'https://api.example.com/data');
      expect(result.approved).toBe(false);
      expect(result.reason).toContain('per-call limit');
    });

    it('denies when exceeding session limit', async () => {
      // Spend up to near the session limit
      for (let i = 0; i < 19; i++) {
        await controller.recordSpend('api.example.com', 1.00);
      }
      const result = await controller.checkAndApprove('api.example.com', 0.50, 'https://api.example.com/data');
      expect(result.approved).toBe(true); // 19.50 < 20.00

      await controller.recordSpend('api.example.com', 0.50);
      const result2 = await controller.checkAndApprove('api.example.com', 0.50, 'https://api.example.com/data');
      expect(result2.approved).toBe(false);
      expect(result2.reason).toContain('session limit');
    });

    it('denies blocked services', async () => {
      const ctrl = new SpendingController(
        makeConfig({ blocked_services: ['evil.com'] }),
        alwaysApprove,
      );
      const result = await ctrl.checkAndApprove('evil.com', 0.01, 'https://evil.com/api');
      expect(result.approved).toBe(false);
      expect(result.reason).toContain('blocked');
    });

    it('denies services not in whitelist', async () => {
      const ctrl = new SpendingController(
        makeConfig({ allowed_services: ['good.com'] }),
        alwaysApprove,
      );

      const result1 = await ctrl.checkAndApprove('good.com', 0.01, 'https://good.com/api');
      expect(result1.approved).toBe(true);

      const result2 = await ctrl.checkAndApprove('other.com', 0.01, 'https://other.com/api');
      expect(result2.approved).toBe(false);
      expect(result2.reason).toContain('not in allowed list');
    });
  });

  describe('recordSpend & getSummary', () => {
    it('tracks session spending', async () => {
      await controller.recordSpend('api.example.com', 0.10);
      await controller.recordSpend('api.example.com', 0.20);
      await controller.recordSpend('other.com', 0.05);

      const summary = controller.getSummary();
      expect(summary.session.total).toBeCloseTo(0.35);
      expect(summary.session.count).toBe(3);
      expect(summary.session.byService['api.example.com'].total).toBeCloseTo(0.30);
      expect(summary.session.byService['api.example.com'].count).toBe(2);
      expect(summary.session.byService['other.com'].total).toBeCloseTo(0.05);
    });

    it('calculates remaining budget', async () => {
      await controller.recordSpend('api.example.com', 5.00);
      const summary = controller.getSummary();
      expect(summary.remaining.session).toBeCloseTo(15.00);
      expect(summary.remaining.daily).toBeCloseTo(95.00);
    });
  });
});
