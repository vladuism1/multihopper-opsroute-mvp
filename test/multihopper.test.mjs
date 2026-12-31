import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MultiHopperClient,
  MultiHopperError,
  formatAmountTokens,
  validateIdempotencyKey,
  validateTransferPayload,
} from '../src/client.mjs';
import { executeTransferLifecycle } from '../src/lifecycle.mjs';
import { verifyWebhookSignature, signWebhookPayload } from '../src/webhook.mjs';
import {
  calculatePool,
  calculateEconomics,
  qualifyingVolumeFromFees,
} from '../src/calculator.mjs';
import { MINTS, resolveConfig } from '../src/config.mjs';
import { createServer } from '../src/server.mjs';

test('validateIdempotencyKey enforces 8-64 safe chars', () => {
  assert.equal(validateIdempotencyKey('ops_route-001.ok'), 'ops_route-001.ok');
  assert.throws(() => validateIdempotencyKey('short'), { code: 'MH_070' });
  assert.throws(() => validateIdempotencyKey('bad key with spaces'), { code: 'MH_070' });
});

test('validateTransferPayload catches MH_018 overlap & Multi-Send mismatches', () => {
  // sender in intermediate hop
  assert.throws(
    () =>
      validateTransferPayload({
        sourceOwner: 'SenderA',
        recipientWallet: 'DestB',
        tokenMint: MINTS.USDC_MAINNET,
        tokenDecimals: 6,
        amountRaw: '1000000',
        route: { hops: [{ wallet: 'SenderA', waitSeconds: 0 }] },
      }),
    { code: 'MH_018' }
  );

  // destination sum mismatch
  assert.throws(
    () =>
      validateTransferPayload({
        sourceOwner: 'SenderA',
        tokenMint: MINTS.USDC_MAINNET,
        tokenDecimals: 6,
        amountRaw: '1000000',
        destinations: [
          { wallet: 'DestB', amountRaw: '600000' },
          { wallet: 'DestC', amountRaw: '300000' },
        ],
      }),
    { code: 'MH_018' }
  );

  // valid Multi-Send passes
  assert.doesNotThrow(() =>
    validateTransferPayload({
      sourceOwner: 'SenderA',
      tokenMint: MINTS.USDC_MAINNET,
      tokenDecimals: 6,
      amountRaw: '1000000',
      destinations: [
        { wallet: 'DestB', amountRaw: '600000' },
        { wallet: 'DestC', amountRaw: '400000' },
      ],
      route: { hops: [{ wallet: 'HopX', waitSeconds: 30 }] },
    })
  );
});

test('MultiHopperClient surfaces structured MH_004 with Retry-After', async () => {
  const mockFetch = async () =>
    new Response(JSON.stringify({ code: 'MH_004', message: 'Rate limit exceeded' }), {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '12' },
    });

  const client = new MultiHopperClient({
    baseUrl: 'https://devnet.multihopper.com/api/v1',
    apiKey: 'mh_test_dummy',
    fetchImpl: mockFetch,
  });

  await assert.rejects(() => client.getTransfer('tr_123'), (err) => {
    assert.ok(err instanceof MultiHopperError);
    assert.equal(err.status, 429);
    assert.equal(err.code, 'MH_004');
    assert.equal(err.retryAfter, 12);
    return true;
  });
});

test('executeTransferLifecycle enforces two-call confirm-broadcast and polls past awaiting_signature', async () => {
  const calls = [];
  let pollCount = 0;

  const mockFetch = async (url, init) => {
    const pathname = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, pathname, body, hasIdem: Boolean(init.headers['Idempotency-Key']) });

    if (pathname.endsWith('/transfers/estimate')) {
      return new Response(JSON.stringify({ tier: 'standard', percentFeeBps: 50 }), { status: 200 });
    }
    if (pathname.endsWith('/transfers') && init.method === 'POST') {
      return new Response(JSON.stringify({ id: 'tr_999', status: 'quote' }), { status: 200 });
    }
    if (pathname.endsWith('/prepare')) {
      return new Response(
        JSON.stringify({
          preparedTxs: {
            keeperFundingTx: 'keeper_b64',
            routeInitTxs: ['route_b64_0'],
            orchestratorInitTx: 'orch_b64',
            sessionInitTxs: ['sess_b64_0'],
            dispersionInitTxs: ['disp_b64_0'],
          },
          resume: { nothingToDo: false, routeAlreadyDeployed: false },
        }),
        { status: 200 }
      );
    }
    if (pathname.endsWith('/confirm-broadcast')) {
      if (body.keeperFundingSignature) {
        return new Response(JSON.stringify({ transfer: { status: 'awaiting_signature' } }), { status: 200 });
      }
      // simulate HTTP 200 lagging on awaiting_signature
      return new Response(JSON.stringify({ transfer: { status: 'awaiting_signature' } }), { status: 200 });
    }
    if (pathname.endsWith('/transfers/tr_999') && init.method === 'GET') {
      pollCount += 1;
      const status = pollCount >= 2 ? 'processing' : 'awaiting_signature';
      return new Response(JSON.stringify({ transfer: { id: 'tr_999', status } }), { status: 200 });
    }
    throw new Error(`Unexpected call: ${pathname}`);
  };

  const client = new MultiHopperClient({
    baseUrl: 'https://devnet.multihopper.com/api/v1',
    apiKey: 'mh_test_dummy',
    fetchImpl: mockFetch,
  });

  const signedOrder = [];
  const signer = {
    async signAndBroadcast(_b64, meta) {
      signedOrder.push(meta.group);
      return `sig_${meta.group}_${meta.index}`;
    },
  };

  const result = await executeTransferLifecycle({
    client,
    signer,
    pollAttempts: 3,
    pollIntervalMs: 0,
    payload: {
      sourceOwner: 'SenderA',
      tokenMint: MINTS.USDC_DEVNET,
      tokenDecimals: 6,
      amountRaw: '2000000',
      destinations: [
        { wallet: 'DestB', amountRaw: '1000000' },
        { wallet: 'DestC', amountRaw: '1000000' },
      ],
    },
  });

  assert.deepEqual(signedOrder, [
    'keeperFundingTx',
    'routeInitTxs',
    'orchestratorInitTx',
    'sessionInitTxs',
    'dispersionInitTxs',
  ]);
  const confirmCalls = calls.filter((c) => c.pathname.endsWith('/confirm-broadcast'));
  assert.equal(confirmCalls.length, 2);
  assert.equal(confirmCalls[0].body.keeperFundingSignature, 'sig_keeperFundingTx_0');
  assert.deepEqual(confirmCalls[1].body.dispersionInitSignatures, ['sig_dispersionInitTxs_0']);
  assert.equal(result.status, 'processing');
  assert.equal(pollCount, 2);
});

test('webhook HMAC-SHA256 verification uses raw bytes and rejects tampering', () => {
  const secret = 'whsec_test_secret_123';
  const raw = Buffer.from('{"id":"tr_1","status":"completed"}', 'utf8');
  const sig = signWebhookPayload(raw, secret, { prefix: true });

  assert.equal(verifyWebhookSignature(raw, sig, secret), true);
  assert.equal(verifyWebhookSignature(raw, signWebhookPayload(raw, secret, { prefix: false }), secret), true);
  assert.equal(verifyWebhookSignature(Buffer.from('{"id":"tr_1","status":"failed"}', 'utf8'), sig, secret), false);
  assert.equal(verifyWebhookSignature(raw, 'sha256=bad', secret), false);
  assert.equal(verifyWebhookSignature(raw, sig, ''), false);
});

test('ROI calculator matches Superteam Earn checkpoints exactly', () => {
  assert.equal(calculatePool(1_000_000, { strictDraftTerms: true }), 0);
  assert.equal(calculatePool(1_000_000, { strictDraftTerms: false }), 5_000);
  assert.equal(calculatePool(2_000_000, { strictDraftTerms: true }), 5_000);
  assert.equal(calculatePool(4_000_000, { strictDraftTerms: true }), 10_000);
  assert.equal(calculatePool(8_000_000, { strictDraftTerms: true }), 20_000);
  assert.equal(calculatePool(11_000_000, { strictDraftTerms: true }), 27_000);
  assert.equal(calculatePool(20_000_000, { strictDraftTerms: true }), 50_000);
  assert.equal(calculatePool(30_000_000, { strictDraftTerms: true }), 50_000);

  assert.equal(qualifyingVolumeFromFees(2_500), 1_000_000);

  const subFloor = calculateEconomics({
    myVolumeUsd: 99_999,
    top3CombinedVolumeUsd: 500_000,
    aggregateVolumeUsd: 2_000_000,
  });
  assert.equal(subFloor.qualifies, false);
  assert.equal(subFloor.estimatedPrizeUsd, 0);

  const fortyPct = calculateEconomics({
    myVolumeUsd: 400_000,
    top3CombinedVolumeUsd: 1_000_000,
    aggregateVolumeUsd: 4_000_000,
  });
  assert.equal(fortyPct.integratorRevenueUsd, 1_000);
  assert.equal(fortyPct.estimatedPrizeUsd, 4_000);
  assert.equal(fortyPct.totalGrossUsd, 5_000);
});

test('resolveConfig respects HOST override and server handles bad JSON safely', async () => {
  assert.equal(resolveConfig({}).host, '127.0.0.1');
  assert.equal(resolveConfig({ HOST: '0.0.0.0', PORT: '9000' }).host, '0.0.0.0');
  assert.equal(resolveConfig({ PORT: '9000' }).port, 9000);

  const srv = createServer({
    env: 'devnet',
    baseUrl: 'https://devnet.multihopper.com/api/v1',
    apiKey: 'mh_test_secret_never_leak',
    webhookSecret: 'whsec_test',
    host: '127.0.0.1',
    port: 0,
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const { port } = srv.address();
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    const healthText = await healthRes.text();
    assert.equal(healthText.includes('mh_test_secret_never_leak'), false);

    const badJson = await fetch(`http://127.0.0.1:${port}/api/estimate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not-valid-json',
    });
    assert.equal(badJson.status, 400);
    const errBody = await badJson.json();
    assert.equal(errBody.code, 'INVALID_JSON');

    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(htmlRes.status, 200);
  } finally {
    srv.close();
  }
});

test('formatAmountTokens formats exact BigInt decimals and createTransfer attaches it', async () => {
  assert.equal(formatAmountTokens('20000000', 6), '20');
  assert.equal(formatAmountTokens('1500000', 6), '1.5');
  assert.equal(formatAmountTokens('500000000', 9), '0.5');
  assert.equal(formatAmountTokens('1000000000000000001', 18), '1.000000000000000001');

  let capturedBody = null;
  const mockFetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: 42, status: 'quote' }), { status: 200 });
  };
  const client = new MultiHopperClient({
    baseUrl: 'https://devnet.multihopper.com/api/v1',
    apiKey: 'mh_test_dummy',
    fetchImpl: mockFetch,
  });
  await client.createTransfer({
    sourceOwner: 'SenderA',
    recipientWallet: 'DestB',
    tokenMint: MINTS.USDC_DEVNET,
    tokenDecimals: 6,
    amountRaw: '20000000',
  });
  assert.equal(capturedBody.amountTokens, '20');
});
