import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { resolveConfig, MINTS } from './config.mjs';
import { MultiHopperClient, MultiHopperError } from './client.mjs';
import { verifyWebhookSignature } from './webhook.mjs';
import { calculateEconomics, buildTierTable } from './calculator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_HTML_PATH = path.join(__dirname, 'public', 'index.html');

function readRawBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseJsonBody(raw) {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new MultiHopperError('Invalid JSON request body', { status: 400, code: 'INVALID_JSON' });
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  res.end(body);
}

export function createServer(config = resolveConfig()) {
  const client = new MultiHopperClient({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
  });

  const webhookEvents = [];

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        const html = await readFile(PUBLIC_HTML_PATH, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/health') {
        sendJson(res, 200, {
          ok: true,
          env: config.env,
          baseUrl: config.baseUrl,
          apiKeyConfigured: Boolean(config.apiKey),
          webhookSecretConfigured: Boolean(config.webhookSecret),
          sourceWalletPubkey: config.sourceWalletPubkey || '',
          mints: MINTS,
          deadlineUtc: '2027-01-11T21:59:59.000Z',
          recentWebhookCount: webhookEvents.length,
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/roi') {
        const myVolumeUsd = Number(url.searchParams.get('myVolume') ?? 250_000);
        const top3CombinedVolumeUsd = Number(url.searchParams.get('top3Volume') ?? 1_500_000);
        const aggregateVolumeUsd = Number(url.searchParams.get('aggregateVolume') ?? 4_000_000);
        const inTop3 = url.searchParams.get('inTop3') !== 'false';
        const strictDraftTerms = url.searchParams.get('strictDraft') === 'true';

        sendJson(res, 200, {
          scenario: calculateEconomics({
            myVolumeUsd,
            top3CombinedVolumeUsd,
            aggregateVolumeUsd,
            inTop3,
            strictDraftTerms,
          }),
          tiers: buildTierTable(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/estimate') {
        const raw = await readRawBody(req);
        const payload = parseJsonBody(raw);
        const result = await client.estimateTransfer(payload);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/transfers') {
        const raw = await readRawBody(req);
        const payload = parseJsonBody(raw);
        const result = await client.createTransfer(payload, {
          idempotencyKey: req.headers['idempotency-key'],
        });
        sendJson(res, 200, result);
        return;
      }

      const getTransferMatch = url.pathname.match(/^\/api\/transfers\/([^/]+)$/);
      if (req.method === 'GET' && getTransferMatch) {
        const result = await client.getTransfer(decodeURIComponent(getTransferMatch[1]));
        sendJson(res, 200, result);
        return;
      }

      const prepareMatch = url.pathname.match(/^\/api\/transfers\/([^/]+)\/prepare$/);
      if (req.method === 'POST' && prepareMatch) {
        const result = await client.prepareTransfer(decodeURIComponent(prepareMatch[1]), {
          idempotencyKey: req.headers['idempotency-key'],
        });
        sendJson(res, 200, result);
        return;
      }

      const confirmMatch = url.pathname.match(/^\/api\/transfers\/([^/]+)\/confirm$/);
      if (req.method === 'POST' && confirmMatch) {
        const raw = await readRawBody(req);
        const body = parseJsonBody(raw);
        const result = await client.confirmBroadcast(decodeURIComponent(confirmMatch[1]), body, {
          idempotencyKey: req.headers['idempotency-key'],
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/webhooks') {
        const result = await client.listWebhooks();
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/webhooks/multihopper') {
        const raw = await readRawBody(req);
        const sigHeader =
          req.headers['x-multihopper-signature'] ||
          req.headers['x-webhook-signature'] ||
          req.headers['x-signature'] ||
          '';

        if (!config.webhookSecret) {
          sendJson(res, 503, { error: 'MH_WEBHOOK_SECRET not configured' });
          return;
        }
        if (!verifyWebhookSignature(raw, String(sigHeader), config.webhookSecret)) {
          sendJson(res, 401, { error: 'Invalid webhook signature' });
          return;
        }

        const event = parseJsonBody(raw);
        webhookEvents.unshift({ receivedAt: new Date().toISOString(), event });
        if (webhookEvents.length > 50) webhookEvents.pop();
        sendJson(res, 200, { received: true });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/webhooks/recent') {
        sendJson(res, 200, { events: webhookEvents });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof MultiHopperError) {
        sendJson(res, err.status >= 400 ? err.status : 502, {
          error: err.message,
          code: err.code,
          retryAfter: err.retryAfter,
          details: err.body,
        });
        return;
      }
      sendJson(res, 500, { error: err?.message || 'Internal error' });
    }
  });
}

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1] || '')) {
  const config = resolveConfig();
  const server = createServer(config);
  server.listen(config.port, config.host, () => {
    console.log(
      `OpsRoute MVP listening at http://${config.host}:${config.port} (env=${config.env}, apiKey=${config.apiKey ? 'set' : 'missing'})`
    );
  });
}
