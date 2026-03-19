/**
 * Converts MPP payment amounts from smallest-unit strings to USD floats.
 *
 * The challenge `request.amount` is a string in the token's smallest unit
 * (e.g., "1000000" = $1.00 for a 6-decimal stablecoin like USDC/PathUSD).
 */

/** Known token address → decimals mapping. */
const TOKEN_DECIMALS: Record<string, number> = {
  // PathUSD (Tempo default stablecoin)
  '0x20c0000000000000000000000000000000000001': 6,
  // USDC on various chains
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 6,
  // USDT
  '0xdac17f958d2ee523a2206206994597c13d831ec7': 6,
  // DAI (18 decimals)
  '0x6b175474e89094c44da98b954eedeac495271d0f': 18,
};

const DEFAULT_DECIMALS = 6;

export interface AmountConversionOptions {
  /** Token contract address — used to look up decimals. */
  tokenAddress?: string;
  /** Override decimals explicitly (takes precedence over token lookup). */
  decimals?: number;
}

/**
 * Convert a smallest-unit amount string to a USD float.
 *
 * @param amount - String amount in smallest unit (e.g. "1000000")
 * @param options - Optional token address or explicit decimals override
 * @returns USD amount as a float (e.g. 1.0)
 */
export function smallestUnitToUsd(
  amount: string | undefined,
  options: AmountConversionOptions = {},
): number {
  if (!amount) return 0;

  const raw = Number(amount);
  if (Number.isNaN(raw) || raw < 0) return 0;

  const decimals =
    options.decimals ??
    (options.tokenAddress
      ? TOKEN_DECIMALS[options.tokenAddress.toLowerCase()] ?? DEFAULT_DECIMALS
      : DEFAULT_DECIMALS);

  return raw / 10 ** decimals;
}

/**
 * Look up the number of decimals for a known token address.
 * Returns the default (6) if unknown.
 */
export function getTokenDecimals(tokenAddress: string): number {
  return TOKEN_DECIMALS[tokenAddress.toLowerCase()] ?? DEFAULT_DECIMALS;
}
