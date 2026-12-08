/**
 * KOKO Post-Quantum Cryptographic Engine (NIST FIPS 204 ML-DSA-44 & BLAKE3)
 * Production cryptographic layer backed by audited @noble/post-quantum ML-DSA-44
 * and spec-compliant BLAKE3 tree hashing.
 */

import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';

// ==========================================
// 1. BLAKE3 HASH IMPLEMENTATION (Spec-Compliant Pure TS)
// ==========================================

const IV = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const MSG_PERMUTATION = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];

const CHUNK_START = 1 << 0;
const CHUNK_END = 1 << 1;
const PARENT = 1 << 2;
const ROOT = 1 << 3;
const CHUNK_LEN = 1024;
const BLOCK_LEN = 64;

function rotr32(w: number, r: number): number {
  return (w >>> r) | (w << (32 - r));
}

function g(state: Uint32Array, a: number, b: number, c: number, d: number, mx: number, my: number) {
  state[a] = (state[a] + state[b] + mx) >>> 0;
  state[d] = rotr32(state[d] ^ state[a], 16);
  state[c] = (state[c] + state[d]) >>> 0;
  state[b] = rotr32(state[b] ^ state[c], 12);
  state[a] = (state[a] + state[b] + my) >>> 0;
  state[d] = rotr32(state[d] ^ state[a], 8);
  state[c] = (state[c] + state[d]) >>> 0;
  state[b] = rotr32(state[b] ^ state[c], 7);
}

function round(state: Uint32Array, m: Uint32Array) {
  g(state, 0, 4, 8, 12, m[0], m[1]);
  g(state, 1, 5, 9, 13, m[2], m[3]);
  g(state, 2, 6, 10, 14, m[4], m[5]);
  g(state, 3, 7, 11, 15, m[6], m[7]);
  g(state, 0, 5, 10, 15, m[8], m[9]);
  g(state, 1, 6, 11, 12, m[10], m[11]);
  g(state, 2, 7, 8, 13, m[12], m[13]);
  g(state, 3, 4, 9, 14, m[14], m[15]);
}

export class Blake3 {
  private static stateBuf = new Uint32Array(16);
  private static mBuf = new Uint32Array(16);
  private static mPrimeBuf = new Uint32Array(16);
  private static parentBlockBuf = new Uint8Array(64);

  private static compress(
    cv: Uint32Array,
    block: Uint8Array,
    counter: number,
    blockLen: number,
    flags: number
  ): Uint32Array {
    const state = this.stateBuf;
    for (let i = 0; i < 8; i++) state[i] = cv[i];
    for (let i = 8; i < 12; i++) state[i] = IV[i - 8];
    state[12] = counter >>> 0;
    state[13] = Math.floor(counter / 0x100000000) >>> 0;
    state[14] = blockLen;
    state[15] = flags;

    const m = this.mBuf;
    const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
    const words = Math.min(16, (blockLen + 3) >>> 2);
    for (let i = 0; i < words; i++) {
      const base = i * 4;
      if (base + 3 < blockLen) {
        m[i] = view.getUint32(base, true);
      } else {
        let w = 0;
        for (let b = 0; b < 4 && base + b < blockLen; b++) {
          w |= block[base + b] << (b * 8);
        }
        m[i] = w >>> 0;
      }
    }
    for (let i = words; i < 16; i++) m[i] = 0;

    const mPrime = this.mPrimeBuf;
    for (let i = 0; i < 16; i++) mPrime[i] = m[i];

    for (let r = 0; r < 7; r++) {
      round(state, mPrime);
      const n0 = mPrime[MSG_PERMUTATION[0]];
      const n1 = mPrime[MSG_PERMUTATION[1]];
      const n2 = mPrime[MSG_PERMUTATION[2]];
      const n3 = mPrime[MSG_PERMUTATION[3]];
      const n4 = mPrime[MSG_PERMUTATION[4]];
      const n5 = mPrime[MSG_PERMUTATION[5]];
      const n6 = mPrime[MSG_PERMUTATION[6]];
      const n7 = mPrime[MSG_PERMUTATION[7]];
      const n8 = mPrime[MSG_PERMUTATION[8]];
      const n9 = mPrime[MSG_PERMUTATION[9]];
      const n10 = mPrime[MSG_PERMUTATION[10]];
      const n11 = mPrime[MSG_PERMUTATION[11]];
      const n12 = mPrime[MSG_PERMUTATION[12]];
      const n13 = mPrime[MSG_PERMUTATION[13]];
      const n14 = mPrime[MSG_PERMUTATION[14]];
      const n15 = mPrime[MSG_PERMUTATION[15]];

      mPrime[0] = n0; mPrime[1] = n1; mPrime[2] = n2; mPrime[3] = n3;
      mPrime[4] = n4; mPrime[5] = n5; mPrime[6] = n6; mPrime[7] = n7;
      mPrime[8] = n8; mPrime[9] = n9; mPrime[10] = n10; mPrime[11] = n11;
      mPrime[12] = n12; mPrime[13] = n13; mPrime[14] = n14; mPrime[15] = n15;
    }

    const outCv = new Uint32Array(8);
    for (let i = 0; i < 8; i++) {
      outCv[i] = (state[i] ^ state[i + 8]) >>> 0;
    }
    return outCv;
  }

  private static compressChunk(chunkData: Uint8Array, chunkCounter: number, isSingleChunkRoot: boolean): Uint32Array {
    const cv = new Uint32Array(IV);
    const numBlocks = chunkData.length === 0 ? 1 : Math.ceil(chunkData.length / BLOCK_LEN);

    for (let b = 0; b < numBlocks; b++) {
      const start = b * BLOCK_LEN;
      const end = Math.min(chunkData.length, start + BLOCK_LEN);
      const block = chunkData.subarray(start, end);
      const blockLen = end - start;

      let flags = 0;
      if (b === 0) flags |= CHUNK_START;
      if (b === numBlocks - 1) {
        flags |= CHUNK_END;
        if (isSingleChunkRoot) flags |= ROOT;
      }

      // BLAKE3 uses the chunkCounter (not block index) for every block in the chunk
      const res = this.compress(cv, block, chunkCounter, blockLen, flags);
      cv.set(res);
    }

    return cv;
  }

  private static parentCv(left: Uint32Array, right: Uint32Array, isRoot: boolean): Uint32Array {
    const block = this.parentBlockBuf;
    const view = new DataView(block.buffer);
    for (let i = 0; i < 8; i++) view.setUint32(i * 4, left[i], true);
    for (let i = 0; i < 8; i++) view.setUint32((8 + i) * 4, right[i], true);
    const flags = PARENT | (isRoot ? ROOT : 0);
    return this.compress(IV, block, 0, BLOCK_LEN, flags);
  }

  public static hash(input: Uint8Array): Uint8Array {
    const out = new Uint8Array(32);

    if (input.length <= CHUNK_LEN) {
      const rootCv = this.compressChunk(input, 0, true);
      const outView = new DataView(out.buffer);
      for (let i = 0; i < 8; i++) outView.setUint32(i * 4, rootCv[i], true);
      return out;
    }

    // Multi-chunk Merkle tree compression per BLAKE3 specification
    const cvStack: Uint32Array[] = [];
    const numChunks = Math.ceil(input.length / CHUNK_LEN);

    for (let chunkIdx = 0; chunkIdx < numChunks; chunkIdx++) {
      const start = chunkIdx * CHUNK_LEN;
      const end = Math.min(input.length, start + CHUNK_LEN);
      const chunkCv = this.compressChunk(input.subarray(start, end), chunkIdx, false);
      cvStack.push(chunkCv);

      // Merge completed subtrees when trailing bits of (chunkIdx + 1) are zero,
      // except leave final merges for the root pass if it's the last chunk.
      if (chunkIdx < numChunks - 1) {
        let totalChunks = chunkIdx + 1;
        while ((totalChunks & 1) === 0) {
          const right = cvStack.pop()!;
          const left = cvStack.pop()!;
          cvStack.push(this.parentCv(left, right, false));
          totalChunks >>>= 1;
        }
      }
    }

    while (cvStack.length > 1) {
      const right = cvStack.pop()!;
      const left = cvStack.pop()!;
      const isRoot = cvStack.length === 0;
      cvStack.push(this.parentCv(left, right, isRoot));
    }

    const rootCv = cvStack[0];
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) {
      outView.setUint32(i * 4, rootCv[i], true);
    }
    return out;
  }

  public static hex(input: Uint8Array): string {
    const digest = this.hash(input);
    return Array.from(digest).map(b => b.toString(16).padStart(2, '0')).join('');
  }
}

// =======================================================
// 2. NIST FIPS 204 ML-DSA-44 ENGINE (@noble/post-quantum)
// =======================================================

export interface MLDSAPublicKey {
  encoded: Uint8Array; // 1312 bytes
}

export interface MLDSAPrivateKey {
  encoded: Uint8Array; // 2560 bytes
  publicKey: MLDSAPublicKey;
}

export interface MLDSASignature {
  encoded: Uint8Array; // 2420 bytes
}

export class MLDSA44Engine {
  public static generateKeyPair(seed?: Uint8Array): { publicKey: MLDSAPublicKey; privateKey: MLDSAPrivateKey } {
    const keys = seed && seed.length === 32 ? ml_dsa44.keygen(seed) : ml_dsa44.keygen();
    const publicKey: MLDSAPublicKey = {
      encoded: keys.publicKey,
    };
    const privateKey: MLDSAPrivateKey = {
      encoded: keys.secretKey,
      publicKey,
    };
    return { publicKey, privateKey };
  }

  public static sign(message: Uint8Array, privateKey: MLDSAPrivateKey | Uint8Array): MLDSASignature {
    const skBytes = privateKey instanceof Uint8Array ? privateKey : privateKey.encoded;
    const sigBytes = ml_dsa44.sign(message, skBytes);
    return {
      encoded: sigBytes,
    };
  }

  public static verify(
    message: Uint8Array,
    signature: MLDSASignature | Uint8Array,
    publicKey: MLDSAPublicKey | Uint8Array
  ): boolean {
    const sigBytes = signature instanceof Uint8Array ? signature : signature.encoded;
    const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.encoded;

    if (sigBytes.length !== 2420 || pkBytes.length !== 1312) {
      return false;
    }

    try {
      return ml_dsa44.verify(sigBytes, message, pkBytes);
    } catch {
      return false;
    }
  }
}
