import { isSolAddr, isSvmChain } from './address'
import { isAddress, type Address } from 'viem'

/**
 * Is `address` an address on `chainId`'s VM? A 0x address on an EVM chain
 * (or when no chain is given), a base58 pubkey on Solana.
 */
export const isValidAddress = (address: string, chainId?: string): boolean => {
  if (!address || typeof address !== 'string') {
    return false
  }

  return isSvmChain(chainId) ? isSolAddr(address) : isAddress(address)
}

export const validateAndChecksumAddress = (address: string): Address | null => {
  if (!isAddress(address)) {
    return null
  }

  try {
    return address as Address
  } catch {
    return null
  }
}

export const isEmptyAddress = (address: string): boolean => {
  return !address || address.trim() === ''
}
