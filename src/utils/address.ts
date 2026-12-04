import { SOLANA_CHAIN_ID } from '../config/flags'

/**
 * Addresses across two VMs.
 *
 * An EVM address is 20 bytes of hex behind `0x`, case-insignificant. A Solana
 * address is the base58 of 32 bytes, and its case IS the value: lower-casing
 * one names a different account. So an address that is sent to the API, or
 * used as a key against API data, goes through `normAddr`, which lowers only
 * the hex shape and is the identity on base58.
 *
 * The VM split happens on the chain id: `solana` is a string id, every EVM
 * chain is a number in a string.
 */

/** An EVM chain id is a number in a string; everything else (today: `solana`) is not a wagmi chain. */
export const isEvmChain = (chainId: string | undefined): boolean =>
  !!chainId && /^\d+$/.test(chainId)
export const isSvmChain = (chainId: string | undefined): boolean => chainId === SOLANA_CHAIN_ID

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const B58_INDEX: Record<string, number> = {}
for (let i = 0; i < B58.length; i++) B58_INDEX[B58[i]] = i

/** Base58 → bytes, or null when a character is outside the alphabet. */
export function base58Decode(s: string): Uint8Array | null {
  if (!s) return null
  const bytes: number[] = []
  for (const ch of s) {
    let carry = B58_INDEX[ch]
    if (carry === undefined) return null
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58
      bytes[j] = carry & 0xff
      carry >>= 8
    }
    while (carry > 0) {
      bytes.push(carry & 0xff)
      carry >>= 8
    }
  }
  for (const ch of s) {
    if (ch === '1') bytes.push(0)
    else break
  }
  return new Uint8Array(bytes.reverse())
}

export function base58Encode(bytes: Uint8Array): string {
  const digits: number[] = []
  for (const b of bytes) {
    let carry = b
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8
      digits[j] = carry % 58
      carry = (carry / 58) | 0
    }
    while (carry > 0) {
      digits.push(carry % 58)
      carry = (carry / 58) | 0
    }
  }
  let out = ''
  for (const b of bytes) {
    if (b === 0) out += '1'
    else break
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]]
  return out
}

export const isEvmAddr = (a: string | undefined): a is string =>
  !!a && /^0x[0-9a-fA-F]{40}$/.test(a)

/** A Solana pubkey: base58 that decodes to exactly 32 bytes. The length gate keeps ordinary words out before decoding. */
export const isSolAddr = (a: string | undefined): a is string =>
  !!a && a.length >= 32 && a.length <= 44 && base58Decode(a)?.length === 32

/** Is `a` an address of the VM `chainId` runs? */
export const isAddrOn = (chainId: string | undefined, a: string | undefined): boolean =>
  isSvmChain(chainId) ? isSolAddr(a) : isEvmAddr(a)

/**
 * The canonical spelling of an address (or any address-like key): hex is
 * lower-cased, base58 — and anything that is not an address — is kept as is.
 */
export const normAddr = <T extends string | undefined | null>(a: T): T =>
  a && /^0x[0-9a-fA-F]*$/.test(a) ? (a.toLowerCase() as T) : a
