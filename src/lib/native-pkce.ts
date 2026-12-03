import { CryptoDigestAlgorithm, digest, getRandomValues } from 'expo-crypto';

// Supabase uses Web Crypto for S256. Expo supplies the native primitives on Hermes.
export function prepareNativePkce() {
  const nativeCrypto = globalThis.crypto ?? ({} as Crypto);

  if (!nativeCrypto.getRandomValues) {
    Object.defineProperty(nativeCrypto, 'getRandomValues', { value: getRandomValues });
  }

  if (!nativeCrypto.subtle?.digest) {
    const subtle = nativeCrypto.subtle ?? ({} as SubtleCrypto);
    Object.defineProperty(subtle, 'digest', {
      value: async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name.toUpperCase() !== 'SHA-256') {
          throw new Error('Unsupported digest algorithm for the native PKCE flow');
        }
        return digest(CryptoDigestAlgorithm.SHA256, data);
      },
    });
    if (!nativeCrypto.subtle) {
      Object.defineProperty(nativeCrypto, 'subtle', { value: subtle });
    }
  }

  if (!globalThis.crypto) {
    Object.defineProperty(globalThis, 'crypto', { value: nativeCrypto, configurable: true });
  }
}
