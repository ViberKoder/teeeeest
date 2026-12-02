import type { WalletProvider } from '../provider/types';

/**
 * The bot does not pay network fees (owner's decision): a player pays their own from TON in their wallet. Kept as a stub so the
 * callers stay simple; it always answers "no help", and the caller shows how much TON is needed.
 */
export async function askForGas(_provider: WalletProvider, _need = 0n): Promise<boolean> {
  return false;
}
