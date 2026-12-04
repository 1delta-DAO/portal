import type { ConfigMarketItem, PoolConfig, PoolConfigGroup, PoolDataItem } from './marketTypes'

/**
 * The config groups to show for a lender: the `/pools/by-config` answer when it
 * has one, else groups DERIVED from the markets already loaded.
 *
 * A lender without e-modes still has a config — the one every market sits in —
 * so an empty by-config answer next to a non-empty market list is never "this
 * lender has no config". It happens two ways:
 *
 * - the lender genuinely publishes no config rows;
 * - the origin drops a WHOLE config whose score exceeds the risk ceiling, and a
 *   pool's single config is scored by its worst asset. Save's Main pool lists
 *   Lido stSOL (score 6, defunct) as collateral, so at the default ceiling of 5
 *   its only config vanished while all 81 of its other markets stayed visible
 *   in the Default view.
 *
 * Deriving from the visible markets keeps the Config view showing exactly what
 * the Default view shows. `undefined` (still loading / disabled) passes through.
 */
export function withDerivedConfigGroups(
  fetched: PoolConfigGroup[] | undefined,
  pools: PoolDataItem[] | undefined,
  lenderKey: string,
  chainId: string
): PoolConfigGroup[] | undefined {
  if (!fetched || fetched.length > 0 || !pools?.length) return fetched
  return deriveConfigGroupsFromPools(pools, lenderKey, chainId)
}

const DEFAULT_CONFIG_ID = '0'

/**
 * One group per config id found in the markets' own `config` maps. A market
 * with no config entry at all joins the default group (`'0'`) on its flags, so
 * a lender with no configs anywhere reads as one default config.
 */
export function deriveConfigGroupsFromPools(
  pools: PoolDataItem[],
  lenderKey: string,
  chainId: string
): PoolConfigGroup[] {
  const groups = new Map<string, PoolConfigGroup>()
  const scores = new Map<string, number[]>()

  const groupFor = (configId: string, cfg?: PoolConfig) => {
    let g = groups.get(configId)
    if (!g) {
      g = {
        lenderKey,
        chainId,
        configId,
        label: cfg?.label ?? 'Disabled',
        category: String(cfg?.category ?? configId),
        collaterals: [],
        borrowables: [],
        configRiskScore: null,
        configRiskLabel: null,
      }
      groups.set(configId, g)
      scores.set(configId, [])
    }
    return g
  }

  for (const pool of pools) {
    const entries = Object.entries(pool.config ?? {})
    if (entries.length === 0) {
      const g = groupFor(DEFAULT_CONFIG_ID)
      if (pool.collateralActive) g.collaterals!.push(toConfigItem(pool))
      if (pool.borrowingEnabled) g.borrowables!.push(toConfigItem(pool))
      if (pool.risk) scores.get(DEFAULT_CONFIG_ID)!.push(pool.risk.score)
      continue
    }
    for (const [configId, cfg] of entries) {
      const isCollateral =
        !cfg.collateralDisabled && cfg.collateralFactor > 0 && cfg.borrowCollateralFactor > 0
      const isBorrowable = !cfg.debtDisabled && pool.borrowingEnabled
      if (!isCollateral && !isBorrowable) continue
      const g = groupFor(configId, cfg)
      if (isCollateral) g.collaterals!.push(toConfigItem(pool, cfg))
      if (isBorrowable) g.borrowables!.push(toConfigItem(pool, cfg))
      if (pool.risk) scores.get(configId)!.push(pool.risk.score)
    }
  }

  for (const [configId, g] of groups) {
    const s = scores.get(configId)!
    if (s.length > 0) g.configRiskScore = Math.max(...s)
  }

  return [...groups.values()].sort((a, b) => Number(a.configId) - Number(b.configId))
}

function toConfigItem(pool: PoolDataItem, cfg?: PoolConfig): ConfigMarketItem {
  return {
    marketUid: pool.marketUid,
    depositRate: pool.depositRate,
    borrowFactor: cfg?.borrowFactor ?? 1,
    totalDebtUsd: pool.totalDebtUSD,
    intrinsicYield: pool.intrinsicYield,
    underlyingInfo: {
      asset: { ...pool.asset, intrinsicYield: pool.intrinsicYield },
      prices: null,
      tokenRisk: null,
      oraclePrice:
        pool.oraclePrice != null && pool.oraclePriceUSD != null
          ? { oraclePrice: pool.oraclePrice, oraclePriceUsd: pool.oraclePriceUSD }
          : null,
    },
    collateralFactor: cfg?.collateralFactor ?? 0,
    stableBorrowRate: pool.stableBorrowRate,
    totalDepositsUsd: pool.totalDepositsUSD,
    variableBorrowRate: pool.variableBorrowRate,
    borrowCollateralFactor: cfg?.borrowCollateralFactor ?? 0,
    totalLiquidity: pool.totalLiquidity,
    totalLiquidityUsd: pool.totalLiquidityUSD,
  }
}
