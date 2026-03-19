import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import JSON5 from 'json5';
import { PaymentsConfigSchema, type PaymentsConfig } from './schema.js';

/** Standalone config lives in its own file, never in openclaw.json root. */
const CONFIG_DIR = join(homedir(), '.openclaw', 'clawmpp');
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

export function getConfigDir(): string {
  return CONFIG_DIR;
}

export function getConfigFile(): string {
  return CONFIG_FILE;
}

/**
 * Load ClawMPP config.
 *
 * @param override - Config object passed directly (e.g. from plugin api.config).
 *   When provided, file-based config is skipped entirely.
 */
export async function loadConfig(override?: Record<string, unknown>): Promise<PaymentsConfig> {
  if (override && Object.keys(override).length > 0) {
    return PaymentsConfigSchema.parse(override);
  }

  try {
    const content = await readFile(CONFIG_FILE, 'utf-8');
    return PaymentsConfigSchema.parse(JSON5.parse(content));
  } catch {
    return PaymentsConfigSchema.parse({});
  }
}

/** Save config to the standalone clawmpp config file. */
export async function saveConfig(config: Partial<PaymentsConfig>): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });

  let existing: Record<string, unknown> = {};
  try {
    const content = await readFile(CONFIG_FILE, 'utf-8');
    existing = JSON5.parse(content);
  } catch {
    // File doesn't exist yet
  }

  const merged = PaymentsConfigSchema.parse({ ...existing, ...config });
  await writeFile(CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf-8');
}

/** Set a single dotted config key (e.g. "limits.daily"). */
export async function setConfigValue(key: string, value: unknown): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });

  let existing: Record<string, unknown> = {};
  try {
    const content = await readFile(CONFIG_FILE, 'utf-8');
    existing = JSON5.parse(content);
  } catch {
    // File doesn't exist yet
  }

  // Support dotted keys: "limits.daily" -> existing.limits.daily
  const parts = key.split('.');
  let target: Record<string, unknown> = existing;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!target[parts[i]] || typeof target[parts[i]] !== 'object') {
      target[parts[i]] = {};
    }
    target = target[parts[i]] as Record<string, unknown>;
  }
  target[parts[parts.length - 1]] = value;

  // Validate and save
  PaymentsConfigSchema.parse(existing);
  await writeFile(CONFIG_FILE, JSON.stringify(existing, null, 2), 'utf-8');
}
