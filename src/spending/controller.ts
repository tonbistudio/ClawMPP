import type { ClawMPPConfig, ApprovalCallback, SpendingSummary } from '../types.js';
import { loadDailySpending, saveDailySpending } from './store.js';

export class SpendingController {
  private sessionTotal = 0;
  private sessionCount = 0;
  private sessionByService: Record<string, { total: number; count: number }> = {};
  private sessionStartTime = new Date();
  private dailyTotal = 0;
  private dailyByService: Record<string, number> = {};
  private config: ClawMPPConfig;
  private approvalCallback: ApprovalCallback;

  constructor(config: ClawMPPConfig, approvalCallback: ApprovalCallback) {
    this.config = config;
    this.approvalCallback = approvalCallback;
  }

  /** Load persisted daily spending totals. */
  async initialize(): Promise<void> {
    const daily = await loadDailySpending();
    this.dailyTotal = daily.total;
    this.dailyByService = daily.byService;
  }

  /**
   * Check if a payment is within limits and get approval if needed.
   * Returns the denial reason string, or null if approved.
   */
  async checkAndApprove(
    service: string,
    amount: number,
    url: string,
    description?: string,
  ): Promise<{ approved: boolean; reason?: string }> {
    // Hard limit: per-call
    if (amount > this.config.limits.per_call) {
      return {
        approved: false,
        reason: `exceeds per-call limit ($${amount.toFixed(4)} > $${this.config.limits.per_call})`,
      };
    }

    // Hard limit: daily
    if (this.dailyTotal + amount >= this.config.limits.daily) {
      return {
        approved: false,
        reason: `would exceed daily limit ($${(this.dailyTotal + amount).toFixed(2)} > $${this.config.limits.daily})`,
      };
    }

    // Hard limit: session
    if (this.sessionTotal + amount >= this.config.limits.per_session) {
      return {
        approved: false,
        reason: `would exceed session limit ($${(this.sessionTotal + amount).toFixed(2)} > $${this.config.limits.per_session})`,
      };
    }

    // Service whitelist
    if (this.config.allowed_services.length > 0 && !this.config.allowed_services.includes(service)) {
      return { approved: false, reason: `service "${service}" not in allowed list` };
    }

    // Service blacklist
    if (this.config.blocked_services.includes(service)) {
      return { approved: false, reason: `service "${service}" is blocked` };
    }

    // Auto-approve under threshold
    if (amount <= this.config.auto_approve_under) {
      return { approved: true };
    }

    // Ask for explicit approval
    const userApproved = await this.approvalCallback({
      service,
      amount,
      currency: 'USD',
      url,
      description,
    });

    return userApproved
      ? { approved: true }
      : { approved: false, reason: 'user declined' };
  }

  /** Record a completed payment. */
  async recordSpend(service: string, amount: number): Promise<void> {
    // Session totals
    this.sessionTotal += amount;
    this.sessionCount += 1;
    if (!this.sessionByService[service]) {
      this.sessionByService[service] = { total: 0, count: 0 };
    }
    this.sessionByService[service].total += amount;
    this.sessionByService[service].count += 1;

    // Daily totals
    this.dailyTotal += amount;
    this.dailyByService[service] = (this.dailyByService[service] ?? 0) + amount;

    // Persist daily
    await saveDailySpending({
      date: new Date().toISOString().split('T')[0],
      total: this.dailyTotal,
      byService: this.dailyByService,
    });
  }

  getSummary(): SpendingSummary {
    return {
      session: {
        total: this.sessionTotal,
        count: this.sessionCount,
        byService: { ...this.sessionByService },
        startTime: this.sessionStartTime.toISOString(),
        durationMs: Date.now() - this.sessionStartTime.getTime(),
      },
      daily: {
        total: this.dailyTotal,
        date: new Date().toISOString().split('T')[0],
      },
      remaining: {
        perCall: this.config.limits.per_call,
        session: Math.max(0, this.config.limits.per_session - this.sessionTotal),
        daily: Math.max(0, this.config.limits.daily - this.dailyTotal),
      },
    };
  }
}
