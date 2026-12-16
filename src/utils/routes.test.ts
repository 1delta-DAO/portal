import { describe, expect, it } from 'vitest'
import {
  buildPath,
  lenderToSlug,
  parseChainIds,
  resolveLenderSlug,
  sameVmSelection,
  slugToLender,
  TAB_MIXES_VMS,
} from './routes'

/**
 * The slug round-trip must be LOSSLESS. It silently was not: Sky/USDD market
 * keys embedded a Maker ilk that carries its own hyphen (`SKY_1_WBTC-A`), and
 * mapping both `_` and `-` onto `-` made `slugToLender` return `SKY_1_WBTC_A`
 * — a key no lender had, so the lending page fell back to whichever lender
 * sorted first and quietly showed the wrong protocol's markets.
 *
 * The real fix was upstream: lender keys now use `_` as their ONLY separator
 * (the ilk's `-` is re-spelled at construction), so the naive mapping is
 * correct again and `sky-1-wbtc-a` resolves properly. These tests pin the
 * invariant from this side.
 */
describe('lender slug round-trip', () => {
  const KEYS = [
    // plain brands
    'AAVE_V3',
    'MORPHO_BLUE',
    'COMPOUND_V3_USDC',
    'TERM_FINANCE',
    // per-market keys, numeric suffixes
    'RIVER_56_1',
    'EBISU_1_0',
    'LIQUITY_V2_1_0',
    // hex suffixes
    'FRANKENCOIN_1_194E0D684F1CC6D93843FEAD521F3D54A5879F4E',
    'INVERSE_63DF5E23DB45A2066508318F172BA45B9CD37035',
    // Maker ilks, in their canonical hyphen-free spelling
    'SKY_1_WBTC_A',
    'SKY_1_ETH_C',
    'SKY_1_WSTETH_B',
    'USDD_1_WBTC_A',
    'USDD_56_PSM_USDT_A',
  ]

  it.each(KEYS)('round-trips %s', (key) => {
    expect(slugToLender(lenderToSlug(key))).toBe(key)
  })

  it('every canonical key is hyphen-free, so the slug needs no escaping', () => {
    for (const key of KEYS) {
      expect(key).not.toContain('-')
      expect(lenderToSlug(key)).not.toContain('.')
    }
  })

  it('resolves the URL that regressed', () => {
    // The exact link from the bug report, now landing on the right lender.
    expect(slugToLender('sky-1-wbtc-a')).toBe('SKY_1_WBTC_A')
    expect(lenderToSlug('SKY_1_WBTC_A')).toBe('sky-1-wbtc-a')
  })

  it('leaves every hyphen-free key byte-identical (no URL breakage)', () => {
    expect(lenderToSlug('AAVE_V3')).toBe('aave-v3')
    expect(lenderToSlug('COMPOUND_V3_USDC')).toBe('compound-v3-usdc')
    expect(slugToLender('aave-v3')).toBe('AAVE_V3')
  })

  it('still round-trips a key that violates the invariant (safety net)', () => {
    // Defence in depth: if a hyphenated key ever reappears, it must resolve to
    // itself rather than silently collapse onto a different lender.
    expect(slugToLender(lenderToSlug('SKY_1_WBTC-A'))).toBe('SKY_1_WBTC-A')
  })
})

/**
 * The lender segment belongs to the single-lender tabs only. Earn / Unified /
 * Optimizer aggregate across lenders, so a lender in their URL is noise —
 * `/unified/43111/river-43111-5` used to leak out of the auto-select effect.
 */
describe('buildPath lender segment', () => {
  it('keeps the lender on Lending and Loop', () => {
    expect(buildPath('lending', '1', 'AAVE_V3')).toBe('/lending/1/aave-v3')
    expect(buildPath('trading', '1', 'AAVE_V3')).toBe('/loop/1/aave-v3')
  })

  it('drops the lender on every other tab', () => {
    expect(buildPath('unified', '43111', 'RIVER_43111_5')).toBe('/unified/43111')
    expect(buildPath('earn', ['1', '8453'], 'AAVE_V3')).toBe('/earn/1,8453')
    expect(buildPath('optimize', '1', 'AAVE_V3')).toBe('/optimize/1')
    expect(buildPath('swap', '1', 'AAVE_V3')).toBe('/swap/1')
  })

  it('still appends the query string when the lender is dropped', () => {
    expect(buildPath('unified', '1', 'AAVE_V3', { q: 'x' })).toBe('/unified/1?q=x')
  })
})

describe('chain selection across VMs', () => {
  it('parses solana next to numeric ids and drops anything else', () => {
    expect(parseChainIds('1,solana,all,8453')).toEqual(['1', 'solana', '8453'])
  })

  it('keeps one VM: the chain just added decides', () => {
    expect(sameVmSelection(['1', '8453'], ['1', '8453', 'solana'])).toEqual(['solana'])
    expect(sameVmSelection(['solana'], ['solana', '1'])).toEqual(['1'])
    expect(sameVmSelection(['1'], ['1', '8453'])).toEqual(['1', '8453'])
    expect(sameVmSelection(['1', '8453'], ['8453'])).toEqual(['8453'])
  })
})

describe('lender slugs with case-significant keys (Solana)', () => {
  const KEYS = [
    'AAVE_V3',
    'KAMINO_47TfyEG9SsdEnUm9cw5kY9BXngQGqu3LBoop9j5uTAv8',
    'JUPITER_LEND_main_7',
  ]

  it('resolves a lower-cased slug to the listed key, case intact', () => {
    for (const key of KEYS) expect(resolveLenderSlug(lenderToSlug(key), KEYS)).toBe(key)
  })

  it('falls back to the plain inverse when no key matches', () => {
    expect(resolveLenderSlug('aave-v3', [])).toBe('AAVE_V3')
  })
})

describe('tabs that mix VMs', () => {
  it('Unified and the Optimizer read per chain', () => {
    expect(TAB_MIXES_VMS.unified).toBe(true)
    expect(TAB_MIXES_VMS.optimize).toBe(true)
    expect(TAB_MIXES_VMS.earn).toBe(false)
  })
})
