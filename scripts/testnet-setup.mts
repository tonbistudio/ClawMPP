/**
 * Generate a testnet wallet, fund it via the Tempo faucet, and run the ClawMPP test.
 * Works on Windows — no WSL or OS keychain needed.
 *
 * Usage: npx tsx scripts/testnet-setup.mts
 */

import { createClient, http } from 'viem';
import { tempoModerato } from 'viem/chains';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

// Step 1: Generate keypair
console.log('=== Step 1: Generate wallet ===');
const privateKey = generatePrivateKey();
const account = privateKeyToAccount(privateKey);
console.log(`  Address:     ${account.address}`);
console.log(`  Private key: ${privateKey}`);
console.log();

// Step 2: Fund via Tempo testnet faucet
console.log('=== Step 2: Fund on Tempo testnet ===');
const client = createClient({ chain: tempoModerato, transport: http() });

try {
  const { Actions } = await import('viem/tempo');
  const hashes = await Actions.faucet.fund(client, { account });
  console.log(`  Funded! Transaction hashes:`);
  for (const hash of hashes) {
    const explorer = tempoModerato.blockExplorers?.default?.url;
    console.log(`    ${explorer ? `${explorer}/tx/${hash}` : hash}`);
  }
} catch (err) {
  console.error(`  Faucet failed: ${err instanceof Error ? err.message : err}`);
  console.error('  You can try again later, or fund manually.');
  process.exit(1);
}
console.log();

// Step 3: Run ClawMPP test payment
console.log('=== Step 3: Test ClawMPP payment ===');
const { createPaymentFetch } = await import('../src/middleware/payment.js');

const { fetch: payFetch, initialize, logger } = await createPaymentFetch({
  config: {
    enabled: true,
    tempo: { testnet: true },
    limits: { per_call: 1.00, per_session: 20.00, daily: 100.00 },
    auto_approve_under: 1.00,
    allowed_services: [],
    blocked_services: [],
  },
  account,
  approvalCallback: async (req) => {
    console.log(`  Auto-approving: $${req.amount.toFixed(4)} for ${req.service}`);
    return true;
  },
  onPayment: (record) => {
    console.log(`  Payment: $${record.amount.toFixed(4)} to ${record.service} [${record.status}]`);
  },
});
await initialize();

try {
  const res = await payFetch('https://mpp.dev/api/ping/paid');
  console.log(`  Response status: ${res.status}`);
  const body = await res.text();
  console.log(`  Body: ${body.slice(0, 200)}`);
  console.log();

  const { total, count } = logger.getTotal();
  console.log(`=== Done! ${count} payment(s), $${total.toFixed(4)} total ===`);
} catch (err) {
  console.error(`  Test failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
