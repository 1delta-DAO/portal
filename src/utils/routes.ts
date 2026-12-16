import { isEvmChain, isSvmChain } from './address'

/**
 * The app's tab keys. Defined here — with the slug maps that encode them into
 * URLs — so `utils` never imports from the component tree.
 */
export type SubTab = 'earn' | 'unified' | 'lending' | 'trading' | 'swap' | 'xswap' | 'optimize'

/** URL slug → internal tab key */
const SLUG_TO_TAB: Record<string, SubTab> = {
  earn: 'earn',
  unified: 'unified',
  lending: 'lending',
  loop: 'trading',
  swap: 'swap',
  'x-chain': 'xswap',
  optimize: 'optimize',
}

/** Internal tab key → URL slug */
const TAB_TO_SLUG: Record<SubTab, string> = {
  earn: 'earn',
  unified: 'unified',
  lending: 'lending',
  trading: 'loop',
  swap: 'swap',
  xswap: 'x-chain',
  optimize: 'optimize',
}

export function tabFromSlug(slug: string | undefined): SubTab {
  if (!slug) return 'earn'
  return SLUG_TO_TAB[slug.toLowerCase()] ?? 'earn'
}

// ---------------------------------------------------------------------------
// Chain selection
//
// The `:chainId` route segment carries a CSV so a tab can browse several chains
// at once (`/earn/1,8453,42161`). A single id parses to a one-element list, so
// every pre-existing deep link keeps working unchanged.
// ---------------------------------------------------------------------------

/**
 * How many chains a multi-chain tab may select at once.
 *
 * `/lending/pools` is single-chain server-side, so Earn fans out one request
 * per selected chain — the cap is what keeps that fan-out bounded. 53 chains
 * are wired in `wagmi.ts`.
 */
export const MAX_MULTI_CHAINS = 5

/**
 * The optimizer's cap. `/lending/pairs/optimize` takes a `chainIds` CSV and
 * ranks across all of them in ONE request (EVM and Solana alike), so more
 * chains cost no extra round-trips — the cap only bounds URL length and the
 * selector's chip row.
 */
export const MAX_OPTIMIZER_CHAINS = 20

/**
 * Whether a tab's chain selection is one chain, several, or not applicable.
 *
 * `xswap` is `none`: the bridge panel carries its own from/to chain pickers on
 * each currency, so a global selector there would be a second, conflicting
 * source of truth.
 */
export type ChainMode = 'single' | 'multi' | 'none'

export const TAB_CHAIN_MODE: Record<SubTab, ChainMode> = {
  earn: 'multi',
  // The earn endpoint merges across chains server-side in one request, so the
  // multi-chain selector costs nothing extra here.
  unified: 'multi',
  optimize: 'multi',
  lending: 'single',
  trading: 'single',
  swap: 'single',
  xswap: 'none',
}

/** How many chains each tab may select at once. */
export const TAB_MAX_CHAINS: Record<SubTab, number> = {
  earn: MAX_MULTI_CHAINS,
  unified: MAX_MULTI_CHAINS,
  optimize: MAX_OPTIMIZER_CHAINS,
  lending: 1,
  trading: 1,
  swap: 1,
  xswap: 1,
}

/**
 * Which tabs carry a `:lender` segment in their URL. Only the single-lender
 * position views do — Lending and Loop render one lender's markets at a time,
 * so the lender is part of the view's identity. Every other tab aggregates
 * across lenders (Earn, Unified, Optimizer) or has none (Swap, Bridge), and a
 * lender in their URL is meaningless noise; `buildPath` drops it for them.
 */
export const TAB_HAS_LENDER: Record<SubTab, boolean> = {
  earn: false,
  unified: false,
  optimize: false,
  lending: true,
  trading: true,
  swap: false,
  xswap: false,
}

/** Parse a `:chainId` route segment (`"1"` or `"1,8453"`) into chain ids. */
export function parseChainIds(segment: string | undefined): string[] {
  if (!segment) return []
  return Array.from(
    new Set(
      segment
        .split(',')
        .map((s) => s.trim())
        // EVM chain ids are numeric, plus `solana`; anything else (notably
        // the old "all" sentinel, which every backend endpoint answers with
        // zero rows) is dropped rather than forwarded into a query that
        // silently returns nothing.
        .filter((s) => isEvmChain(s) || isSvmChain(s))
    )
  )
}

/**
 * Tabs whose selection may mix EVM chains and Solana: every read there is
 * per chain, with that chain's VM's wallet (`useVmAccounts`). Everywhere
 * else one account serves the whole selection, so it stays one VM.
 */
export const TAB_MIXES_VMS: Record<SubTab, boolean> = {
  earn: false,
  unified: true,
  // Each pair row acts on its own chain, with that chain's VM's wallet.
  optimize: true,
  lending: false,
  trading: false,
  swap: false,
  xswap: false,
}

/**
 * Outside `TAB_MIXES_VMS`, a multi-chain selection never mixes VMs: the connected account is one per
 * VM, and every data hook reads ONE account for the whole selection. When
 * `next` would mix them, the chain just added wins and brings its VM along —
 * picking Solana into an EVM set leaves Solana alone, picking an EVM chain
 * into a Solana selection drops Solana.
 */
export function sameVmSelection(prev: string[], next: string[]): string[] {
  const added = next.find((c) => !prev.includes(c)) ?? next[next.length - 1]
  if (added === undefined) return next
  return next.filter((c) => isSvmChain(c) === isSvmChain(added))
}

/** Serialize chain ids back into a route segment. */
export function serializeChainIds(chainIds: string[]): string {
  return chainIds.join(',')
}

export function slugFromTab(tab: SubTab): string {
  return TAB_TO_SLUG[tab]
}

/**
 * Convert an internal lender key to a URL-friendly slug: `AAVE_V3` → `aave-v3`.
 *
 * **Lender keys use `_` as their only separator** — verified across all ~9k
 * keys in `lender-labels.json`. That invariant is what makes this mapping
 * reversible, and it is enforced upstream: Sky/USDD market keys embed a Maker
 * ilk whose own `-` is re-spelled at construction (`WBTC-A` →
 * `SKY_1_WBTC_A`, see margin-fetcher's `dssLenderKey`), precisely because a
 * key mixing both separators cannot survive this round-trip.
 *
 * The `.` escape below is a SAFETY NET for a key that violates the invariant
 * anyway: without it, a stray hyphen collapses into the `_` mapping and
 * `slugToLender` returns a key matching no lender, so the page silently falls
 * back to whichever lender sorts first rather than failing loudly. It never
 * fires today, and it leaves every hyphen-free key byte-identical, so all
 * existing links are unaffected.
 */
export function lenderToSlug(lenderKey: string): string {
  return lenderKey.toLowerCase().replace(/-/g, '.').replace(/_/g, '-')
}

/**
 * Convert a URL slug back to the internal lender key: `aave-v3` → `AAVE_V3`,
 * `sky-1-wbtc-a` → `SKY_1_WBTC_A`. Inverse of {@link lenderToSlug}; the order
 * of the two replacements is load-bearing in both directions.
 */
export function slugToLender(slug: string): string {
  return slug.toUpperCase().replace(/-/g, '_').replace(/\./g, '-')
}

/**
 * The lender key a URL slug names, among `keys`. A slug is lower-cased, so
 * {@link slugToLender} only recovers keys that are upper-case throughout —
 * and Solana keys are not: they carry a base58 market (`KAMINO_47TfyEG9…`)
 * or a lower-case segment (`JUPITER_LEND_main_7`), whose case is the value.
 * So the slug is matched ignoring case against the keys actually listed.
 * Falls back to the plain inverse when none matches (lenders not loaded yet,
 * a stale link).
 */
export function resolveLenderSlug(slug: string, keys: readonly string[]): string {
  const key = slugToLender(slug)
  const upper = key.toUpperCase()
  return keys.find((k) => k.toUpperCase() === upper) ?? key
}

export function buildPath(
  tab: SubTab,
  chainId?: string | string[],
  lender?: string,
  query?: Record<string, string | number | undefined | null>
): string {
  const parts = ['', slugFromTab(tab)]
  const chainSegment = Array.isArray(chainId) ? serializeChainIds(chainId) : chainId
  if (chainSegment) {
    parts.push(chainSegment)
    if (lender && TAB_HAS_LENDER[tab]) parts.push(lenderToSlug(lender))
  }
  let path = parts.join('/')
  if (query) {
    const search = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue
      search.set(k, String(v))
    }
    const qs = search.toString()
    if (qs) path += `?${qs}`
  }
  return path
}

/**
 * Query-param keys used to deep-link from the optimizer into Lending / Loop.
 * Centralised so producers and consumers can't drift.
 *
 * `colMarket` / `debtMarket` carry the pair's **market UIDs** and are the
 * primary handle; `collateral` / `debt` carry token addresses and remain as the
 * fallback (and keep older shared links working). An address is ambiguous on
 * vault lenders — Euler runs many vaults over the same underlying, so resolving
 * a hand-off by address lands on whichever vault happens to be first, which is
 * usually not the one whose rate was on screen. A UID names exactly one market.
 */
export const OPTIMIZER_DEEPLINK_KEYS = {
  collateral: 'col',
  debt: 'debt',
  colMarket: 'colm',
  debtMarket: 'debtm',
  action: 'action',
  config: 'config',
  amount: 'amt',
} as const

export type LendingDeepLinkAction = 'deposit' | 'withdraw' | 'borrow' | 'repay'
