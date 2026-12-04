import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { uuid } from 'expo';

function fillRandomValues<T extends ArrayBufferView>(array: T): T {
  const output = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let written = 0;
  while (written < output.length) {
    const bytes = hexToBytes(uuid.v4().replace(/-/g, ''));
    for (const [index, byte] of bytes.entries()) {
      // UUID v4 reserves bits in these two bytes.
      if (index === 6 || index === 8) {
        continue;
      }
      output[written++] = byte;
      if (written === output.length) {
        break;
      }
    }
  }
  return array;
}

// Supabase uses Web Crypto for S256. Expo core supplies secure UUIDs on native.
export function prepareNativePkce() {
  const nativeCrypto = globalThis.crypto ?? ({} as Crypto);

  if (!nativeCrypto.getRandomValues) {
    Object.defineProperty(nativeCrypto, 'getRandomValues', { value: fillRandomValues });
  }

  if (!nativeCrypto.subtle?.digest) {
    const subtle = nativeCrypto.subtle ?? ({} as SubtleCrypto);
    Object.defineProperty(subtle, 'digest', {
      value: async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name.toUpperCase() !== 'SHA-256') {
          throw new Error('Unsupported digest algorithm for the native PKCE flow');
        }
        const bytes = data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        return sha256(bytes).buffer;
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
