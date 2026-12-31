import { randomUUID } from 'node:crypto';
import { IDEMPOTENCY_KEY_RE, MAX_MULTISEND_DESTINATIONS } from './config.mjs';

export class MultiHopperError extends Error {
  constructor(message, { status = 0, code = null, retryAfter = null, body = null } = {}) {
    super(message);
    this.name = 'MultiHopperError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.body = body;
  }
}

export function generateIdempotencyKey(prefix = 'mh') {
  return `${prefix}_${randomUUID()}`.slice(0, 64);
}

/**
 * Exact BigInt formatter turning atomic units + decimals into a decimal token string
 * (e.g. ("20000000", 6) -> "20", ("1500000", 6) -> "1.5").
 */
export function formatAmountTokens(amountRaw, tokenDecimals) {
  const raw = BigInt(amountRaw);
  const decimals = Number(tokenDecimals);
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new MultiHopperError('tokenDecimals must be a non-negative integer', {
      status: 400,
      code: 'MH_018',
    });
  }
  if (decimals === 0) return raw.toString();
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function validateIdempotencyKey(key) {
  if (!IDEMPOTENCY_KEY_RE.test(String(key || ''))) {
    throw new MultiHopperError(
      'Idempotency-Key must be 8-64 chars matching [a-zA-Z0-9._-]',
      { status: 400, code: 'MH_070' }
    );
  }
  return key;
}

/**
 * Client-side pre-flight validation matching MultiHopper MH_018 & Multi-Send constraints.
 * Prevents wasting API calls on obvious structural violations.
 */
export function validateTransferPayload(payload) {
  const errors = [];

  if (!payload || typeof payload !== 'object') {
    throw new MultiHopperError('Transfer payload must be an object', { status: 400, code: 'MH_018' });
  }
  if (!payload.sourceOwner || typeof payload.sourceOwner !== 'string') {
    errors.push('sourceOwner is required');
  }
  if (!payload.tokenMint || typeof payload.tokenMint !== 'string') {
    errors.push('tokenMint is required');
  }
  if (!Number.isInteger(payload.tokenDecimals) || payload.tokenDecimals < 0 || payload.tokenDecimals > 18) {
    errors.push('tokenDecimals must be an integer between 0 and 18');
  }

  let totalRaw = 0n;
  try {
    totalRaw = BigInt(payload.amountRaw);
    if (totalRaw <= 0n) errors.push('amountRaw must be a positive integer string');
  } catch {
    errors.push('amountRaw must be a valid integer string in atomic units');
  }

  const recipientSet = new Set();
  const hasDestinations = Array.isArray(payload.destinations) && payload.destinations.length > 0;
  const hasRecipient = typeof payload.recipientWallet === 'string' && payload.recipientWallet.length > 0;

  if (hasDestinations && hasRecipient) {
    errors.push('Provide either recipientWallet (single) or destinations (Multi-Send), not both');
  } else if (!hasDestinations && !hasRecipient) {
    errors.push('Either recipientWallet or destinations[] is required');
  }

  if (hasRecipient) {
    if (payload.recipientWallet === payload.sourceOwner) {
      errors.push('recipientWallet cannot equal sourceOwner');
    }
    recipientSet.add(payload.recipientWallet);
  }

  if (hasDestinations) {
    if (payload.destinations.length > MAX_MULTISEND_DESTINATIONS) {
      errors.push(`destinations cannot exceed ${MAX_MULTISEND_DESTINATIONS} wallets`);
    }
    let sum = 0n;
    const seenDest = new Set();
    payload.destinations.forEach((d, i) => {
      if (!d || typeof d.wallet !== 'string' || !d.wallet) {
        errors.push(`destinations[${i}].wallet is required`);
        return;
      }
      if (d.wallet === payload.sourceOwner) {
        errors.push(`destinations[${i}].wallet cannot equal sourceOwner`);
      }
      if (seenDest.has(d.wallet)) {
        errors.push(`destinations[${i}].wallet is duplicated`);
      }
      seenDest.add(d.wallet);
      recipientSet.add(d.wallet);
      try {
        const share = BigInt(d.amountRaw);
        if (share <= 0n) errors.push(`destinations[${i}].amountRaw must be > 0`);
        sum += share;
      } catch {
        errors.push(`destinations[${i}].amountRaw must be an integer string`);
      }
    });
    if (totalRaw > 0n && sum !== totalRaw) {
      errors.push(`destinations amountRaw sum (${sum}) must equal transfer amountRaw (${totalRaw})`);
    }
  }

  if (payload.route && Array.isArray(payload.route.hops)) {
    const seenHops = new Set();
    payload.route.hops.forEach((hop, i) => {
      if (!hop || typeof hop !== 'object') {
        errors.push(`route.hops[${i}] must be an object`);
        return;
      }
      const hasWallet = typeof hop.wallet === 'string' && hop.wallet.length > 0;
      const hasBundle = typeof hop.bundle === 'string' && hop.bundle.length > 0;
      if (hasWallet === hasBundle) {
        errors.push(`route.hops[${i}] must specify exactly one of wallet or bundle`);
      }
      if (hasWallet) {
        if (hop.wallet === payload.sourceOwner) {
          errors.push(`route.hops[${i}]: sourceOwner cannot act as an intermediate hop`);
        }
        if (recipientSet.has(hop.wallet)) {
          errors.push(`route.hops[${i}]: recipient cannot act as an intermediate hop`);
        }
        if (seenHops.has(hop.wallet)) {
          errors.push(`route.hops[${i}]: duplicate hop wallet`);
        }
        seenHops.add(hop.wallet);
      }
      if (hop.waitSeconds !== undefined && (!Number.isFinite(hop.waitSeconds) || hop.waitSeconds < 0)) {
        errors.push(`route.hops[${i}].waitSeconds must be >= 0`);
      }
    });
  }

  if (errors.length > 0) {
    throw new MultiHopperError(`Pre-flight route validation failed: ${errors.join('; ')}`, {
      status: 400,
      code: 'MH_018',
      body: { validationErrors: errors },
    });
  }
}

export class MultiHopperClient {
  constructor({ baseUrl, apiKey, fetchImpl = globalThis.fetch, timeoutMs = 30_000 }) {
    if (!baseUrl) throw new Error('baseUrl is required');
    if (!fetchImpl) throw new Error('fetch implementation is required');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey || '';
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async request(method, path, { body, idempotencyKey, requiresIdempotency = false } = {}) {
    if (!this.apiKey) {
      throw new MultiHopperError(
        'Missing MH_API_KEY. Request an API key at https://business.multihopper.com/developers/#access',
        { status: 401, code: 'MH_001' }
      );
    }

    const headers = {
      'x-api-key': this.apiKey,
      Accept: 'application/json',
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (requiresIdempotency || idempotencyKey) {
      const key = idempotencyKey
        ? validateIdempotencyKey(idempotencyKey)
        : generateIdempotencyKey();
      headers['Idempotency-Key'] = key;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const rawText = await res.text();
      let parsed = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { raw: rawText };
        }
      }

      if (!res.ok) {
        const code = parsed?.code || parsed?.error?.code || null;
        const message =
          parsed?.message || parsed?.error?.message || `HTTP ${res.status} on ${method} ${path}`;
        const retryAfter = res.headers.get('retry-after');
        throw new MultiHopperError(message, {
          status: res.status,
          code,
          retryAfter: retryAfter ? Number(retryAfter) : null,
          body: parsed,
        });
      }

      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  async estimateTransfer(payload, { skipValidation = false } = {}) {
    if (!skipValidation) {
      if (!payload || typeof payload !== 'object' || !payload.tokenMint || !payload.amountRaw) {
        throw new MultiHopperError('estimate requires tokenMint and amountRaw', {
          status: 400,
          code: 'MH_018',
        });
      }
      if (payload.sourceOwner || payload.recipientWallet || payload.destinations) {
        validateTransferPayload(payload);
      }
    }
    return this.request('POST', '/transfers/estimate', {
      body: payload,
      requiresIdempotency: true,
    });
  }

  async createTransfer(payload, { idempotencyKey, skipValidation = false } = {}) {
    if (!skipValidation) validateTransferPayload(payload);
    const body =
      payload && payload.amountTokens === undefined && payload.amountRaw !== undefined && payload.tokenDecimals !== undefined
        ? { ...payload, amountTokens: formatAmountTokens(payload.amountRaw, payload.tokenDecimals) }
        : payload;
    return this.request('POST', '/transfers', {
      body,
      idempotencyKey,
      requiresIdempotency: true,
    });
  }

  async getTransfer(transferId) {
    return this.request('GET', `/transfers/${encodeURIComponent(transferId)}`);
  }

  async prepareTransfer(transferId, { idempotencyKey } = {}) {
    return this.request('POST', `/transfers/${encodeURIComponent(transferId)}/prepare`, {
      body: {},
      idempotencyKey,
      requiresIdempotency: true,
    });
  }

  async confirmBroadcast(transferId, signaturesPayload, { idempotencyKey } = {}) {
    return this.request(
      'POST',
      `/transfers/${encodeURIComponent(transferId)}/confirm-broadcast`,
      {
        body: signaturesPayload,
        idempotencyKey,
        requiresIdempotency: true,
      }
    );
  }

  async createRouteTemplate(payload, { idempotencyKey } = {}) {
    return this.request('POST', '/route-templates', {
      body: payload,
      idempotencyKey,
      requiresIdempotency: true,
    });
  }

  async listWebhooks() {
    return this.request('GET', '/webhooks');
  }

  async createWebhook(payload, { idempotencyKey } = {}) {
    return this.request('POST', '/webhooks', {
      body: payload,
      idempotencyKey,
      requiresIdempotency: true,
    });
  }

  async deleteWebhook(webhookId) {
    return this.request('DELETE', `/webhooks/${encodeURIComponent(webhookId)}`);
  }
}
