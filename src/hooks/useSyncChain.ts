import { useCallback } from 'react'
import { useSwitchChain, useAccount } from 'wagmi'
import { useToast } from '../components/common/ToastHost'
import { isSvmChain } from '../utils/address'

/**
 * Reconciles the EVM wallet's network with the chain being acted on.
 *
 * Solana has no network to switch — its wallet is a separate connection that
 * only ever talks mainnet — so on `solana` the wallet is always "on chain"
 * and `syncChain` is a no-op that succeeds.
 */
export function useSyncChain() {
  const { chainId: currentChainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const toast = useToast()
  const syncChain = useCallback(
    async (targetChainId: number | string) => {
      if (isSvmChain(String(targetChainId))) return true
      const target = Number(targetChainId)
      if (currentChainId === target) return true

      try {
        await switchChainAsync({ chainId: target })
        return true
      } catch (err) {
        toast.showError(`Please switch to chain ${target}`)
        return false
      }
    },
    [currentChainId, switchChainAsync, toast]
  )

  /** Is the wallet that signs on `chainId` already there? Always true on Solana. */
  const isOnChain = useCallback(
    (chainId: string) => isSvmChain(chainId) || currentChainId === Number(chainId),
    [currentChainId]
  )

  return { syncChain, isOnChain, currentChainId }
}
