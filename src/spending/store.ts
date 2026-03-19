import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DATA_DIR = join(homedir(), '.openclaw', 'clawmpp');
const SPENDING_FILE = join(DATA_DIR, 'spending.json');

export interface DailySpending {
  date: string; // YYYY-MM-DD
  total: number;
  byService: Record<string, number>;
}

function today(): string {
  return new Date().toISOString().split('T')[0];
}

export async function loadDailySpending(): Promise<DailySpending> {
  const todayStr = today();
  try {
    const content = await readFile(SPENDING_FILE, 'utf-8');
    const data: DailySpending = JSON.parse(content);
    // Reset if it's a new day
    if (data.date === todayStr) return data;
    return { date: todayStr, total: 0, byService: {} };
  } catch {
    return { date: todayStr, total: 0, byService: {} };
  }
}

export async function saveDailySpending(spending: DailySpending): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(SPENDING_FILE, JSON.stringify(spending, null, 2), 'utf-8');
}
