/**
 * OpenClaw plugin adapter for ClawMPP.
 *
 * Registers payment-aware fetch, wallet tools, and spending commands
 * into the OpenClaw gateway plugin system.
 *
 * Usage in openclaw.json:
 *   {
 *     "plugins": {
 *       "entries": {
 *         "clawmpp": {
 *           "enabled": true,
 *           "config": { "tempo": { "address": "0x..." }, "limits": { ... } }
 *         }
 *       }
 *     }
 *   }
 */

import { WalletManager } from '../wallet/manager.js';
import { loadConfig } from '../config/loader.js';
import { createPaymentFetch } from '../middleware/payment.js';
import type { TransactionRecord } from '../types.js';

interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
}

interface OpenClawPluginApi {
  registerTool: (
    tool: {
      name: string;
      description: string;
      parameters?: Record<string, unknown>;
      execute: (id: string, params: Record<string, unknown>) => Promise<ToolResult>;
    },
    opts?: { optional?: boolean },
  ) => void;
  registerCommand: (cmd: {
    name: string;
    description: string;
    handler: (ctx: unknown) => { text: string };
  }) => void;
  registerService: (service: {
    id: string;
    start: () => Promise<void>;
    stop: () => Promise<void>;
  }) => void;
  registerHook: (
    event: string,
    handler: (...args: unknown[]) => Promise<unknown>,
    meta?: { name?: string; description?: string },
  ) => void;
  logger: {
    info: (message: string) => void;
    warn: (message: string) => void;
    error: (message: string) => void;
  };
  config: Record<string, unknown>;
}

function textResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }] };
}

export default function clawmpp(api: OpenClawPluginApi) {
  let paymentFetch: Awaited<ReturnType<typeof createPaymentFetch>> | null = null;
  let walletManager: WalletManager;

  // ─── Background service: initialize wallet and payment fetch ───

  api.registerService({
    id: 'clawmpp-payments',
    async start() {
      // Config comes from the plugin's config block in openclaw.json,
      // passed via api.config — never read from openclaw.json root.
      const pluginConfig = (api.config as Record<string, unknown>)?.plugins as Record<string, unknown> | undefined;
      const entries = pluginConfig?.entries as Record<string, unknown> | undefined;
      const clawmppEntry = entries?.clawmpp as Record<string, unknown> | undefined;
      const configOverride = clawmppEntry?.config as Record<string, unknown> | undefined;

      const config = await loadConfig(configOverride);
      if (!config.enabled) {
        api.logger.info('ClawMPP: payments disabled in config');
        return;
      }

      walletManager = new WalletManager();

      try {
        const account = await walletManager.initialize();
        api.logger.info(`ClawMPP: wallet loaded (${account.address})`);

        // Auto-approve everything within limits — the spending controller
        // enforces per-call, session, and daily caps.
        const approvalCallback = async () => true;

        paymentFetch = await createPaymentFetch({
          config,
          account,
          approvalCallback,
          onPayment: (record: TransactionRecord) => {
            api.logger.info(
              `[ClawMPP] $${record.amount.toFixed(4)} to ${record.service} [${record.status}]`,
            );
          },
          onDenied: (service, amount, reason) => {
            api.logger.warn(
              `[ClawMPP] Denied $${amount.toFixed(4)} to ${service}: ${reason}`,
            );
          },
        });
        await paymentFetch.initialize();
        api.logger.info('ClawMPP: payment middleware ready');
      } catch (err) {
        api.logger.error(`ClawMPP: failed to initialize — ${err}`);
      }
    },
    async stop() {
      api.logger.info('ClawMPP: stopped');
    },
  });

  // ─── Tools (for LLM to call) ───

  api.registerTool(
    {
      name: 'mpp_fetch',
      description:
        'Make an HTTP request with automatic MPP payment handling. Use this to call any service in the Tempo directory without needing an API key.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL to fetch' },
          method: { type: 'string', description: 'HTTP method', default: 'GET' },
          body: { type: 'string', description: 'Request body (for POST/PUT)' },
          headers: {
            type: 'object',
            description: 'Additional headers',
            additionalProperties: { type: 'string' },
          },
        },
        required: ['url'],
      },
      async execute(_id, params) {
        if (!paymentFetch) {
          return textResult('Error: ClawMPP not initialized. Check wallet configuration.');
        }

        const url = params.url as string;
        const method = (params.method as string) ?? 'GET';
        const body = params.body as string | undefined;
        const headers = params.headers as Record<string, string> | undefined;

        try {
          const res = await paymentFetch.fetch(url, { method, body, headers });
          const text = await res.text();
          return textResult(
            JSON.stringify({ status: res.status, body: text }, null, 2),
          );
        } catch (err) {
          return textResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
        }
      },
    },
    { optional: true },
  );

  api.registerTool(
    {
      name: 'mpp_spending',
      description:
        'Check current MPP spending summary — session and daily totals, remaining budget.',
      async execute() {
        if (!paymentFetch) return textResult('Error: ClawMPP not initialized.');
        return textResult(JSON.stringify(paymentFetch.spendingController.getSummary(), null, 2));
      },
    },
    { optional: true },
  );

  api.registerTool(
    {
      name: 'mpp_wallet',
      description: 'Get the active MPP wallet address.',
      async execute() {
        try {
          const account = walletManager.getAccount();
          return textResult(account.address);
        } catch {
          return textResult('Error: No wallet loaded.');
        }
      },
    },
    { optional: true },
  );

  // ─── Slash commands (auto-reply, no LLM) ───

  api.registerCommand({
    name: 'mppstatus',
    description: 'Show MPP spending summary and wallet info',
    handler() {
      if (!paymentFetch) return { text: 'ClawMPP not initialized.' };

      const summary = paymentFetch.spendingController.getSummary();
      const byService = paymentFetch.logger.getByService();

      let out = `Session: $${summary.session.total.toFixed(2)} (${summary.session.count} payments)\n`;
      out += `Daily:   $${summary.daily.total.toFixed(2)}\n`;
      out += `Budget remaining: $${summary.remaining.daily.toFixed(2)} daily, $${summary.remaining.session.toFixed(2)} session\n`;

      if (Object.keys(byService).length > 0) {
        out += '\nBy service:\n';
        for (const [svc, data] of Object.entries(byService)) {
          out += `  ${svc}: $${data.total.toFixed(2)} (${data.count} calls)\n`;
        }
      }

      try {
        const account = walletManager.getAccount();
        out += `\nWallet: ${account.address}`;
      } catch {
        // no wallet
      }

      return { text: out };
    },
  });
}
