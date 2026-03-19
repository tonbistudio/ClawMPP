/**
 * Integration tests — require a funded Tempo testnet wallet.
 *
 * Set CLAWMPP_PRIVATE_KEY env var with a funded testnet account to run.
 * Skip in CI unless explicitly enabled.
 *
 * Run with: CLAWMPP_PRIVATE_KEY=0x... npx vitest run tests/integration.test.ts
 */

import { describe, it, expect } from 'vitest';

const HAS_KEY = !!process.env.CLAWMPP_PRIVATE_KEY;

describe.skipIf(!HAS_KEY)('Integration: Tempo testnet', () => {
  it('makes a paid request to mpp.dev ping endpoint', async () => {
    const { createPaymentFetch } = await import('../src/middleware/payment.js');
    const { privateKeyToAccount } = await import('viem/accounts');

    const account = privateKeyToAccount(process.env.CLAWMPP_PRIVATE_KEY as `0x${string}`);

    const { fetch: payFetch, initialize, logger } = await createPaymentFetch({
      config: {
        enabled: true,
        tempo: { testnet: true },
        limits: { per_call: 1.00, per_session: 20.00, daily: 100.00 },
        auto_approve_under: 1.00, // Auto-approve everything for tests
        allowed_services: [],
        blocked_services: [],
      },
      account,
      approvalCallback: async () => true,
    });
    await initialize();

    const res = await payFetch('https://mpp.dev/api/ping/paid');
    expect(res.status).toBe(200);

    const { total } = logger.getTotal();
    expect(total).toBeGreaterThan(0);
  }, 30_000);
});
