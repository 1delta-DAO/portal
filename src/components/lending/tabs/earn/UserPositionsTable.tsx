import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { RawCurrency } from '../../../../types/currency'
import type { LenderInfoMap } from '../../../../sdk/lending-helper/marketTypes'
import { buildPath } from '../../../../utils/routes'
import { useSendLendingTransaction } from '../../../../hooks/useSendLendingTransaction'
import type {
  UserDataResult,
  LenderUserDataEntry,
  UserSubAccount,
  UserPositionEntry,
} from '../../../../sdk/lending-helper/userPositionTypes'
import { useTokenListsMultiChain } from '../../../../hooks/useTokenLists'
import { abbreviateUsd } from '../../../../utils/format'
import { fetchCollateralToggle } from '../../../../sdk/lending-helper/fetchLendingAction'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { HealthBadge } from '../../../common/HealthBadge'
import { Logo } from '../../../common/Logo'
import { ChainBadgedLogo } from '../../../common/ChainBadgedLogo'
import { termLabel, loanRatePct, maturityDisplay } from '../../shared/brokeredLoans'
import { Spinner } from '../../../common/Loader'

interface UserLenderPositionsTableProps {
  account?: string
  /**
   * Chains the surrounding tab is browsing — used only to preload token
   * metadata. Rows act on their own `entry.chainId`, never on this list.
   */
  chainIds: string[]
  userData?: UserDataResult
  lenderInfoMap?: LenderInfoMap
  isLoading: boolean
  error: any
  refetch: () => void
  /**
   * Hide the internal "Your Lending Positions" title + Refresh row. Used when
   * an embedder (e.g. the Optimizer tab) already supplies its own section
   * header/chrome around this table.
   */
  hideHeader?: boolean
}

function formatUsd(v: number) {
  return v.toLocaleString(undefined, {
    maximumFractionDigits: v < 1000 ? 2 : 0,
  })
}

/** Extract actual position objects from the positions array (INIT has a leading number) */
function extractPositions(positions: (UserPositionEntry | number)[]): UserPositionEntry[] {
  return positions.filter((p): p is UserPositionEntry => typeof p === 'object' && p !== null)
}

/**
 * Small "open in lending tab" affordance — mirrors the per-market link in
 * {@link MarketsTable}. Deep-links to the lending dashboard scoped to this
 * lender on its chain.
 */
const OpenLenderLink: React.FC<{ chainId: string; lender: string; name: string }> = ({
  chainId,
  lender,
  name,
}) => {
  const navigate = useNavigate()
  return (
    <a
      className="shrink-0 text-base-content/30 hover:text-primary transition-colors cursor-pointer"
      title={`Open ${name} lending`}
      onClick={(e) => {
        e.stopPropagation()
        navigate(buildPath('lending', chainId, lender))
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M7 17L17 7" />
        <path d="M7 7h10v10" />
      </svg>
    </a>
  )
}

/** Filter active lender entries and sort by net worth */
function getActiveLenders(raw: LenderUserDataEntry[] | undefined): LenderUserDataEntry[] {
  if (!raw?.length) return []
  return raw
    .filter(
      (entry) =>
        entry.balanceData.nav !== 0 ||
        entry.data.some((sub) => extractPositions(sub.positions).length > 0)
    )
    .sort((a, b) => b.balanceData.nav - a.balanceData.nav)
}

type TaggedPosition = UserPositionEntry & { tag: 'collateral' | 'debt' }

/** Collect positions from a single sub-account with collateral/debt tags */
function collectSubAccountPositions(sub: UserSubAccount): TaggedPosition[] {
  const result: TaggedPosition[] = []
  for (const pos of extractPositions(sub.positions)) {
    // Per-loan brokered rows are a breakdown of the aggregate (same marketUid)
    // and get their own loan-list UI — keep them out of the generic table so
    // totals aren't double-counted.
    if (pos.term != null) continue
    if (Number(pos.deposits) > 0) {
      result.push({ ...pos, tag: 'collateral' })
    }
    // Brokered fixed-loan debt lives in the stable slot, flex/variable in `debt`;
    // sum both so the aggregate debt row renders for fixed-term markets too.
    if (Number(pos.debt) + Number(pos.debtStable) > 0) {
      result.push({ ...pos, tag: 'debt' })
    }
  }
  return result
}

/**
 * Map each market to its fixed-term (non-flex) loans in this sub-account. These
 * per-loan rows are filtered out of the generic table, so we surface their
 * existence as a "Fixed" pill on the matching debt line. (See BROKERED_MARKETS.md.)
 */
function fixedLoansByMarket(sub: UserSubAccount): Map<string, UserPositionEntry[]> {
  const map = new Map<string, UserPositionEntry[]>()
  for (const p of extractPositions(sub.positions)) {
    if (p.term && !p.term.isDynamic) {
      const arr = map.get(p.marketUid)
      if (arr) arr.push(p)
      else map.set(p.marketUid, [p])
    }
  }
  return map
}

// ---------------------------------------------------------------------------
// Collateral Toggle
// ---------------------------------------------------------------------------

export const CollateralToggle: React.FC<{
  marketUid: string
  enabled: boolean
  account: string
  chainId: string
}> = ({ marketUid, enabled, account, chainId }) => {
  const { send, sending, error, clearError } = useSendLendingTransaction({ chainId, account })
  const [localError, setLocalError] = useState<string | null>(null)

  const displayError = localError || error

  const handleToggle = async () => {
    if (sending) return
    setLocalError(null)
    clearError()

    const res = await fetchCollateralToggle({ marketUid, enabled: !enabled })
    if (!res.success || !res.data) {
      setLocalError(res.error ?? 'Failed to build collateral toggle tx')
      return
    }

    const { ok, error: txError } = await send(res.data)
    if (!ok) setLocalError(txError ?? 'Transaction failed')
  }

  return (
    <div className="inline-flex items-center gap-1 relative group">
      <input
        type="checkbox"
        className={`toggle toggle-xs ${enabled ? 'toggle-success' : ''}`}
        checked={enabled}
        disabled={sending}
        onChange={handleToggle}
      />
      {sending && <span className="loading loading-spinner loading-xs" />}
      {displayError && (
        <>
          {/* Error indicator icon */}
          <span className="text-error text-xs cursor-help">⚠</span>
          {/* Error popover */}
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 w-48">
            <div className="bg-error text-error-content text-[10px] px-2 py-1.5 rounded shadow-lg">
              {displayError}
            </div>
            {/* Arrow */}
            <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1">
              <div className="border-4 border-transparent border-t-error" />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Position badges
// ---------------------------------------------------------------------------

const PositionsList: React.FC<{
  positions: TaggedPosition[]
  tokens: Record<string, RawCurrency>
  account?: string
  chainId: string
  /** Fixed-term loans per market — marks the matching debt line as fixed-rate. */
  fixedLoans?: Map<string, UserPositionEntry[]>
}> = ({ positions, tokens, account, chainId, fixedLoans }) => {
  if (positions.length === 0) return null

  return (
    <div className="flex flex-col gap-1 min-w-0">
      {positions.map((pos) => {
        const addr = pos.underlying ?? pos.underlyingInfo?.asset?.address ?? ''
        const token = addr ? tokens[addr.toLowerCase()] : undefined
        const symbol = token?.symbol ?? ''
        const name = token?.name ?? ''
        const tooltip = name && name !== symbol ? `${name} (${symbol})` : symbol || addr
        const isDebt = pos.tag === 'debt'
        const native = isDebt
          ? Number(pos.debt || 0) + Number(pos.debtStable || 0)
          : Number(pos.deposits || 0)
        const usd = isDebt ? pos.debtUSD + pos.debtStableUSD : pos.depositsUSD
        const display = symbol || (addr ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : '??')
        const fixed = isDebt ? fixedLoans?.get(pos.marketUid) : undefined

        return (
          <div
            key={`${pos.marketUid}-${pos.tag}`}
            className="flex items-center gap-1.5 min-w-0 text-[11px] leading-tight"
            title={tooltip}
          >
            <span
              className={`shrink-0 px-1 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide ${
                isDebt ? 'bg-error/15 text-error' : 'bg-success/15 text-success'
              }`}
            >
              {isDebt ? 'Debt' : 'Coll'}
            </span>
            <Logo
              src={token?.logoURI}
              alt={symbol}
              fallbackText={symbol || addr}
              className="w-3.5 h-3.5 rounded-full object-contain token-logo shrink-0"
            />
            <span className="font-medium truncate min-w-0">{display}</span>
            <span
              className="ml-auto shrink-0 font-mono tabular-nums text-base-content/80"
              title={`${native.toLocaleString(undefined, { maximumFractionDigits: 6 })} ($${formatUsd(usd)})`}
            >
              {native >= 1 ? native.toFixed(2) : native.toFixed(4)}
            </span>
            <span className="shrink-0 font-mono tabular-nums text-base-content/50">
              ${abbreviateUsd(usd)}
            </span>
            {fixed &&
              fixed.length > 0 &&
              (() => {
                const single = fixed.length === 1 ? fixed[0] : null
                const rate = single ? loanRatePct(single) : null
                const label = single
                  ? `Fixed${rate != null ? ` ${rate.toFixed(2)}%` : ''}`
                  : `Fixed ×${fixed.length}`
                const tip = fixed
                  .map((l) => {
                    const r = loanRatePct(l)
                    const m = maturityDisplay(l)
                    return `${termLabel(l)}${r != null ? ` @ ${r.toFixed(2)}%` : ''}${
                      m.isFlex ? '' : m.isPast ? ' · matured' : ` · ${m.label} left`
                    }`
                  })
                  .join('\n')
                return (
                  <span
                    className="shrink-0 px-1 py-0.5 rounded text-[9px] font-semibold bg-warning/15 text-warning cursor-help whitespace-nowrap"
                    title={`Fixed-term loan${fixed.length > 1 ? 's' : ''}:\n${tip}`}
                  >
                    {label}
                  </span>
                )
              })()}
            {!isDebt && account && (
              <CollateralToggle
                marketUid={pos.marketUid}
                enabled={pos.collateralEnabled}
                account={account}
                chainId={chainId}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Mobile Card Components
// ---------------------------------------------------------------------------

const MobileSummaryCard: React.FC<{ summary: any }> = ({ summary }) => {
  const bd = summary.balanceData
  const ad = summary.aprData
  const totalApr = (ad?.apr ?? 0) + (ad?.intrinsicApr ?? 0)
  const iy = ad?.intrinsicApr ?? 0

  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="card bg-base-200 p-3">
        <div className="text-xs text-base-content/60">Net Worth</div>
        <div className="text-lg font-bold">{abbreviateUsd(bd?.nav ?? 0)}</div>
        {bd?.nav24h != null && bd.nav24h !== 0 && (
          <div className={`text-xs ${bd.nav - bd.nav24h >= 0 ? 'text-success' : 'text-error'}`}>
            {(((bd.nav - bd.nav24h) / bd.nav24h) * 100).toFixed(2)}% 24h
          </div>
        )}
      </div>
      <div className="card bg-base-200 p-3">
        <div className="text-xs text-base-content/60">Net APR</div>
        <div className="text-lg font-bold">
          {totalApr.toFixed(2)}%
          {iy > 0 && (
            <span
              className="badge badge-xs bg-success/15 text-success border-0 ml-1 cursor-help"
              title={`Base APR: ${(ad?.apr ?? 0).toFixed(2)}% + Intrinsic yield: ${iy.toFixed(2)}%`}
            >
              +{iy.toFixed(1)}%
            </span>
          )}
        </div>
      </div>
      <div className="card bg-base-200 p-3">
        <div className="text-xs text-base-content/60">Deposits</div>
        <div className="text-sm font-semibold">{abbreviateUsd(bd?.deposits ?? 0)}</div>
      </div>
      <div className="card bg-base-200 p-3">
        <div className="text-xs text-base-content/60">Debt</div>
        <div className="text-sm font-semibold">{abbreviateUsd(bd?.debt ?? 0)}</div>
      </div>
      {summary.overallLeverage > 1 && (
        <div className="card bg-base-200 p-3 col-span-2">
          <div className="text-xs text-base-content/60">Leverage</div>
          <div className="text-sm font-semibold">{summary.overallLeverage.toFixed(2)}x</div>
        </div>
      )}
    </div>
  )
}

const MobileSubAccountCard: React.FC<{
  sub: UserSubAccount
  idx: number
  tokens: Record<string, RawCurrency>
  account?: string
  chainId: string
}> = ({ sub, idx, tokens, account, chainId }) => {
  const positions = collectSubAccountPositions(sub)
  const bal = sub.balanceData

  return (
    <div className="card bg-base-200/50 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">Account #{idx + 1}</span>
        <HealthBadge health={sub.health} />
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <span className="text-base-content/60">NAV: </span>
          <span className="font-semibold">{abbreviateUsd(bal.nav)}</span>
        </div>
        <div>
          <span className="text-base-content/60">APR: </span>
          <span className="font-semibold">
            {(sub.aprData.apr + sub.aprData.intrinsicApr).toFixed(2)}%
          </span>
          {sub.aprData.intrinsicApr > 0 && (
            <span
              className="badge badge-xs bg-success/15 text-success border-0 ml-1 cursor-help"
              title={`Base APR: ${sub.aprData.apr.toFixed(2)}% + Intrinsic yield: ${sub.aprData.intrinsicApr.toFixed(2)}%`}
            >
              +{sub.aprData.intrinsicApr.toFixed(1)}%
            </span>
          )}
        </div>
        <div>
          <span className="text-base-content/60">Deposits: </span>
          <span className="font-semibold">{abbreviateUsd(bal.deposits)}</span>
        </div>
        <div>
          <span className="text-base-content/60">Debt: </span>
          <span className="font-semibold">{abbreviateUsd(bal.debt)}</span>
        </div>
      </div>
      {positions.length > 0 && (
        <div>
          <div className="text-xs text-base-content/60 mb-1">Positions:</div>
          <PositionsList
            positions={positions}
            tokens={tokens}
            account={account}
            chainId={chainId}
            fixedLoans={fixedLoansByMarket(sub)}
          />
        </div>
      )}
    </div>
  )
}

const MobileLenderCard: React.FC<{
  entry: LenderUserDataEntry
  tokens: Record<string, RawCurrency>
  account?: string
  lenderInfoMap?: LenderInfoMap
}> = ({ entry, tokens, account, lenderInfoMap }) => {
  // Every action below targets THIS entry's chain. The list can mix chains, so
  // taking the chain from the tab's selection would build transactions against
  // whichever chain happened to be first.
  const chainId = entry.chainId
  const subs = entry.data.filter(
    (sub) => extractPositions(sub.positions).length > 0 || sub.balanceData.nav !== 0
  )
  const hasSingleSub = subs.length <= 1

  return (
    <div className="card bg-base-100 shadow border border-base-300">
      <div className="card-body p-3 space-y-3">
        {/* Lender header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ChainBadgedLogo
              src={entry.lenderInfo?.logoUri ?? lenderInfoMap?.[entry.lender]?.logoURI}
              alt={entry.lenderInfo?.name ?? lenderInfoMap?.[entry.lender]?.name ?? entry.lender}
              fallbackText={
                entry.lenderInfo?.name ?? lenderInfoMap?.[entry.lender]?.name ?? entry.lender
              }
              chainId={entry.chainId}
              size={24}
              round={false}
            />
            <h3 className="font-semibold text-base">
              {entry.lenderInfo?.name ?? lenderInfoMap?.[entry.lender]?.name ?? entry.lender}
            </h3>
            <OpenLenderLink
              chainId={entry.chainId}
              lender={entry.lender}
              name={entry.lenderInfo?.name ?? lenderInfoMap?.[entry.lender]?.name ?? entry.lender}
            />
            {!hasSingleSub && (
              <span className="text-xs text-base-content/50">{subs.length} accounts</span>
            )}
          </div>
          {hasSingleSub && <HealthBadge health={entry.healthFactor ?? subs[0]?.health} />}
        </div>

        {/* Single sub-account inline */}
        {hasSingleSub && (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-base-content/60">NAV: </span>
                <span className="font-semibold">{abbreviateUsd(entry.balanceData.nav)}</span>
              </div>
              <div>
                <span className="text-base-content/60">APR: </span>
                <span className="font-semibold">
                  {(entry.aprData.apr + entry.aprData.intrinsicApr).toFixed(2)}%
                </span>
                {entry.aprData.intrinsicApr > 0 && (
                  <span
                    className="badge badge-xs bg-success/15 text-success border-0 ml-1 cursor-help"
                    title={`Base APR: ${entry.aprData.apr.toFixed(2)}% + Intrinsic yield: ${entry.aprData.intrinsicApr.toFixed(2)}%`}
                  >
                    +{entry.aprData.intrinsicApr.toFixed(1)}%
                  </span>
                )}
              </div>
              <div>
                <span className="text-base-content/60">Deposits: </span>
                <span className="font-semibold">{abbreviateUsd(entry.balanceData.deposits)}</span>
              </div>
              <div>
                <span className="text-base-content/60">Debt: </span>
                <span className="font-semibold">{abbreviateUsd(entry.balanceData.debt)}</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-base-content/60 mb-1">Positions:</div>
              <PositionsList
                positions={collectSubAccountPositions(subs[0] ?? entry.data[0])}
                tokens={tokens}
                account={account}
                chainId={chainId}
                fixedLoans={fixedLoansByMarket(subs[0] ?? entry.data[0])}
              />
            </div>
          </>
        )}

        {/* Multiple sub-accounts */}
        {!hasSingleSub && (
          <div className="space-y-2">
            {subs.map((sub, idx) => (
              <MobileSubAccountCard
                key={sub.accountId}
                sub={sub}
                idx={idx}
                tokens={tokens}
                account={account}
                chainId={chainId}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export const UserLenderPositionsTable: React.FC<UserLenderPositionsTableProps> = ({
  account,
  chainIds,
  userData,
  lenderInfoMap,
  isLoading,
  error,
  refetch,
  hideHeader,
}) => {
  // Token metadata is per chain, and the position list can span chains, so
  // rows look their assets up under their own `entry.chainId`.
  const { data: tokensByChain } = useTokenListsMultiChain(chainIds)
  const summary = userData?.summary
  const lenderEntries = getActiveLenders(userData?.raw)
  const isMobile = useIsMobile()

  if (!account) {
    return (
      <div className="w-full p-4">
        <div className="alert alert-info">
          <span>Connect your wallet to see your lending positions.</span>
        </div>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="flex justify-center items-center py-10">
        <Spinner size="lg" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="w-full p-4">
        <div className="alert alert-error mb-2">
          <span>Failed to load user data: {error.message}</span>
        </div>
        <button className="btn btn-sm" onClick={refetch}>
          Retry
        </button>
      </div>
    )
  }

  if (!lenderEntries.length) {
    return (
      <div className="w-full p-4">
        <div className="alert alert-info">
          <span>No active lending positions found for this account.</span>
        </div>
      </div>
    )
  }

  // Mobile layout with cards
  if (isMobile) {
    return (
      <div className="w-full p-4 space-y-4">
        {/* Header */}
        {!hideHeader && (
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold">Your Lending Positions</h2>
            <button className="btn btn-xs self-start" onClick={refetch}>
              Refresh
            </button>
          </div>
        )}

        {/* Summary cards */}
        {summary && <MobileSummaryCard summary={summary} />}

        {/* Lender cards */}
        <div className="space-y-3">
          {lenderEntries.map((entry) => (
            <MobileLenderCard
              key={`${entry.chainId}-${entry.lender}`}
              entry={entry}
              tokens={tokensByChain[entry.chainId] ?? {}}
              account={entry.account || account}
              lenderInfoMap={lenderInfoMap}
            />
          ))}
        </div>
      </div>
    )
  }

  // Summary derived values
  const sbd = summary?.balanceData
  const sad = summary?.aprData
  const sTotalApr = (sad?.apr ?? 0) + (sad?.intrinsicApr ?? 0)
  const sIy = sad?.intrinsicApr ?? 0

  // Desktop layout with table
  return (
    <div className="w-full p-0 sm:p-4 space-y-3 sm:space-y-4">
      {/* Header */}
      {!hideHeader && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h2 className="text-lg font-semibold">Your Lending Positions</h2>
          <div className="flex flex-wrap gap-2 md:justify-end items-center">
            <button className="btn btn-xs btn-ghost" onClick={refetch} title="Refresh balances">
              Refresh
            </button>
          </div>
        </div>
      )}

      {/* Totals summary */}
      {summary && (
        <div className="stats stats-horizontal shadow w-full overflow-x-auto">
          <div className="stat">
            <div className="stat-title">Total Net Worth</div>
            <div className="stat-value text-lg">${formatUsd(sbd?.nav ?? 0)}</div>
            {sbd?.nav24h != null && sbd.nav24h !== 0 && (
              <div
                className={`stat-desc ${sbd.nav - sbd.nav24h >= 0 ? 'text-success' : 'text-error'}`}
              >
                {(((sbd.nav - sbd.nav24h) / sbd.nav24h) * 100).toFixed(2)}% 24h
              </div>
            )}
          </div>
          <div className="stat">
            <div className="stat-title">Total Deposits</div>
            <div className="stat-value text-lg">${formatUsd(sbd?.deposits ?? 0)}</div>
          </div>
          <div className="stat">
            <div className="stat-title">Total Debt</div>
            <div className="stat-value text-lg">${formatUsd(sbd?.debt ?? 0)}</div>
          </div>
          <div className="stat">
            <div className="stat-title">Net APR</div>
            <div className="stat-value text-lg flex items-center gap-1">
              {sTotalApr.toFixed(2)}%
              {sIy > 0 && (
                <span
                  className="badge badge-sm bg-success/15 text-success border-0 cursor-help"
                  title={`Base APR: ${(sad?.apr ?? 0).toFixed(2)}% + Intrinsic yield: ${sIy.toFixed(2)}%`}
                >
                  +{sIy.toFixed(1)}%
                </span>
              )}
            </div>
          </div>
          {summary.overallLeverage > 1 && (
            <div className="stat">
              <div className="stat-title">Leverage</div>
              <div className="stat-value text-lg">{summary.overallLeverage.toFixed(2)}x</div>
            </div>
          )}
        </div>
      )}

      {/* Per-lender groups with sub-account rows */}
      <div className="rounded-box border border-base-300 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table table-sm table-fixed w-full [&_td]:overflow-hidden [&_th]:overflow-hidden">
            <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-20 [&_th]:bg-base-100 [&_th]:border-b [&_th]:border-base-300">
              <tr>
                <th className="w-[16%]">Lender / Account</th>
                <th className="w-[9%] text-right">NAV</th>
                <th className="w-[9%] text-right">Deposits</th>
                <th className="w-[9%] text-right">Debt</th>
                <th className="w-[9%] text-right">APR</th>
                <th className="w-[8%]">Health</th>
                <th className="w-[40%]">Positions</th>
              </tr>
            </thead>
            <tbody>
              {lenderEntries.map((entry) => {
                const subs = entry.data.filter(
                  (sub) => extractPositions(sub.positions).length > 0 || sub.balanceData.nav !== 0
                )
                const hasSingleSub = subs.length <= 1

                return (
                  <React.Fragment key={`${entry.chainId}-${entry.lender}`}>
                    {/* Lender header row */}
                    <tr className="bg-base-200/50">
                      <td colSpan={hasSingleSub ? 1 : 7}>
                        <div className="flex items-center gap-2 min-w-0">
                          {/* Chain badged onto the lender logo. This list mixes
                              chains — the same lender on two of them is two
                              separate accounts with separate solvency — and
                              every action on the row targets `entry.chainId`. */}
                          <ChainBadgedLogo
                            src={
                              entry.lenderInfo?.logoUri ?? lenderInfoMap?.[entry.lender]?.logoURI
                            }
                            alt={
                              entry.lenderInfo?.name ??
                              lenderInfoMap?.[entry.lender]?.name ??
                              entry.lender
                            }
                            fallbackText={
                              entry.lenderInfo?.name ??
                              lenderInfoMap?.[entry.lender]?.name ??
                              entry.lender
                            }
                            chainId={entry.chainId}
                            size={24}
                            round={false}
                          />
                          <span
                            className="font-semibold text-sm truncate min-w-0"
                            title={
                              entry.lenderInfo?.name ??
                              lenderInfoMap?.[entry.lender]?.name ??
                              entry.lender
                            }
                          >
                            {entry.lenderInfo?.name ??
                              lenderInfoMap?.[entry.lender]?.name ??
                              entry.lender}
                          </span>
                          <OpenLenderLink
                            chainId={entry.chainId}
                            lender={entry.lender}
                            name={
                              entry.lenderInfo?.name ??
                              lenderInfoMap?.[entry.lender]?.name ??
                              entry.lender
                            }
                          />
                          {!hasSingleSub && (
                            <span className="text-xs text-base-content/50 shrink-0">
                              {subs.length} accounts
                            </span>
                          )}
                        </div>
                      </td>
                      {hasSingleSub && (
                        <>
                          <td className="text-xs font-semibold text-right">
                            {abbreviateUsd(entry.balanceData.nav)}
                          </td>
                          <td className="text-xs text-right">
                            {abbreviateUsd(entry.balanceData.deposits)}
                          </td>
                          <td className="text-xs text-right">
                            {abbreviateUsd(entry.balanceData.debt)}
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              <span className="text-xs font-semibold">
                                {(entry.aprData.apr + entry.aprData.intrinsicApr).toFixed(2)}%
                              </span>
                              {entry.aprData.intrinsicApr > 0 && (
                                <span
                                  className="badge badge-xs bg-success/15 text-success border-0 cursor-help"
                                  title={`Base APR: ${entry.aprData.apr.toFixed(2)}% + Intrinsic yield: ${entry.aprData.intrinsicApr.toFixed(2)}%`}
                                >
                                  +{entry.aprData.intrinsicApr.toFixed(1)}%
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="align-middle">
                            <HealthBadge health={entry.healthFactor ?? subs[0]?.health} />
                          </td>
                          <td className="align-middle">
                            <PositionsList
                              positions={collectSubAccountPositions(subs[0] ?? entry.data[0])}
                              tokens={tokensByChain[entry.chainId] ?? {}}
                              // The list can span VMs (EVM + Solana), each read with its own
                              // wallet — act as the account the entry was read for.
                              account={entry.account || account}
                              chainId={entry.chainId}
                              fixedLoans={fixedLoansByMarket(subs[0] ?? entry.data[0])}
                            />
                          </td>
                        </>
                      )}
                    </tr>

                    {/* Sub-account rows (only when multiple) */}
                    {!hasSingleSub &&
                      subs.map((sub, idx) => {
                        const positions = collectSubAccountPositions(sub)
                        const bal = sub.balanceData
                        return (
                          <tr key={sub.accountId}>
                            <td className="pl-6">
                              <span className="text-xs font-medium text-base-content/70">
                                #{idx + 1}
                              </span>
                              <span
                                className="text-[10px] text-base-content/40 ml-1"
                                title={sub.accountId}
                              >
                                {sub.accountId.slice(0, 8)}...
                              </span>
                            </td>
                            <td className="text-xs font-semibold text-right">
                              {abbreviateUsd(bal.nav)}
                            </td>
                            <td className="text-xs text-right">{abbreviateUsd(bal.deposits)}</td>
                            <td className="text-xs text-right">{abbreviateUsd(bal.debt)}</td>
                            <td>
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                <span className="text-xs font-semibold">
                                  {(sub.aprData.apr + sub.aprData.intrinsicApr).toFixed(2)}%
                                </span>
                                {sub.aprData.intrinsicApr > 0 && (
                                  <span
                                    className="badge badge-xs bg-success/15 text-success border-0 cursor-help"
                                    title={`Base APR: ${sub.aprData.apr.toFixed(2)}% + Intrinsic yield: ${sub.aprData.intrinsicApr.toFixed(2)}%`}
                                  >
                                    +{sub.aprData.intrinsicApr.toFixed(1)}%
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="align-middle">
                              <HealthBadge health={sub.health} />
                            </td>
                            <td className="align-middle">
                              <PositionsList
                                positions={positions}
                                tokens={tokensByChain[entry.chainId] ?? {}}
                                // The list can span VMs (EVM + Solana), each read with its own
                                // wallet — act as the account the entry was read for.
                                account={entry.account || account}
                                chainId={entry.chainId}
                                fixedLoans={fixedLoansByMarket(sub)}
                              />
                            </td>
                          </tr>
                        )
                      })}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
