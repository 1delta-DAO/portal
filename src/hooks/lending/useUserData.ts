import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../../sdk/http'
import { fetchUserDataViaRpc } from './fetchUserDataRpc'
import { USER_POSITIONS_RPC } from '../../config/flags'
import type {
  RawLenderUserDataEntry,
  LenderUserDataEntry,
  UserAprData,
  UserBalanceData,
  UserDataResult,
  UserDataSummary,
} from '../../sdk/lending-helper/userPositionTypes'

// ============================================================================
// Transform
// ============================================================================

const ZERO_BALANCE_DATA: UserBalanceData = {
  collateral: 0,
  collateralAllActive: 0,
  deposits: 0,
  debt: 0,
  nav: 0,
  deposits24h: 0,
  debt24h: 0,
  nav24h: 0,
}

const ZERO_APR_DATA: UserAprData = {
  apr: 0,
  borrowApr: 0,
  depositApr: 0,
  rewards: {},
  rewardApr: 0,
  rewardDepositApr: 0,
  rewardBorrowApr: 0,
  intrinsicApr: 0,
  intrinsicDepositApr: 0,
  intrinsicBorrowApr: 0,
}

function transformUserDataEntry(raw: RawLenderUserDataEntry): LenderUserDataEntry {
  // The server's `health` is the OPENING-side ratio (collateral at LTV), which
  // sits at 1.00 on a max-borrowed Kamino position that the venue itself shows
  // at 1.06. `liquidationHealth` is the venue's number and the one that decides
  // liquidation — the same preference `/v1/data/earn` positions already apply.
  const subs = (raw.data ?? []).map((s) =>
    s.liquidationHealth != null ? { ...s, health: s.liquidationHealth } : s
  )

  // Use top-level if provided, otherwise derive from first sub-account
  const balanceData = raw.balanceData ?? (subs.length > 0 ? subs[0].balanceData : ZERO_BALANCE_DATA)
  const aprData = raw.aprData ?? (subs.length > 0 ? subs[0].aprData : ZERO_APR_DATA)
  const healthFactor = raw.healthFactor !== undefined ? raw.healthFactor : (subs[0]?.health ?? null)
  const leverage =
    raw.leverage ??
    (balanceData.deposits > 0 && balanceData.nav > 0 ? balanceData.deposits / balanceData.nav : 0)

  return {
    account: raw.account,
    chainId: raw.chainId,
    lender: raw.lender,
    balanceData,
    aprData,
    healthFactor,
    leverage,
    lenderInfo: raw.lenderInfo,
    data: subs,
  }
}

// ============================================================================
// Endpoint
// ============================================================================

const endpointUserData = '/v1/data/lending/user-positions'

// Global override lives in config/flags.ts (VITE_USER_POSITIONS_RPC); the
// per-chain lists below apply either way.
const USE_RPC_FETCH = USER_POSITIONS_RPC

// Per-chain override: these chains always fetch user positions locally via RPC,
// regardless of USE_RPC_FETCH. Used for chains the API does not (yet) serve well.
//   1329 = SEI Network, 1868 = SONEIUM, 1672 = Pharos, 4663 = Robinhood Chain
const FORCE_RPC_FETCH_CHAINS = new Set<string>(['1329', '1868', '1672', '4663'])

// Chains that must keep using the API even when USE_RPC_FETCH is on — an
// escape hatch for chains whose public RPCs can't serve the multicall — and
// Solana, which the prepare → eth_call → parse flow cannot read at all.
const FORCE_API_FETCH_CHAINS = new Set<string>(['solana'])

/** Whether to fetch user positions via RPC (vs the API) for a given chain. */
function shouldUseRpcFetch(chainId: string): boolean {
  if (FORCE_API_FETCH_CHAINS.has(chainId)) return false
  return USE_RPC_FETCH || FORCE_RPC_FETCH_CHAINS.has(chainId)
}

// ============================================================================
// Hook
// ============================================================================

/**
 * useUserData
 * Fetches user lending positions from the /lending/user-positions endpoint.
 *
 * Accepts either a single `chainId` or a `chainIds` list — the endpoint takes
 * a `chains` CSV natively and tags every entry with its `chainId`, so a
 * multi-chain read is one request. Consumers rendering a mixed-chain list must
 * act on `entry.chainId`, never on the tab's selection, or they will build
 * transactions against the wrong chain.
 */
export function useUserData(params: {
  chainId?: string
  chainIds?: string[]
  account?: string
  enabled?: boolean
  lenders?: string[]
}) {
  const { account, lenders } = params
  const chainIds = params.chainIds?.length
    ? params.chainIds
    : params.chainId
      ? [params.chainId]
      : []
  // Sorted so a reordered selection hits the same cache entry.
  const chainsKey = [...chainIds].sort().join(',')
  const enabled = (params.enabled ?? true) && !!account && chainIds.length > 0

  const lendersKey = lenders && lenders.length > 0 ? [...lenders].sort().join(',') : ''

  const { data, isLoading, isFetching, error, refetch } = useQuery<UserDataResult>({
    queryKey: ['userData', chainsKey, account, lendersKey],
    enabled,
    queryFn: async () => {
      // If any selected chain needs the RPC path, the whole selection goes
      // through it. Splitting the read would mean merging two server-computed
      // summaries — summing balances and re-deriving weighted APRs by hand —
      // whereas the prepare endpoint happily takes every chain at once and
      // returns one coherent summary.
      if (chainIds.some(shouldUseRpcFetch)) {
        const result = await fetchUserDataViaRpc(chainIds, account!, lenders)
        return {
          raw: result.data.map(transformUserDataEntry),
          summary: result.summary,
        }
      }

      const data = await apiFetch<{
        items: RawLenderUserDataEntry[]
        summary: UserDataSummary
      }>(endpointUserData, {
        params: { chains: chainsKey, account, lenders: lendersKey },
      })
      return {
        raw: data.items.map(transformUserDataEntry),
        summary: data.summary,
      }
    },
    refetchInterval: 5 * 60 * 1000,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  })

  return {
    userData: data ?? { raw: undefined, summary: undefined },
    isUserDataLoading: isLoading,
    isUserDataFetching: isFetching,
    error,
    refetch,
  }
}

// ============================================================================
// Cross-VM merge
// ============================================================================

const sumOpt = (a?: number, b?: number) =>
  a == null && b == null ? undefined : (a ?? 0) + (b ?? 0)

/** Weighted mean that stays finite when both weights are zero. */
const wavg = (x: number, wx: number, y: number, wy: number) =>
  wx + wy !== 0 ? (x * wx + y * wy) / (wx + wy) : 0

/**
 * Combine two summaries read for DIFFERENT accounts on disjoint chain sets —
 * the EVM wallet's and the Solana wallet's, on a tab whose selection mixes
 * VMs. Balances add; each APR is re-weighted by the base it is quoted on (net
 * APRs by NAV, deposit-side by deposits, borrow-side by debt), which is how the
 * server derives them for a single account.
 */
function mergeSummaries(a: UserDataSummary, b: UserDataSummary): UserDataSummary {
  const ab = a.balanceData
  const bb = b.balanceData
  const balanceData: UserBalanceData = {
    collateral: ab.collateral + bb.collateral,
    collateralAllActive: ab.collateralAllActive + bb.collateralAllActive,
    borrowDiscountedCollateral: sumOpt(
      ab.borrowDiscountedCollateral,
      bb.borrowDiscountedCollateral
    ),
    borrowDiscountedCollateralAllActive: sumOpt(
      ab.borrowDiscountedCollateralAllActive,
      bb.borrowDiscountedCollateralAllActive
    ),
    deposits: ab.deposits + bb.deposits,
    debt: ab.debt + bb.debt,
    adjustedDebt: sumOpt(ab.adjustedDebt, bb.adjustedDebt),
    nav: ab.nav + bb.nav,
    deposits24h: ab.deposits24h + bb.deposits24h,
    debt24h: ab.debt24h + bb.debt24h,
    nav24h: ab.nav24h + bb.nav24h,
  }
  const x = a.aprData
  const y = b.aprData
  const byNav = (k: 'apr' | 'rewardApr' | 'intrinsicApr') => wavg(x[k], ab.nav, y[k], bb.nav)
  const byDep = (k: 'depositApr' | 'rewardDepositApr' | 'intrinsicDepositApr') =>
    wavg(x[k], ab.deposits, y[k], bb.deposits)
  const byDebt = (k: 'borrowApr' | 'rewardBorrowApr' | 'intrinsicBorrowApr') =>
    wavg(x[k], ab.debt, y[k], bb.debt)
  return {
    balanceData,
    aprData: {
      apr: byNav('apr'),
      rewardApr: byNav('rewardApr'),
      intrinsicApr: byNav('intrinsicApr'),
      depositApr: byDep('depositApr'),
      rewardDepositApr: byDep('rewardDepositApr'),
      intrinsicDepositApr: byDep('intrinsicDepositApr'),
      borrowApr: byDebt('borrowApr'),
      rewardBorrowApr: byDebt('rewardBorrowApr'),
      intrinsicBorrowApr: byDebt('intrinsicBorrowApr'),
      rewards: { ...x.rewards, ...y.rewards },
    },
    overallLeverage: balanceData.nav > 0 ? balanceData.deposits / balanceData.nav : 0,
    activeLenders: a.activeLenders + b.activeLenders,
    activeChains: a.activeChains + b.activeChains,
    chains: [...a.chains, ...b.chains],
  }
}

/** Merge two `useUserData` results for disjoint chain sets (see `mergeSummaries`). */
export function mergeUserData(a: UserDataResult, b: UserDataResult): UserDataResult {
  if (!b.raw && !b.summary) return a
  if (!a.raw && !a.summary) return b
  return {
    raw: [...(a.raw ?? []), ...(b.raw ?? [])],
    summary:
      a.summary && b.summary ? mergeSummaries(a.summary, b.summary) : (a.summary ?? b.summary),
  }
}
