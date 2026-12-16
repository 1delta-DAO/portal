import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { useSpyAccount } from '../../contexts/SpyMode'
import { parseUnits, type Address } from 'viem'
import type { RawCurrency } from '../../types/currency'
import { useSpotSwapQuote, type SpotSwapQuote } from '../../hooks/useSpotSwapQuote'
import { compareAmountStrings } from '../lending/actions/format'
import { useTokenLists } from '../../hooks/useTokenLists'
import { useBalanceQuery, type BalanceEntry } from '../../hooks/balances/useBalanceQuery'
import { TokenSelectorModal } from '../token-selection/TokenSelectorModal'
import { multiplyAmountString, sanitizeAmountInput } from '../lending/actions/format'
import { SlippageInput } from '../lending/tabs/trading/SlippageInput'
import { ErrorDisplay } from '../lending/tabs/trading/ErrorDisplay'
import { usePriceQuery } from '../../hooks/prices/usePriceQuery'
import { useSyncChain } from '../../hooks/useSyncChain'
import { WalletConnect } from '../connect'
import { nativeAddressFor } from '../../lib/native'
import { isSvmChain } from '../../utils/address'
import { getCurrency } from '../../lib/trade-helpers/utils'
import { useDebounce } from '../../hooks/useDebounce'
import { Logo } from '../common/Logo'
import { BatchExecuteButton } from '../common/BatchExecuteButton'
import {
  PermitAppliedChip,
  PermitSignCard,
  PermitSkippedHint,
  PermitToggle,
} from './PermitControls'

interface SpotSwapPanelProps {
  chainId: string
}

function formatAmount(v: number): string {
  if (v === 0) return ''
  if (v < 0.000001) return '<0.000001'
  if (v < 1) return v.toFixed(8)
  if (v < 1000) return v.toFixed(6)
  // No grouping separators — the string must remain parseFloat-safe
  return v.toLocaleString('en-US', { maximumFractionDigits: 4, useGrouping: false })
}

function fmtBalance(v: number): string {
  if (v === 0) return '0'
  if (v < 0.0001) return '<0.0001'
  if (v < 1) return v.toFixed(6)
  if (v < 1000) return v.toFixed(4)
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

function fmtUsd(v: number): string {
  if (v === 0) return ''
  if (v < 0.01) return '<$0.01'
  return `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
}

function fmtTradeAmount(v: number): string {
  if (!Number.isFinite(v) || v === 0) return '0'
  if (v < 0.0001) return '<0.0001'
  if (v < 1) return v.toFixed(6)
  if (v < 1000) return v.toFixed(4)
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

function SwapQuoteCard({
  quote,
  index,
  isSelected,
  onClick,
  inSymbol,
  outSymbol,
}: {
  quote: SpotSwapQuote
  index: number
  isSelected: boolean
  onClick: () => void
  inSymbol?: string
  outSymbol?: string
}) {
  return (
    <button
      type="button"
      className={`w-full text-left p-2 rounded-lg border transition-colors text-xs ${
        isSelected
          ? 'border-primary bg-primary/10'
          : 'border-base-300 bg-base-200/50 hover:bg-base-200'
      }`}
      onClick={onClick}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="font-semibold">{quote.aggregator || `Route ${index + 1}`}</span>
      </div>
      <div className="flex gap-3 text-base-content/70">
        <span>
          In:{' '}
          <span className="font-medium text-error">
            {fmtTradeAmount(quote.tradeInput)} {inSymbol}
          </span>
        </span>
        <span>
          Out:{' '}
          <span className="font-medium text-success">
            {fmtTradeAmount(quote.tradeOutput)} {outSymbol}
          </span>
        </span>
      </div>
    </button>
  )
}

export function SpotSwapPanel({ chainId }: SpotSwapPanelProps) {
  const { address: account } = useSpyAccount(chainId)
  const { syncChain, isOnChain } = useSyncChain()
  const { data: tokensMap } = useTokenLists(chainId)
  const isWrongChain = !!account && !isOnChain(chainId)

  // Token selection state
  const [tokenIn, setTokenIn] = useState<RawCurrency | undefined>(undefined)
  const [tokenOut, setTokenOut] = useState<RawCurrency | undefined>(undefined)
  const [tokenInModalOpen, setTokenInModalOpen] = useState(false)
  const [tokenOutModalOpen, setTokenOutModalOpen] = useState(false)
  const [tokenQuery, setTokenQuery] = useState('')

  // Fetch balances separately per token so switching one doesn't discard the other's cache
  const tokenInCurrencies = useMemo(() => (tokenIn ? [tokenIn] : []), [tokenIn])
  const tokenOutCurrencies = useMemo(() => (tokenOut ? [tokenOut] : []), [tokenOut])

  const {
    data: tokenInBalances,
    isFetching: tokenInFetching,
    refetch: refetchTokenIn,
  } = useBalanceQuery({
    currencies: tokenInCurrencies,
    enabled: !!tokenIn && !!account,
  })
  const {
    data: tokenOutBalances,
    isFetching: tokenOutFetching,
    refetch: refetchTokenOut,
  } = useBalanceQuery({
    currencies: tokenOutCurrencies,
    enabled: !!tokenOut && !!account,
  })

  const refetchBalances = useCallback(() => {
    refetchTokenIn()
    refetchTokenOut()
  }, [refetchTokenIn, refetchTokenOut])
  const isBalancesFetching = tokenInFetching || tokenOutFetching

  const tokenInBalance: BalanceEntry | undefined = useMemo(
    () => (tokenIn ? tokenInBalances?.[chainId]?.[tokenIn.address.toLowerCase()] : undefined),
    [tokenInBalances, chainId, tokenIn]
  )

  const tokenOutBalance: BalanceEntry | undefined = useMemo(
    () => (tokenOut ? tokenOutBalances?.[chainId]?.[tokenOut.address.toLowerCase()] : undefined),
    [tokenOutBalances, chainId, tokenOut]
  )

  // Prices via dedicated endpoint
  const priceCurrencies = useMemo(() => {
    const list: RawCurrency[] = []
    if (tokenIn) list.push(tokenIn)
    if (tokenOut) list.push(tokenOut)
    return list
  }, [tokenIn, tokenOut])

  const { data: priceData } = usePriceQuery({
    currencies: priceCurrencies,
    enabled: priceCurrencies.length > 0,
  })

  const tokenInPrice = useMemo(
    () => (tokenIn ? (priceData?.[chainId]?.[tokenIn.address.toLowerCase()]?.usd ?? 0) : 0),
    [priceData, chainId, tokenIn]
  )
  const tokenOutPrice = useMemo(
    () => (tokenOut ? (priceData?.[chainId]?.[tokenOut.address.toLowerCase()]?.usd ?? 0) : 0),
    [priceData, chainId, tokenOut]
  )

  // Amount state
  const [inputAmount, setInputAmount] = useState('')
  const [outputAmount, setOutputAmount] = useState('')
  const [activeField, setActiveField] = useState<'input' | 'output'>('input')

  // Slippage
  const [slippage, setSlippage] = useState('0.5')

  // The permit switch (two-call gasless-approval flow, see sdk/permits.ts)
  // Permits are EIP-712 over an ERC-20 allowance: Solana has neither, so the
  // switch is off there whatever it was left at on an EVM chain.
  const [permitChoice, setPermitEnabled] = useState(false)
  const permitEnabled = permitChoice && !isSvmChain(chainId)

  // Swap hook
  const {
    quotes,
    selectedIndex,
    permissions,
    loading,
    executing,
    error,
    txSuccess,
    fetchQuote,
    selectQuote,
    executePermission,
    executeSwap,
    executeAll,
    batchSupported,
    batchNeedsUpgrade,
    dismissSuccess,
    reset,
    signatures,
    permitSkipped,
    permitApplied,
    signing,
    signAndApplyPermit,
  } = useSpotSwapQuote({ chainId, account, permitEnabled })

  const selectedQuote = selectedIndex !== null ? quotes[selectedIndex] : null

  // USD value impact: use quote numbers directly (no string round-trip)
  const swapUsdImpact = useMemo(() => {
    if (!selectedQuote || tokenInPrice <= 0 || tokenOutPrice <= 0) return null
    const { tradeInput, tradeOutput } = selectedQuote
    if (tradeInput <= 0 || tradeOutput <= 0) return null
    const inputUsd = tradeInput * tokenInPrice
    const outputUsd = tradeOutput * tokenOutPrice
    const diff = outputUsd - inputUsd
    const pct = (diff / inputUsd) * 100
    return { inputUsd, outputUsd, diff, pct }
  }, [selectedQuote, tokenInPrice, tokenOutPrice])

  // Reset everything when chain changes
  useEffect(() => {
    setTokenIn(undefined)
    setTokenOut(undefined)
    setInputAmount('')
    setOutputAmount('')
    setActiveField('input')
    reset()
  }, [chainId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-select default tokens when token list loads
  useEffect(() => {
    if (!tokensMap || Object.keys(tokensMap).length === 0) return
    if (!tokenIn) {
      const native = getCurrency(chainId, nativeAddressFor(chainId))
      if (native) {
        setTokenIn(native)
      }
    }
  }, [tokensMap, chainId, tokenIn])

  // Update output/input amount when the selected quote changes
  useEffect(() => {
    if (!selectedQuote) return
    if (activeField === 'input' && selectedQuote.tradeOutput > 0) {
      setOutputAmount(formatAmount(selectedQuote.tradeOutput))
    } else if (activeField === 'output' && selectedQuote.tradeInput > 0) {
      setInputAmount(formatAmount(selectedQuote.tradeInput))
    }
  }, [selectedQuote, activeField])

  const handleTokenInChange = useCallback(
    (currency: RawCurrency) => {
      setTokenIn(currency)
      setTokenInModalOpen(false)
      setTokenQuery('')
      reset()
    },
    [reset]
  )

  const handleTokenOutChange = useCallback(
    (currency: RawCurrency) => {
      setTokenOut(currency)
      setTokenOutModalOpen(false)
      setTokenQuery('')
      reset()
    },
    [reset]
  )

  const handleSwapDirection = useCallback(() => {
    setTokenIn(tokenOut)
    setTokenOut(tokenIn)
    setInputAmount(outputAmount)
    setOutputAmount(inputAmount)
    setActiveField((f) => (f === 'input' ? 'output' : 'input'))
    reset()
  }, [tokenIn, tokenOut, inputAmount, outputAmount, reset])

  const handleInputChange = useCallback(
    (value: string) => {
      setInputAmount(value)
      setOutputAmount('')
      setActiveField('input')
      reset()
    },
    [reset]
  )

  const handleOutputChange = useCallback(
    (value: string) => {
      setOutputAmount(value)
      setInputAmount('')
      setActiveField('output')
      reset()
    },
    [reset]
  )

  const resolvedTokenInAddress = useMemo(() => {
    if (!tokenIn) return undefined
    return tokenIn.address as string
  }, [tokenIn])

  const resolvedTokenOutAddress = useMemo(() => {
    if (!tokenOut) return undefined
    return tokenOut.address as string
  }, [tokenOut])

  const canFetchQuote = useMemo(() => {
    if (!resolvedTokenInAddress || !resolvedTokenOutAddress) return false
    if (activeField === 'input' && !inputAmount) return false
    if (activeField === 'output' && !outputAmount) return false
    return true
  }, [resolvedTokenInAddress, resolvedTokenOutAddress, inputAmount, outputAmount, activeField])

  const handleFetchQuote = useCallback(() => {
    if (!resolvedTokenInAddress || !resolvedTokenOutAddress) return
    if (!tokenIn || !tokenOut) return

    const tradeType = activeField === 'input' ? 0 : 1
    const amountRaw = activeField === 'input' ? inputAmount : outputAmount

    let amountWei: string
    try {
      const decimals = tradeType === 0 ? tokenIn.decimals : tokenOut.decimals
      amountWei = parseUnits(amountRaw || '0', decimals ?? 18).toString()
    } catch {
      return
    }

    fetchQuote({
      chainId,
      tokenIn: resolvedTokenInAddress,
      tokenOut: resolvedTokenOutAddress,
      amount: amountWei,
      slippage: (parseFloat(slippage) || 0.5) * 100,
      tradeType: tradeType as 0 | 1,
      account,
    })
  }, [
    chainId,
    resolvedTokenInAddress,
    resolvedTokenOutAddress,
    tokenIn,
    tokenOut,
    inputAmount,
    outputAmount,
    activeField,
    slippage,
    account,
    fetchQuote,
  ])

  // Auto-quote with debounce when inputs change
  const debouncedInputAmount = useDebounce(inputAmount, 500)
  const debouncedOutputAmount = useDebounce(outputAmount, 500)
  const handleFetchQuoteRef = useRef(handleFetchQuote)
  handleFetchQuoteRef.current = handleFetchQuote

  const debouncedActiveAmount =
    activeField === 'input' ? debouncedInputAmount : debouncedOutputAmount

  useEffect(() => {
    if (!canFetchQuote) return
    if (!debouncedActiveAmount || parseFloat(debouncedActiveAmount) <= 0) return
    handleFetchQuoteRef.current()
    // `permitEnabled` re-quotes on toggle: the offer/buildIds only exist on a
    // quote that asked for them (`permit=auto`).
  }, [
    debouncedActiveAmount,
    canFetchQuote,
    resolvedTokenInAddress,
    resolvedTokenOutAddress,
    permitEnabled,
  ])

  // Excluded addresses for each modal
  const excludeIn = useMemo(() => (tokenOut ? [tokenOut.address as Address] : []), [tokenOut])
  const excludeOut = useMemo(() => (tokenIn ? [tokenIn.address as Address] : []), [tokenIn])

  return (
    <div className="max-w-md mx-auto">
      <div className="rounded-box border border-base-300 bg-base-100 p-4 space-y-1">
        <h3 className="text-sm font-semibold mb-3">Spot Swap</h3>

        {txSuccess ? (
          <div className="flex flex-col items-center gap-3 py-4 animate-in fade-in">
            <div className="w-14 h-14 rounded-full bg-success/15 flex items-center justify-center">
              <svg
                className="w-8 h-8 text-success"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="text-center space-y-1">
              <p className="text-sm font-semibold">Swap Confirmed</p>
              <p className="text-xs text-base-content/70">
                {tokenIn?.symbol} → {tokenOut?.symbol}
              </p>
            </div>
            {txSuccess.hash && (
              <p className="text-[10px] text-base-content/40 font-mono truncate max-w-full px-2">
                {txSuccess.hash}
              </p>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost w-full mt-1"
              onClick={() => {
                dismissSuccess()
                setInputAmount('')
                setOutputAmount('')
              }}
            >
              Done
            </button>
          </div>
        ) : (
          <>
            {/* Input token panel (exact input / tradeType=0) */}
            <div className="rounded-lg bg-base-200/60 p-3">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-base-content/50">You pay</span>
                  {tokenIn && tokenInBalance && tokenInBalance.value > 0 && (
                    <div className="flex items-center gap-0.5">
                      {[
                        { label: '25%', fraction: 0.25 },
                        { label: '50%', fraction: 0.5 },
                        { label: '75%', fraction: 0.75 },
                        { label: '100%', fraction: 1 },
                      ].map((e) => (
                        <button
                          key={e.label}
                          type="button"
                          className="btn btn-ghost btn-xs px-1.5 py-0 h-5 min-h-0 text-[10px]"
                          onClick={() =>
                            handleInputChange(
                              e.fraction === 1
                                ? tokenInBalance.balance
                                : multiplyAmountString(tokenInBalance.balance, e.fraction)
                            )
                          }
                        >
                          {e.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {tokenIn && account && (
                  <span className="text-xs text-base-content/50 flex items-center gap-1">
                    {tokenInBalance && tokenInBalance.value > 0 && (
                      <>
                        {fmtBalance(tokenInBalance.value)}
                        {tokenInBalance.balanceUSD > 0 && (
                          <span>{fmtUsd(tokenInBalance.balanceUSD)}</span>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      className="text-base-content/30 hover:text-base-content/60 transition-colors"
                      onClick={() => refetchBalances()}
                      title="Refresh balances"
                    >
                      {isBalancesFetching ? (
                        <span className="loading loading-spinner w-2.5 h-2.5" />
                      ) : (
                        <svg
                          className="w-2.5 h-2.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 2v6h-6" />
                          <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                          <path d="M3 22v-6h6" />
                          <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
                        </svg>
                      )}
                    </button>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  className="input input-ghost text-2xl font-medium flex-1 p-0 h-auto focus:outline-none bg-transparent"
                  placeholder="0"
                  value={inputAmount}
                  onChange={(e) => {
                    const v = sanitizeAmountInput(e.target.value)
                    if (v !== null) handleInputChange(v)
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm gap-1.5 shrink-0"
                  onClick={() => {
                    setTokenQuery('')
                    setTokenInModalOpen(true)
                  }}
                >
                  {tokenIn ? (
                    <>
                      <Logo
                        src={tokenIn.logoURI}
                        alt={tokenIn.symbol}
                        fallbackText={tokenIn.symbol}
                        className="w-5 h-5 rounded-full object-contain token-logo"
                      />
                      <div className="flex flex-col items-start">
                        <span className="font-medium text-sm">{tokenIn.symbol}</span>
                      </div>
                    </>
                  ) : (
                    <span className="text-base-content/50">Select</span>
                  )}
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-4 h-4"
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
              </div>
              <div className="flex items-center justify-between mt-1">
                {(() => {
                  const amt = parseFloat(inputAmount)
                  const usd = amt > 0 && tokenInPrice > 0 ? amt * tokenInPrice : 0
                  return usd > 0 ? (
                    <div className="text-xs text-base-content/50">{fmtUsd(usd)}</div>
                  ) : null
                })()}
                {tokenIn && <div className="text-xs text-base-content/40">{tokenIn.name}</div>}
              </div>
            </div>

            {/* Swap direction button */}
            <div className="flex justify-center -my-2 relative z-10">
              <button
                type="button"
                className="btn btn-circle btn-sm bg-base-100 border-base-300 shadow-sm hover:bg-base-200"
                onClick={handleSwapDirection}
                title="Switch tokens"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="w-4 h-4"
                >
                  <path
                    fillRule="evenodd"
                    d="M2.24 6.8a.75.75 0 0 0 1.06-.04l1.95-2.1v8.59a.75.75 0 0 0 1.5 0V4.66l1.95 2.1a.75.75 0 1 0 1.1-1.02l-3.25-3.5a.75.75 0 0 0-1.1 0L2.2 5.74a.75.75 0 0 0 .04 1.06Zm8 6.4a.75.75 0 0 0-.04 1.06l3.25 3.5a.75.75 0 0 0 1.1 0l3.25-3.5a.75.75 0 1 0-1.1-1.02l-1.95 2.1V6.75a.75.75 0 0 0-1.5 0v8.59l-1.95-2.1a.75.75 0 0 0-1.06-.04Z"
                    clipRule="evenodd"
                  />
                </svg>
              </button>
            </div>

            {/* Output token panel (exact output / tradeType=1) */}
            <div className="rounded-lg bg-base-200/60 p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-base-content/50">You receive</span>
                {tokenOut && account && (
                  <span className="text-xs text-base-content/50 flex items-center gap-1">
                    {tokenOutBalance && tokenOutBalance.value > 0 && (
                      <>
                        {fmtBalance(tokenOutBalance.value)}
                        {tokenOutBalance.balanceUSD > 0 && (
                          <span>{fmtUsd(tokenOutBalance.balanceUSD)}</span>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      className="text-base-content/30 hover:text-base-content/60 transition-colors"
                      onClick={() => refetchBalances()}
                      title="Refresh balances"
                    >
                      {isBalancesFetching ? (
                        <span className="loading loading-spinner w-2.5 h-2.5" />
                      ) : (
                        <svg
                          className="w-2.5 h-2.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 2v6h-6" />
                          <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                          <path d="M3 22v-6h6" />
                          <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
                        </svg>
                      )}
                    </button>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  className="input input-ghost text-2xl font-medium flex-1 p-0 h-auto focus:outline-none bg-transparent"
                  placeholder="0"
                  value={outputAmount}
                  onChange={(e) => {
                    const v = sanitizeAmountInput(e.target.value)
                    if (v !== null) handleOutputChange(v)
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm gap-1.5 shrink-0"
                  onClick={() => {
                    setTokenQuery('')
                    setTokenOutModalOpen(true)
                  }}
                >
                  {tokenOut ? (
                    <>
                      <Logo
                        src={tokenOut.logoURI}
                        alt={tokenOut.symbol}
                        fallbackText={tokenOut.symbol}
                        className="w-5 h-5 rounded-full object-contain token-logo"
                      />
                      <div className="flex flex-col items-start">
                        <span className="font-medium text-sm">{tokenOut.symbol}</span>
                      </div>
                    </>
                  ) : (
                    <span className="text-base-content/50">Select</span>
                  )}
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-4 h-4"
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
              </div>
              <div className="flex items-center justify-between mt-1">
                {(() => {
                  const amt = parseFloat(outputAmount)
                  const usd = amt > 0 && tokenOutPrice > 0 ? amt * tokenOutPrice : 0
                  return usd > 0 ? (
                    <div className="text-xs text-base-content/50">{fmtUsd(usd)}</div>
                  ) : null
                })()}
                {tokenOut && <div className="text-xs text-base-content/40">{tokenOut.name}</div>}
              </div>
            </div>

            {/* Insufficient balance warning */}
            {tokenIn &&
              inputAmount &&
              parseFloat(inputAmount) > 0 &&
              account &&
              (tokenInBalance
                ? compareAmountStrings(inputAmount, tokenInBalance.balance) > 0
                : false) && (
                <div className="text-xs text-warning flex items-center gap-1.5 px-1">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-4 h-4 shrink-0"
                  >
                    <path
                      fillRule="evenodd"
                      d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                      clipRule="evenodd"
                    />
                  </svg>
                  Insufficient {tokenIn.symbol} balance
                </div>
              )}

            {/* Slippage */}
            <div className="pt-1">
              <SlippageInput
                value={slippage}
                onChange={(v) => {
                  setSlippage(v)
                  reset()
                }}
              />
            </div>

            {/* Permit switch — asks the quote for a signature offer next to
                the approve; whether one comes back is per-token */}
            <div className="pt-1">
              <PermitToggle
                enabled={permitEnabled}
                disabled={!account || isSvmChain(chainId)}
                onChange={(v) => {
                  setPermitEnabled(v)
                  reset()
                }}
              />
            </div>

            {/* Loading indicator */}
            {loading && (
              <div className="flex items-center justify-center gap-2 py-1 text-xs text-base-content/50">
                <span className="loading loading-spinner loading-xs" />
                Fetching quotes...
              </div>
            )}

            {/* Error */}
            {error && <ErrorDisplay error={error} />}

            {/* Quotes list */}
            {quotes.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium">Quotes</span>
                {quotes.map((q, i) => (
                  <SwapQuoteCard
                    key={i}
                    quote={q}
                    index={i}
                    isSelected={selectedIndex === i}
                    onClick={() => selectQuote(i)}
                    inSymbol={tokenIn?.symbol}
                    outSymbol={tokenOut?.symbol}
                  />
                ))}
              </div>
            )}

            {/* USD value impact */}
            {swapUsdImpact && (
              <div className="rounded-lg border border-base-300 bg-base-200/40 px-2.5 py-2 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-base-content/60">You pay</span>
                  <span className="font-medium">{fmtUsd(swapUsdImpact.inputUsd)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-base-content/60">You receive</span>
                  <span className="font-medium">{fmtUsd(swapUsdImpact.outputUsd)}</span>
                </div>
                <div className="flex items-center justify-between border-t border-base-300 pt-1">
                  <span className="text-base-content/60">Price impact</span>
                  <span
                    className={`font-semibold ${swapUsdImpact.pct >= -0.1 ? 'text-success' : swapUsdImpact.pct >= -1 ? 'text-warning' : 'text-error'}`}
                  >
                    {swapUsdImpact.diff >= 0 ? '+' : ''}
                    {fmtUsd(swapUsdImpact.diff)} ({swapUsdImpact.pct >= 0 ? '+' : ''}
                    {swapUsdImpact.pct.toFixed(2)}%)
                  </span>
                </div>
              </div>
            )}

            {/* Permissions, and execute */}
            {selectedIndex !== null && (
              <div className="space-y-1.5">
                {!account ? (
                  <div className="w-full flex justify-center">
                    <WalletConnect chainId={chainId} />
                  </div>
                ) : isWrongChain ? (
                  <button
                    type="button"
                    className="btn btn-warning btn-sm w-full"
                    onClick={() => syncChain(Number(chainId))}
                  >
                    Switch Wallet Chain
                  </button>
                ) : (
                  <>
                    {/* Permit flow: offer → sign → the spliced quotes replace
                        these, with the approve permission gone */}
                    {permitApplied && <PermitAppliedChip />}
                    {!permitApplied && signatures.length > 0 && (
                      <PermitSignCard
                        offer={signatures[0]}
                        signing={signing}
                        onSign={signAndApplyPermit}
                      />
                    )}
                    {permitEnabled && signatures.length === 0 && !permitApplied && (
                      <PermitSkippedHint skipped={permitSkipped} />
                    )}
                    {batchSupported ? (
                      <BatchExecuteButton
                        steps={[
                          ...permissions.map((tx, i) => tx.description || `Approve ${i + 1}`),
                          'Execute Swap',
                        ]}
                        label="Execute Swap"
                        executing={executing}
                        needsUpgrade={batchNeedsUpgrade}
                        onExecute={executeAll}
                      />
                    ) : (
                      <>
                        {permissions.map((tx, i) => (
                          <button
                            key={`perm-${i}`}
                            type="button"
                            className="btn btn-outline btn-sm w-full"
                            onClick={() => executePermission(tx)}
                          >
                            {tx.description || 'Approve'}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="btn btn-success btn-sm w-full"
                          disabled={executing}
                          onClick={executeSwap}
                        >
                          {executing ? (
                            <>
                              <span className="loading loading-spinner loading-xs" />
                              Executing swap...
                            </>
                          ) : (
                            'Execute Swap'
                          )}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs w-full"
                      disabled={loading}
                      onClick={handleFetchQuote}
                    >
                      Refresh Quotes
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Token selector modals */}
      <TokenSelectorModal
        open={tokenInModalOpen}
        onClose={() => setTokenInModalOpen(false)}
        currency={tokenIn}
        onCurrencyChange={handleTokenInChange}
        query={tokenQuery}
        onQueryChange={setTokenQuery}
        excludeAddresses={excludeIn}
        showChainSelector={false}
        initialChainId={chainId}
      />
      <TokenSelectorModal
        open={tokenOutModalOpen}
        onClose={() => setTokenOutModalOpen(false)}
        currency={tokenOut}
        onCurrencyChange={handleTokenOutChange}
        query={tokenQuery}
        onQueryChange={setTokenQuery}
        excludeAddresses={excludeOut}
        showChainSelector={false}
        initialChainId={chainId}
      />
    </div>
  )
}
