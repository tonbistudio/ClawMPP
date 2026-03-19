import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import type { Account } from 'viem';
import * as keychain from './keychain.js';
import { loadConfig } from '../config/loader.js';

export class WalletManager {
  private account: Account | null = null;

  /**
   * Initialize the wallet from config, env var, or keychain (in that priority order).
   */
  async initialize(): Promise<Account> {
    const config = await loadConfig();

    // 1. Config address -> keychain lookup
    if (config.tempo?.address) {
      const key = await keychain.getKey(config.tempo.address);
      if (key) {
        this.account = privateKeyToAccount(key as `0x${string}`);
        return this.account;
      }
    }

    // 2. Env var
    const envKey = process.env.CLAWMPP_PRIVATE_KEY;
    if (envKey) {
      this.account = privateKeyToAccount(envKey as `0x${string}`);
      return this.account;
    }

    // 3. First account in keychain
    const accounts = await keychain.listAccounts();
    if (accounts.length > 0) {
      const key = await keychain.getKey(accounts[0].address);
      if (key) {
        this.account = privateKeyToAccount(key as `0x${string}`);
        return this.account;
      }
    }

    throw new Error(
      'No wallet configured. Run `clawmpp wallet create` or set CLAWMPP_PRIVATE_KEY env var.',
    );
  }

  /**
   * Create a new wallet and store in the keychain.
   */
  async createWallet(): Promise<{ address: string; privateKey: string }> {
    const privateKey = generatePrivateKey();
    const account = privateKeyToAccount(privateKey);
    await keychain.storeKey(account.address, privateKey);
    this.account = account;
    return { address: account.address, privateKey };
  }

  /**
   * Import an existing private key into the keychain.
   */
  async importWallet(privateKey: string): Promise<{ address: string }> {
    const hex = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
    const account = privateKeyToAccount(hex as `0x${string}`);
    await keychain.storeKey(account.address, hex);
    this.account = account;
    return { address: account.address };
  }

  getAccount(): Account {
    if (!this.account) throw new Error('Wallet not initialized. Call initialize() first.');
    return this.account;
  }

  getAddress(): string {
    return this.getAccount().address;
  }

  /**
   * List all stored wallet addresses.
   */
  async listWallets(): Promise<Array<{ address: string }>> {
    return keychain.listAccounts();
  }

  /**
   * Remove a wallet from the keychain.
   */
  async removeWallet(address: string): Promise<boolean> {
    if (this.account?.address.toLowerCase() === address.toLowerCase()) {
      this.account = null;
    }
    return keychain.removeKey(address);
  }
}
