/**
 * ClawMPP — Machine Payments Protocol integration for OpenClaw.
 *
 * One wallet. Every AI service. No accounts, no API keys, no subscriptions.
 */

// Core middleware
export { createPaymentFetch, type CreatePaymentFetchOptions, type PaymentFetchResult } from './middleware/payment.js';

// Wallet management
export { WalletManager } from './wallet/manager.js';
export * as keychain from './wallet/keychain.js';

// Spending controls
export { SpendingController } from './spending/controller.js';

// Transaction logging
export { TransactionLogger } from './logging/logger.js';

// Configuration
export { loadConfig, saveConfig, setConfigValue } from './config/loader.js';
export { PaymentsConfigSchema, type PaymentsConfig } from './config/schema.js';

// Types
export type {
  ClawMPPConfig,
  TransactionRecord,
  SpendingSummary,
  ApprovalRequest,
  ApprovalCallback,
} from './types.js';
export { PaymentDeniedError, PaymentError } from './types.js';
