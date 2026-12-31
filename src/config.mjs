export const ENVIRONMENTS = Object.freeze({
  devnet: {
    name: 'devnet',
    baseUrl: 'https://devnet.multihopper.com/api/v1',
    keyPrefix: 'mh_test_',
    defaultRpc: 'https://api.devnet.solana.com',
  },
  mainnet: {
    name: 'mainnet',
    baseUrl: 'https://multihopper.com/api/v1',
    keyPrefix: 'mh_live_',
    defaultRpc: 'https://api.mainnet-beta.solana.com',
  },
});

export const MINTS = Object.freeze({
  WSOL: 'So11111111111111111111111111111111111111112',
  USDC_MAINNET: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  USDC_DEVNET: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
});

export const IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9._-]{8,64}$/;
export const MAX_MULTISEND_DESTINATIONS = 20;

export function resolveConfig(env = process.env) {
  const mode = (env.MH_ENV || 'devnet').toLowerCase();
  if (!ENVIRONMENTS[mode]) {
    throw new Error(`Invalid MH_ENV "${mode}". Expected "devnet" or "mainnet".`);
  }
  const preset = ENVIRONMENTS[mode];
  const baseUrl = (env.MH_BASE_URL || preset.baseUrl).replace(/\/+$/, '');
  const apiKey = env.MH_API_KEY || '';

  const rawPort = Number(env.PORT || 3847);

  return {
    env: mode,
    baseUrl,
    keyPrefix: preset.keyPrefix,
    apiKey,
    webhookSecret: env.MH_WEBHOOK_SECRET || '',
    host: env.HOST || '127.0.0.1',
    port: Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 3847,
    solanaRpcUrl: env.SOLANA_RPC_URL || preset.defaultRpc,
    sourceWalletPubkey: env.SOURCE_WALLET_PUBKEY || '',
  };
}
