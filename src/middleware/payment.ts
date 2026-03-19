/**
 * Payment middleware — wraps fetch to transparently handle MPP 402 flows.
 *
 * Uses the mppx SDK's `onChallenge` callback so the SDK handles the full
 * 402 → credential → retry flow automatically. Our hook checks spending
 * limits and logs transactions.
 */

import type { Account } from 'viem';
import type { ClawMPPConfig, ApprovalCallback, TransactionRecord } from '../types.js';
import { PaymentDeniedError, PaymentError } from '../types.js';
import { SpendingController } from '../spending/controller.js';
import { TransactionLogger } from '../logging/logger.js';
import { smallestUnitToUsd } from './amount.js';

export interface PaymentFetchResult {
  fetch: typeof globalThis.fetch;
  spendingController: SpendingController;
  logger: TransactionLogger;
  initialize: () => Promise<void>;
}

export interface CreatePaymentFetchOptions {
  config: ClawMPPConfig;
  account: Account;
  approvalCallback: ApprovalCallback;
  /** Called after each successful payment. */
  onPayment?: (record: TransactionRecord) => void;
  /** Called when a payment is denied. */
  onDenied?: (service: string, amount: number, reason: string) => void;
}

export async function createPaymentFetch(
  options: CreatePaymentFetchOptions,
): Promise<PaymentFetchResult> {
  const { config, account, approvalCallback, onPayment, onDenied } = options;

  const spendingController = new SpendingController(config, approvalCallback);
  const logger = new TransactionLogger();

  // Dynamically import mppx — the SDK may not be installed in all contexts
  const { Mppx, tempo } = await import('mppx/client');
  const { Receipt } = await import('mppx');

  // Per-request state, reset before each mppx.fetch call
  let lastChallenge: {
    amount: number;
    service: string;
    challengeId: string;
    intent: string;
    method: string;
    description?: string;
  } | null = null;

  const mppx = Mppx.create({
    polyfill: false,
    methods: [tempo({
      account,
      ...(config.tempo?.deposit ? { deposit: config.tempo.deposit } : {}),
      ...(config.tempo?.maxDeposit ? { maxDeposit: config.tempo.maxDeposit } : {}),
    })],
    onChallenge: async (challenge, { createCredential }) => {
      if (!config.enabled) return undefined;

      const amount = smallestUnitToUsd(
        challenge.request.amount as string | undefined,
        { tokenAddress: challenge.request.currency as string | undefined },
      );
      const service = challenge.realm;
      const description = challenge.description;

      // Check spending controls
      const { approved, reason } = await spendingController.checkAndApprove(
        service,
        amount,
        `https://${service}`,
        description,
      );

      if (!approved) {
        logger.log({
          service,
          url: `https://${service}`,
          amount,
          currency: 'USD',
          method: challenge.method as 'tempo' | 'stripe',
          intent: challenge.intent === 'session' ? 'session' : 'charge',
          status: 'denied',
          challengeId: challenge.id,
        });
        onDenied?.(service, amount, reason!);
        throw new PaymentDeniedError(service, amount, reason!);
      }

      // Store challenge info for post-response processing
      lastChallenge = {
        amount,
        service,
        challengeId: challenge.id,
        intent: challenge.intent,
        method: challenge.method,
        description,
      };

      return createCredential();
    },
  });

  async function paymentFetch(
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> {
    // Reset per-request state
    lastChallenge = null;

    let response: Response;
    try {
      response = await mppx.fetch(input, init);
    } catch (err) {
      // PaymentDeniedError from onChallenge propagates directly
      if (err instanceof PaymentDeniedError) throw err;
      // Wrap other payment errors
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      throw new PaymentError(new URL(url).hostname, err);
    }

    // If a payment was made, record it
    if (lastChallenge) {
      const { amount, service, challengeId, intent, method } = lastChallenge;

      // Extract receipt from successful response
      let txHash: string | undefined;
      try {
        const receipt = Receipt.fromResponse(response);
        txHash = receipt.reference;
      } catch {
        // Receipt extraction is best-effort
      }

      // Record the spend
      await spendingController.recordSpend(service, amount);

      const record = logger.log({
        service,
        url: typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
        amount,
        currency: 'USD',
        method: method as 'tempo' | 'stripe',
        intent: intent === 'session' ? 'session' : 'charge',
        txHash,
        status: response.ok ? 'completed' : 'failed',
        challengeId,
      });

      onPayment?.(record);
    }

    return response;
  }

  return {
    fetch: paymentFetch as typeof globalThis.fetch,
    spendingController,
    logger,
    initialize: () => spendingController.initialize(),
  };
}
