import { describe, it, expect, beforeEach } from 'vitest';
import { TransactionLogger } from '../src/logging/logger.js';

describe('TransactionLogger', () => {
  let logger: TransactionLogger;

  beforeEach(() => {
    logger = new TransactionLogger();
  });

  it('logs a transaction with auto-generated id and timestamp', () => {
    const record = logger.log({
      service: 'api.anthropic.com',
      url: 'https://api.anthropic.com/v1/messages',
      amount: 0.50,
      currency: 'USD',
      method: 'tempo',
      intent: 'charge',
      txHash: '0xabc123',
      status: 'completed',
      challengeId: 'ch_001',
    });

    expect(record.id).toBeDefined();
    expect(record.timestamp).toBeDefined();
    expect(record.service).toBe('api.anthropic.com');
    expect(record.amount).toBe(0.50);
  });

  it('returns session log', () => {
    logger.log({ service: 'a.com', url: 'https://a.com', amount: 0.10, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '1' });
    logger.log({ service: 'b.com', url: 'https://b.com', amount: 0.20, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '2' });

    const log = logger.getSessionLog();
    expect(log).toHaveLength(2);
  });

  it('aggregates by service', () => {
    logger.log({ service: 'a.com', url: 'https://a.com/1', amount: 0.10, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '1' });
    logger.log({ service: 'a.com', url: 'https://a.com/2', amount: 0.30, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '2' });
    logger.log({ service: 'b.com', url: 'https://b.com', amount: 0.05, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '3' });

    const byService = logger.getByService();
    expect(byService['a.com'].total).toBeCloseTo(0.40);
    expect(byService['a.com'].count).toBe(2);
    expect(byService['b.com'].total).toBeCloseTo(0.05);
    expect(byService['b.com'].count).toBe(1);
  });

  it('excludes non-completed from aggregations', () => {
    logger.log({ service: 'a.com', url: 'https://a.com', amount: 1.00, currency: 'USD', method: 'tempo', intent: 'charge', status: 'denied', challengeId: '1' });
    logger.log({ service: 'a.com', url: 'https://a.com', amount: 0.50, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '2' });

    const { total, count } = logger.getTotal();
    expect(total).toBeCloseTo(0.50);
    expect(count).toBe(1);
  });

  it('exports as JSON', () => {
    logger.log({ service: 'a.com', url: 'https://a.com', amount: 0.10, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '1' });
    const json = logger.export('json');
    const parsed = JSON.parse(json);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].service).toBe('a.com');
  });

  it('exports as CSV', () => {
    logger.log({ service: 'a.com', url: 'https://a.com', amount: 0.10, currency: 'USD', method: 'tempo', intent: 'charge', status: 'completed', challengeId: '1' });
    const csv = logger.export('csv');
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2); // header + 1 row
    expect(lines[0]).toContain('id,timestamp,service');
  });
});
