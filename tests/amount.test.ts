import { describe, it, expect } from 'vitest';
import { smallestUnitToUsd, getTokenDecimals } from '../src/middleware/amount.js';

describe('smallestUnitToUsd', () => {
  it('converts 6-decimal stablecoin amount (default)', () => {
    expect(smallestUnitToUsd('1000000')).toBe(1.0);
    expect(smallestUnitToUsd('500000')).toBe(0.5);
    expect(smallestUnitToUsd('100')).toBe(0.0001);
  });

  it('handles zero and empty', () => {
    expect(smallestUnitToUsd('0')).toBe(0);
    expect(smallestUnitToUsd('')).toBe(0);
    expect(smallestUnitToUsd(undefined)).toBe(0);
  });

  it('returns 0 for invalid input', () => {
    expect(smallestUnitToUsd('abc')).toBe(0);
    expect(smallestUnitToUsd('-100')).toBe(0);
  });

  it('uses token address to look up decimals', () => {
    // DAI has 18 decimals
    const dai = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
    expect(smallestUnitToUsd('1000000000000000000', { tokenAddress: dai })).toBe(1.0);
  });

  it('falls back to default decimals for unknown tokens', () => {
    expect(smallestUnitToUsd('1000000', { tokenAddress: '0xdeadbeef' })).toBe(1.0);
  });

  it('explicit decimals override takes precedence', () => {
    expect(smallestUnitToUsd('100', { decimals: 2 })).toBe(1.0);
    expect(smallestUnitToUsd('1000000000000000000', { decimals: 18 })).toBe(1.0);
  });

  it('handles large amounts', () => {
    // $1,000.00 in 6-decimal stablecoin
    expect(smallestUnitToUsd('1000000000')).toBe(1000.0);
  });
});

describe('getTokenDecimals', () => {
  it('returns 6 for known stablecoins', () => {
    expect(getTokenDecimals('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')).toBe(6);
  });

  it('returns 18 for DAI', () => {
    expect(getTokenDecimals('0x6b175474e89094c44da98b954eedeac495271d0f')).toBe(18);
  });

  it('returns default 6 for unknown tokens', () => {
    expect(getTokenDecimals('0x0000000000000000000000000000000000000000')).toBe(6);
  });

  it('is case-insensitive', () => {
    expect(getTokenDecimals('0xA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48')).toBe(6);
  });
});
