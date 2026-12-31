/**
 * Optional Solana live signer adapter using @solana/web3.js.
 * Preserves any server partial signatures when signing VersionedTransaction (v0)
 * or legacy Transaction bundles returned by POST /transfers/:id/prepare.
 *
 * Usage:
 *   npm install @solana/web3.js
 *   const signer = await createSolanaSigner({ rpcUrl, secretKeyBytes });
 */
export async function createSolanaSigner({ rpcUrl, secretKeyBytes, commitment = 'confirmed' }) {
  if (!rpcUrl) throw new Error('rpcUrl is required');
  if (!secretKeyBytes) throw new Error('secretKeyBytes (Uint8Array) is required');

  let web3;
  try {
    web3 = await import('@solana/web3.js');
  } catch {
    throw new Error(
      '@solana/web3.js is not installed. Run `npm install @solana/web3.js` to enable live signing.'
    );
  }

  const { Connection, Keypair, Transaction, VersionedTransaction } = web3;
  const connection = new Connection(rpcUrl, commitment);
  const keypair = Keypair.fromSecretKey(secretKeyBytes);

  return {
    publicKey: keypair.publicKey.toBase58(),
    async signAndBroadcast(base64Tx, { versioned = true } = {}) {
      const raw = Buffer.from(base64Tx, 'base64');
      let serialized;

      if (versioned) {
        const tx = VersionedTransaction.deserialize(raw);
        // .sign([keypair]) adds our signature while preserving existing server partial signatures
        tx.sign([keypair]);
        serialized = tx.serialize();
      } else {
        const tx = Transaction.from(raw);
        tx.partialSign(keypair);
        serialized = tx.serialize();
      }

      const signature = await connection.sendRawTransaction(serialized, {
        skipPreflight: false,
        preflightCommitment: commitment,
      });
      await connection.confirmTransaction(signature, commitment);
      return signature;
    },
  };
}
