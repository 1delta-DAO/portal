import { describe, expect, it } from 'vitest'
import { deriveConfigGroupsFromPools, withDerivedConfigGroups } from './configGroups'
import type { PoolConfig, PoolConfigGroup, PoolDataItem } from './marketTypes'

const LENDER = 'SAVE_4UpD2fh7xH3VP9QQaXtsS1YY3bxzWhtfpks7FatyKvdY'

const cfg = (over: Partial<PoolConfig> = {}): PoolConfig => ({
  label: 'Disabled',
  category: 0,
  borrowFactor: 1,
  debtDisabled: false,
  collateralFactor: 0.8,
  collateralDisabled: false,
  borrowCollateralFactor: 0.75,
  ...over,
})

const pool = (symbol: string, over: Partial<PoolDataItem> = {}): PoolDataItem =>
  ({
    marketUid: `${LENDER}:solana:${symbol}`,
    asset: { symbol, address: symbol, chainId: 'solana', decimals: 6 },
    depositRate: 1,
    variableBorrowRate: 2,
    stableBorrowRate: 0,
    intrinsicYield: 0,
    totalDepositsUSD: 100,
    totalDebtUSD: 40,
    totalLiquidity: 60,
    totalLiquidityUSD: 60,
    borrowingEnabled: true,
    collateralActive: true,
    config: { '0': cfg() },
    risk: { score: 5, label: 'high', breakdown: [] },
    ...over,
  }) as PoolDataItem

describe('withDerivedConfigGroups', () => {
  it('keeps a non-empty by-config answer and passes loading through', () => {
    const fetched = [{ configId: '3' } as PoolConfigGroup]
    expect(withDerivedConfigGroups(fetched, [pool('USDC')], LENDER, 'solana')).toBe(fetched)
    expect(withDerivedConfigGroups(undefined, [pool('USDC')], LENDER, 'solana')).toBeUndefined()
  })

  it('stays empty when there are no markets either', () => {
    expect(withDerivedConfigGroups([], [], LENDER, 'solana')).toEqual([])
  })

  it('derives the default config when the origin returned none (Save Main)', () => {
    const groups = withDerivedConfigGroups(
      [],
      [pool('USDC'), pool('SOL', { borrowingEnabled: false })],
      LENDER,
      'solana'
    )!
    expect(groups).toHaveLength(1)
    const [g] = groups
    expect(g.configId).toBe('0')
    expect(g.collaterals!.map((c) => c.underlyingInfo.asset.symbol)).toEqual(['USDC', 'SOL'])
    expect(g.borrowables!.map((c) => c.underlyingInfo.asset.symbol)).toEqual(['USDC'])
    expect(g.collaterals![0].collateralFactor).toBe(0.8)
    expect(g.configRiskScore).toBe(5)
  })
})

describe('deriveConfigGroupsFromPools', () => {
  it('splits markets by their config entries', () => {
    const groups = deriveConfigGroupsFromPools(
      [
        pool('USDC', { config: { '0': cfg(), '1': cfg({ label: 'Stables', category: 1 }) } }),
        pool('SOL', { config: { '0': cfg({ collateralFactor: 0, borrowCollateralFactor: 0 }) } }),
      ],
      LENDER,
      'solana'
    )
    expect(groups.map((g) => [g.configId, g.label])).toEqual([
      ['0', 'Disabled'],
      ['1', 'Stables'],
    ])
    expect(groups[0].collaterals!.map((c) => c.underlyingInfo.asset.symbol)).toEqual(['USDC'])
    expect(groups[0].borrowables!.map((c) => c.underlyingInfo.asset.symbol)).toEqual([
      'USDC',
      'SOL',
    ])
  })

  it('puts markets with no config map into one default config', () => {
    const groups = deriveConfigGroupsFromPools(
      [pool('A', { config: {} }), pool('B', { config: {}, collateralActive: false })],
      LENDER,
      'solana'
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].configId).toBe('0')
    expect(groups[0].collaterals!.map((c) => c.underlyingInfo.asset.symbol)).toEqual(['A'])
    expect(groups[0].borrowables).toHaveLength(2)
  })
})
