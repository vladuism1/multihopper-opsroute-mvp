import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Verifies MultiHopper webhook HMAC-SHA256 signature against raw request body bytes.
 * Never pass re-serialized JSON — always pass the raw Buffer.
 */
export function verifyWebhookSignature(rawBodyBuffer, receivedHeader, webhookSecret) {
  if (!Buffer.isBuffer(rawBodyBuffer)) {
    throw new TypeError('rawBodyBuffer must be a Buffer');
  }
  if (!webhookSecret || typeof receivedHeader !== 'string' || receivedHeader.length === 0) {
    return false;
  }

  const normalized = receivedHeader.trim();
  const digest = createHmac('sha256', webhookSecret).update(rawBodyBuffer).digest('hex');
  const expected = normalized.startsWith('sha256=') ? `sha256=${digest}` : digest;

  const actualBuf = Buffer.from(normalized, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Helper to sign a raw payload for local tests and webhook replay checks.
 */
export function signWebhookPayload(rawBodyBuffer, webhookSecret, { prefix = true } = {}) {
  const digest = createHmac('sha256', webhookSecret).update(rawBodyBuffer).digest('hex');
  return prefix ? `sha256=${digest}` : digest;
}
