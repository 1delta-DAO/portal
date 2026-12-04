import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { Address } from 'viem'
import { ChainFilterSelect } from '../lending/shared/ChainFilter'
import { TokenSelector } from './index'
import type { RawCurrency } from '../../types/currency'
import { getCurrency } from '../../lib/trade-helpers/utils'
import { isSvmChain } from '../../utils/address'
import { useChains, type ChainMeta } from '../../hooks/useChains'
import { ModalHeader } from '../common/ModalHeader'

type TokenSelectorModalProps = {
  open: boolean
  onClose: () => void
  currency?: RawCurrency
  onCurrencyChange: (currency: RawCurrency) => void
  onChainChange?: (chainId: string) => void
  query: string
  onQueryChange: (query: string) => void
  excludeAddresses?: Address[]
  /**
   * The chain `excludeAddresses` belongs to. With a chain selector in the
   * modal the list can be showing a different chain from the one the caller
   * computed the exclusion for — and an address is only meaningful per chain.
   * The native asset is the zero address on EVERY chain, so an exclusion
   * carried across chains hid it from the cross-chain list whenever the other
   * side held native. Omit to apply the exclusion on whichever chain is shown
   * (the single-chain callers).
   */
  excludeChainId?: string
  showChainSelector?: boolean
  initialChainId?: string
  /**
   * Chains offered in the selector beyond what `/v1/data/chains` serves —
   * today Solana on either side of the Cross-Chain panel. The swap modals
   * drop it from the API's list and take it back only through here.
   */
  extraChains?: ChainMeta[]
}

export function TokenSelectorModal({
  open,
  onClose,
  currency,
  onCurrencyChange,
  onChainChange,
  query,
  onQueryChange,
  excludeAddresses,
  excludeChainId,
  showChainSelector = false,
  initialChainId,
  extraChains,
}: TokenSelectorModalProps) {
  // Solana enters a swap selector only as `extraChains` (a bridge
  // destination): the EVM wallet pays, so it is never offered as a source.
  const { chains: allChains } = useChains()
  const apiChains = useMemo(() => allChains.filter((c) => !isSvmChain(c.chainId)), [allChains])
  const chains = useMemo(
    () =>
      extraChains?.length
        ? [
            ...apiChains,
            ...extraChains.filter((x) => !apiChains.some((c) => c.chainId === x.chainId)),
          ]
        : apiChains,
    [apiChains, extraChains]
  )
  const [chainId, setChainId] = useState<string | undefined>(
    initialChainId ?? currency?.chainId ?? '137'
  )

  // Callers own the query (both swap panels share one string across the in and
  // out modals) and only clear it on *selection*. Held through a ref so the
  // reset effect can depend on `open` alone — an inline `onQueryChange` from a
  // caller would otherwise re-fire it on every keystroke and wipe the input.
  const onQueryChangeRef = useRef(onQueryChange)
  onQueryChangeRef.current = onQueryChange

  useEffect(() => {
    if (open) {
      if (initialChainId) {
        setChainId(initialChainId)
      } else if (currency?.chainId) {
        setChainId(currency.chainId)
      }
    }
  }, [open, initialChainId, currency?.chainId])

  // Dismissing the modal leaves the last query behind; reopening then shows a
  // list still filtered by a search the user has forgotten typing.
  useEffect(() => {
    if (open) onQueryChangeRef.current('')
  }, [open])

  const tokenValue = useMemo(() => currency?.address as Address | undefined, [currency?.address])

  // Only exclude on the chain the exclusion was computed for — see the prop.
  const effectiveExclude =
    excludeChainId === undefined || excludeChainId === chainId ? excludeAddresses : undefined

  const handleTokenSelect = useCallback(
    (addr: Address) => {
      if (!chainId) return
      const selectedCurrency = getCurrency(chainId, addr)
      if (selectedCurrency) {
        onCurrencyChange(selectedCurrency)
      }
      onClose()
    },
    [chainId, onCurrencyChange, onClose]
  )

  const handleChainChange = useCallback(
    (cid: string) => {
      setChainId(cid)
      onChainChange?.(cid)
    },
    [onChainChange]
  )

  if (!open) return null

  return (
    <div className="modal modal-open" onClick={onClose}>
      <div
        className="modal-box max-w-2xl max-h-[90dvh] p-0 flex flex-col overflow-x-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* header */}
        <ModalHeader title="Select a token" onClose={onClose} className="shrink-0" />

        {/* search + chain selector. min-w-0 cascades so the input can shrink
            past its placeholder width on narrow viewports; the chain selector
            uses a basis instead of a hard min-width to avoid pushing the row
            past the modal width on mobile. */}
        <div className="px-4 py-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <input
              className="input input-bordered flex-1 min-w-0"
              placeholder="Search tokens"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
            />
            {showChainSelector && (
              <div className="shrink-0 basis-28 sm:basis-40 min-w-0">
                <ChainFilterSelect
                  chains={chains}
                  value={chainId ?? ''}
                  onChange={handleChainChange}
                />
              </div>
            )}
          </div>
        </div>

        {/* Token list — explicitly vertical-only scroll. Any residual content
            overflow gets clipped, never sideways-scrolled. */}
        <div className="flex-1 min-w-0 px-4 pb-4 overflow-y-auto overflow-x-hidden">
          {chainId && (
            <div className="h-full min-w-0">
              <TokenSelector
                chainId={chainId}
                value={tokenValue}
                onChange={handleTokenSelect}
                excludeAddresses={effectiveExclude}
                query={query}
                onQueryChange={onQueryChange}
                showSearch={false}
                listMode={true}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
