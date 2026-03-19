/**
 * Keychain abstraction for secure wallet key storage.
 *
 * Uses system keychain (via keytar) when available,
 * falls back to AES-256-GCM encrypted file storage.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes, createCipheriv, createDecipheriv, pbkdf2Sync } from 'node:crypto';

const SERVICE_NAME = 'clawmpp';
const DATA_DIR = join(homedir(), '.openclaw', 'clawmpp');
const KEYFILE = join(DATA_DIR, 'wallet.enc');

// ---------- Backend interface ----------

interface KeychainBackend {
  store(address: string, privateKey: string): Promise<void>;
  get(address: string): Promise<string | null>;
  remove(address: string): Promise<boolean>;
  list(): Promise<Array<{ address: string }>>;
}

// ---------- Keytar backend ----------

class KeytarBackend implements KeychainBackend {
  constructor(private keytar: typeof import('keytar')) {}

  async store(address: string, privateKey: string): Promise<void> {
    await this.keytar.setPassword(SERVICE_NAME, address, privateKey);
  }

  async get(address: string): Promise<string | null> {
    return this.keytar.getPassword(SERVICE_NAME, address);
  }

  async remove(address: string): Promise<boolean> {
    return this.keytar.deletePassword(SERVICE_NAME, address);
  }

  async list(): Promise<Array<{ address: string }>> {
    const creds = await this.keytar.findCredentials(SERVICE_NAME);
    return creds.map(c => ({ address: c.account }));
  }
}

// ---------- Encrypted file backend ----------

interface EncryptedStore {
  salt: string;
  accounts: Record<string, { iv: string; tag: string; data: string }>;
}

class EncryptedFileBackend implements KeychainBackend {
  private passphrase: string;

  constructor(passphrase?: string) {
    // Use env var or a default derived from machine identity
    this.passphrase = passphrase
      ?? process.env.CLAWMPP_KEYSTORE_PASSWORD
      ?? `clawmpp-${homedir()}-${process.env.USER ?? process.env.USERNAME ?? 'default'}`;
  }

  private deriveKey(salt: Buffer): Buffer {
    return pbkdf2Sync(this.passphrase, salt, 100_000, 32, 'sha256');
  }

  private async loadStore(): Promise<{ store: EncryptedStore; salt: Buffer }> {
    try {
      const raw = await readFile(KEYFILE, 'utf-8');
      const store: EncryptedStore = JSON.parse(raw);
      return { store, salt: Buffer.from(store.salt, 'hex') };
    } catch {
      const salt = randomBytes(32);
      const store: EncryptedStore = { salt: salt.toString('hex'), accounts: {} };
      return { store, salt };
    }
  }

  private async saveStore(store: EncryptedStore): Promise<void> {
    await mkdir(DATA_DIR, { recursive: true });
    await writeFile(KEYFILE, JSON.stringify(store, null, 2), 'utf-8');
  }

  async store(address: string, privateKey: string): Promise<void> {
    const { store, salt } = await this.loadStore();
    const key = this.deriveKey(salt);
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(privateKey, 'utf-8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    store.accounts[address.toLowerCase()] = {
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      data: encrypted.toString('hex'),
    };
    await this.saveStore(store);
  }

  async get(address: string): Promise<string | null> {
    const { store, salt } = await this.loadStore();
    const entry = store.accounts[address.toLowerCase()];
    if (!entry) return null;

    const key = this.deriveKey(salt);
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(entry.iv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(entry.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.data, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf-8');
  }

  async remove(address: string): Promise<boolean> {
    const { store } = await this.loadStore();
    const key = address.toLowerCase();
    if (!(key in store.accounts)) return false;
    delete store.accounts[key];
    await this.saveStore(store);
    return true;
  }

  async list(): Promise<Array<{ address: string }>> {
    const { store } = await this.loadStore();
    return Object.keys(store.accounts).map(address => ({ address }));
  }
}

// ---------- Backend selection ----------

let cachedBackend: KeychainBackend | null = null;

async function getBackend(): Promise<KeychainBackend> {
  if (cachedBackend) return cachedBackend;

  try {
    const keytar = await import('keytar');
    cachedBackend = new KeytarBackend(keytar.default ?? keytar);
    return cachedBackend;
  } catch {
    cachedBackend = new EncryptedFileBackend();
    return cachedBackend;
  }
}

// ---------- Public API ----------

export async function storeKey(address: string, privateKey: string): Promise<void> {
  const backend = await getBackend();
  await backend.store(address, privateKey);
}

export async function getKey(address: string): Promise<string | null> {
  const backend = await getBackend();
  return backend.get(address);
}

export async function removeKey(address: string): Promise<boolean> {
  const backend = await getBackend();
  return backend.remove(address);
}

export async function listAccounts(): Promise<Array<{ address: string }>> {
  const backend = await getBackend();
  return backend.list();
}

export async function getBackendName(): Promise<string> {
  const backend = await getBackend();
  return backend instanceof KeytarBackend ? 'system-keychain' : 'encrypted-file';
}
