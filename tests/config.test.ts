import { describe, it, expect } from 'vitest';
import { PaymentsConfigSchema } from '../src/config/schema.js';

describe('PaymentsConfigSchema', () => {
  it('parses empty object with defaults', () => {
    const config = PaymentsConfigSchema.parse({});
    expect(config.enabled).toBe(true);
    expect(config.limits.per_call).toBe(1.00);
    expect(config.limits.per_session).toBe(20.00);
    expect(config.limits.daily).toBe(100.00);
    expect(config.auto_approve_under).toBe(0.25);
    expect(config.allowed_services).toEqual([]);
    expect(config.blocked_services).toEqual([]);
  });

  it('parses full config', () => {
    const config = PaymentsConfigSchema.parse({
      enabled: true,
      tempo: { address: '0xabc', testnet: true },
      limits: { per_call: 0.50, per_session: 10.00, daily: 50.00 },
      auto_approve_under: 0.10,
      allowed_services: ['api.anthropic.com'],
      blocked_services: ['evil.com'],
    });

    expect(config.enabled).toBe(true);
    expect(config.tempo?.address).toBe('0xabc');
    expect(config.tempo?.testnet).toBe(true);
    expect(config.limits.per_call).toBe(0.50);
    expect(config.allowed_services).toEqual(['api.anthropic.com']);
  });

  it('rejects invalid types', () => {
    expect(() => PaymentsConfigSchema.parse({ limits: { per_call: 'not-a-number' } }))
      .toThrow();
  });
});
