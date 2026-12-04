import { useState, useCallback } from 'react'
import { Address, Hex } from 'viem'
import { useWalletClient } from 'wagmi'
import { useSyncChain } from './useSyncChain'
import { useLendingQueryRefresh } from './useLendingQueryRefresh'
import { getIndependentPublicClient } from '../lib/lib-utils'
import { waitForSolSignature } from '../lib/lib-utils/solRpc'
import { isSvmTx, type ApiPermission } from '../sdk/http'
import { base58Encode } from '../utils/address'
import { solSignAndSend } from '../wallet/solana'

/**
 * One backend-built step: `{to, data, value}` on EVM, a serialized
 * transaction on Solana (`isSvmTx`). Human label on permission / setup steps.
 */
export type LendingTx = ApiPermission

interface SendResult {
  ok: boolean
  error?: string
  hash?: string
}

const EXPIRED =
  'The transaction expired before it was sent — a Solana transaction lives about 90 seconds. Start the action again to build a fresh one.'

/** base64 → bytes, without pulling a Buffer polyfill in. */
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

export function useSendLendingTransaction(params: { chainId: string; account?: string }) {
  const { chainId, account } = params
  const { data: walletClient } = useWalletClient()
  const { syncChain } = useSyncChain()
  const { refreshAfterTx } = useLendingQueryRefresh({ chainId, account })

  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const clearError = useCallback(() => setError(null), [])

  /**
   * Solana: the wallet signs AND broadcasts, then the signature is polled to
   * `confirmed`. A blob past its `expiresAt` is refused up front — it would
   * only fail in the wallet — and an expiry reported by the wallet gets the
   * same message: the fix is always a fresh build, never a resend.
   */
  const sendSvm = useCallback(
    async (tx: LendingTx & { transaction: string }): Promise<SendResult> => {
      if (tx.expiresAt && Date.parse(tx.expiresAt) <= Date.now()) {
        setError(EXPIRED)
        return { ok: false, error: EXPIRED }
      }
      setSending(true)
      setError(null)
      try {
        const hash = base58Encode(await solSignAndSend(fromBase64(tx.transaction)))
        try {
          await waitForSolSignature(hash)
        } catch (statusErr) {
          // Landed with an error: that is the transaction failing, not the poll.
          if (/failed on chain/.test((statusErr as Error).message)) throw statusErr
          console.warn('Signature polling failed:', statusErr)
        }
        refreshAfterTx()
        return { ok: true, hash }
      } catch (e: any) {
        const raw = e?.message ?? 'Transaction failed'
        const msg = /expired|block ?height|blockhash/i.test(raw) ? EXPIRED : raw
        console.error('Transaction failed:', e)
        setError(msg)
        return { ok: false, error: msg }
      } finally {
        setSending(false)
      }
    },
    [refreshAfterTx]
  )

  const send = useCallback(
    async (tx: LendingTx): Promise<SendResult> => {
      if (isSvmTx(tx)) return sendSvm(tx)

      if (!walletClient) {
        const msg = 'Wallet not connected'
        setError(msg)
        return { ok: false, error: msg }
      }

      setSending(true)
      setError(null)

      try {
        const synced = await syncChain(chainId)
        if (!synced) {
          const msg = `Failed to switch to chain ${chainId}`
          setError(msg)
          return { ok: false, error: msg }
        }

        const hash = await walletClient.sendTransaction({
          to: tx.to as Address,
          data: tx.data as Hex,
          value: BigInt(tx.value || 0),
        })

        try {
          const publicClient = getIndependentPublicClient(chainId)
          if (publicClient) {
            await publicClient.waitForTransactionReceipt({
              hash,
              confirmations: 2,
              pollingInterval: 4_000,
            })
          }
        } catch (receiptErr) {
          // Receipt polling can fail on some RPCs; continue to invalidate anyway
          console.warn('Receipt polling failed:', receiptErr)
        }

        refreshAfterTx()
        return { ok: true, hash }
      } catch (e: any) {
        const msg = e.shortMessage ?? e.message ?? 'Transaction failed'
        console.error('Transaction failed:', e)
        setError(msg)
        return { ok: false, error: msg }
      } finally {
        setSending(false)
      }
    },
    [walletClient, chainId, syncChain, refreshAfterTx, sendSvm]
  )

  return { send, sending, error, clearError }
}
