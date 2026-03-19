import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { TransactionRecord } from '../types.js';

const LOG_DIR = join(homedir(), '.openclaw', 'clawmpp', 'logs');

export class TransactionLogger {
  private sessionLog: TransactionRecord[] = [];
  readonly sessionId = randomUUID();

  /** Log a transaction and persist to disk. */
  log(record: Omit<TransactionRecord, 'id' | 'timestamp'>): TransactionRecord {
    const full: TransactionRecord = {
      ...record,
      id: randomUUID(),
      timestamp: new Date().toISOString(),
    };
    this.sessionLog.push(full);
    this.persist(full).catch(() => {}); // fire and forget
    return full;
  }

  private async persist(record: TransactionRecord): Promise<void> {
    await mkdir(LOG_DIR, { recursive: true });
    const today = new Date().toISOString().split('T')[0];
    const logFile = join(LOG_DIR, `${today}.jsonl`);
    await appendFile(logFile, JSON.stringify(record) + '\n', 'utf-8');
  }

  getSessionLog(): TransactionRecord[] {
    return [...this.sessionLog];
  }

  getByService(): Record<string, { total: number; count: number }> {
    const byService: Record<string, { total: number; count: number }> = {};
    for (const record of this.sessionLog) {
      if (record.status !== 'completed') continue;
      if (!byService[record.service]) {
        byService[record.service] = { total: 0, count: 0 };
      }
      byService[record.service].total += record.amount;
      byService[record.service].count += 1;
    }
    return byService;
  }

  getTotal(): { total: number; count: number } {
    let total = 0;
    let count = 0;
    for (const record of this.sessionLog) {
      if (record.status !== 'completed') continue;
      total += record.amount;
      count += 1;
    }
    return { total, count };
  }

  /** Export session log as JSON or CSV. */
  export(format: 'json' | 'csv' = 'json'): string {
    if (format === 'csv') {
      const headers = 'id,timestamp,service,url,amount,currency,method,intent,txHash,status,challengeId';
      const rows = this.sessionLog.map(r =>
        [r.id, r.timestamp, r.service, r.url, r.amount, r.currency, r.method, r.intent, r.txHash ?? '', r.status, r.challengeId].join(','),
      );
      return [headers, ...rows].join('\n');
    }
    return JSON.stringify(this.sessionLog, null, 2);
  }
}
