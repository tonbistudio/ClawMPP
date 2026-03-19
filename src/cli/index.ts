#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import { WalletManager } from '../wallet/manager.js';
import { getBackendName } from '../wallet/keychain.js';
import { loadConfig, setConfigValue, saveConfig } from '../config/loader.js';
import { SpendingController } from '../spending/controller.js';
import { createPaymentFetch } from '../middleware/payment.js';

const program = new Command();

program
  .name('clawmpp')
  .description('Machine Payments Protocol integration for OpenClaw')
  .version('0.1.0');

// ───── wallet commands ─────

const wallet = program.command('wallet').description('Manage MPP wallet');

wallet
  .command('create')
  .description('Create a new Tempo wallet and store in keychain')
  .action(async () => {
    const mgr = new WalletManager();
    const { address, privateKey } = await mgr.createWallet();
    const backend = await getBackendName();

    console.log(chalk.green('Wallet created successfully!'));
    console.log(`  Address:  ${chalk.cyan(address)}`);
    console.log(`  Storage:  ${backend}`);
    console.log();
    console.log(chalk.yellow('IMPORTANT: Back up your private key securely:'));
    console.log(`  ${privateKey}`);
    console.log();
    console.log('To configure ClawMPP to use this wallet:');
    console.log(chalk.dim(`  clawmpp config set tempo.address ${address}`));
  });

wallet
  .command('import')
  .description('Import an existing private key')
  .argument('<private-key>', 'Hex-encoded private key (0x...)')
  .action(async (privateKey: string) => {
    const mgr = new WalletManager();
    const { address } = await mgr.importWallet(privateKey);
    console.log(chalk.green('Wallet imported successfully!'));
    console.log(`  Address: ${chalk.cyan(address)}`);
  });

wallet
  .command('list')
  .description('List stored wallet addresses')
  .action(async () => {
    const mgr = new WalletManager();
    const wallets = await mgr.listWallets();
    const backend = await getBackendName();

    if (wallets.length === 0) {
      console.log('No wallets stored. Run `clawmpp wallet create` to create one.');
      return;
    }

    console.log(`Stored wallets (${backend}):`);
    for (const w of wallets) {
      console.log(`  ${chalk.cyan(w.address)}`);
    }
  });

wallet
  .command('remove')
  .description('Remove a wallet from the keychain')
  .argument('<address>', 'Wallet address to remove')
  .action(async (address: string) => {
    const mgr = new WalletManager();
    const removed = await mgr.removeWallet(address);
    if (removed) {
      console.log(chalk.green(`Removed wallet ${address}`));
    } else {
      console.log(chalk.red(`Wallet ${address} not found`));
    }
  });

// ───── config commands ─────

const configCmd = program.command('config').description('Manage ClawMPP configuration');

configCmd
  .command('set')
  .description('Set a configuration value')
  .argument('<key>', 'Config key (e.g., limits.daily, auto_approve_under)')
  .argument('<value>', 'Value to set')
  .action(async (key: string, value: string) => {
    // Parse value: booleans, numbers, or string
    let parsed: unknown = value;
    if (value === 'true') parsed = true;
    else if (value === 'false') parsed = false;
    else if (!Number.isNaN(Number(value))) parsed = Number(value);

    await setConfigValue(key, parsed);
    console.log(chalk.green(`Set payments.${key} = ${JSON.stringify(parsed)}`));
  });

configCmd
  .command('show')
  .description('Show current payment configuration')
  .action(async () => {
    const config = await loadConfig();
    console.log(chalk.bold('ClawMPP Configuration:'));
    console.log(JSON.stringify(config, null, 2));
  });

// ───── setup command ─────

program
  .command('setup')
  .description('Quick setup: create wallet and enable payments')
  .option('--testnet', 'Use Tempo testnet (default)', true)
  .action(async (opts) => {
    console.log(chalk.bold('ClawMPP Setup\n'));

    // 1. Create wallet
    console.log('Creating Tempo wallet...');
    const mgr = new WalletManager();
    const { address, privateKey } = await mgr.createWallet();
    const backend = await getBackendName();
    console.log(`  ${chalk.green('Created!')} ${chalk.cyan(address)} (${backend})`);

    // 2. Configure
    console.log('Configuring openclaw.json...');
    await saveConfig({
      enabled: true,
      tempo: { address, testnet: opts.testnet !== false },
      limits: { per_call: 1.00, per_session: 20.00, daily: 100.00 },
      auto_approve_under: 0.25,
      allowed_services: [],
      blocked_services: [],
    });
    console.log(`  ${chalk.green('Done!')}`);

    console.log();
    console.log(chalk.yellow('IMPORTANT: Back up your private key:'));
    console.log(`  ${privateKey}`);
    console.log();
    console.log(chalk.green('Setup complete!') + ' Next steps:');
    console.log('  1. Fund your wallet on Tempo testnet');
    console.log('  2. Run `clawmpp test` to verify payments work');
    console.log('  3. Start using MPP-enabled services!');
  });

// ───── status command ─────

program
  .command('status')
  .description('Show current spending summary')
  .action(async () => {
    const config = await loadConfig();
    const controller = new SpendingController(config, async () => false);
    await controller.initialize();
    const summary = controller.getSummary();

    console.log(chalk.bold('ClawMPP Status\n'));
    console.log(`  Payments: ${config.enabled ? chalk.green('enabled') : chalk.red('disabled')}`);
    if (config.tempo?.address) {
      console.log(`  Wallet:   ${chalk.cyan(config.tempo.address)}`);
      console.log(`  Network:  ${config.tempo?.testnet ? 'testnet' : 'mainnet'}`);
    }
    console.log();
    console.log(chalk.bold('Daily Spending:'));
    console.log(`  Total:     $${summary.daily.total.toFixed(2)} / $${config.limits.daily}`);
    console.log(`  Remaining: $${summary.remaining.daily.toFixed(2)}`);
    console.log();
    console.log(chalk.bold('Limits:'));
    console.log(`  Per call:  $${config.limits.per_call}`);
    console.log(`  Per session: $${config.limits.per_session}`);
    console.log(`  Daily:     $${config.limits.daily}`);
    console.log(`  Auto-approve under: $${config.auto_approve_under}`);
  });

// ───── test command ─────

program
  .command('test')
  .description('Make a test payment to verify setup')
  .action(async () => {
    const config = await loadConfig();

    if (!config.enabled) {
      console.log(chalk.red('Payments are disabled. Run `clawmpp setup` first.'));
      return;
    }

    console.log('Initializing wallet...');
    const mgr = new WalletManager();
    const account = await mgr.initialize();
    console.log(`  Wallet: ${chalk.cyan(account.address)}`);

    console.log('Creating payment-aware fetch...');
    const { fetch: payFetch, initialize, logger } = await createPaymentFetch({
      config,
      account,
      approvalCallback: async (req) => {
        console.log(chalk.yellow(`  Approval needed: $${req.amount.toFixed(4)} for ${req.service}`));
        return true; // Auto-approve in test mode
      },
      onPayment: (record) => {
        console.log(chalk.green(`  Payment: $${record.amount.toFixed(4)} to ${record.service} [${record.status}]`));
      },
    });
    await initialize();

    console.log('Making test request to mpp.dev...');
    try {
      const res = await payFetch('https://mpp.dev/api/ping/paid');
      console.log(`  Status: ${res.status}`);
      const body = await res.text();
      console.log(`  Response: ${body.slice(0, 200)}`);

      const { total, count } = logger.getTotal();
      console.log();
      console.log(chalk.green(`Test complete! ${count} payment(s), $${total.toFixed(4)} total.`));
    } catch (err) {
      console.log(chalk.red(`Test failed: ${err instanceof Error ? err.message : err}`));
    }
  });

// ───── export command ─────

program
  .command('export')
  .description('Export transaction log')
  .option('--format <format>', 'Output format: json or csv', 'json')
  .action(async (_opts) => {
    // This exports from the current session only. For historical logs,
    // read from ~/.openclaw/clawmpp/logs/*.jsonl
    console.log(chalk.dim('Note: CLI export shows current session only.'));
    console.log(chalk.dim('For historical logs, see: ~/.openclaw/clawmpp/logs/'));
  });

program.parse();
