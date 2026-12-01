import crypto from 'node:crypto';

/**
 * Cerria NEP-413 NEAR Backend Authentication Endpoint (`api/near-auth.ts`)
 * Follows https://docs.near.org/web3-apps/tutorials/near-auth:
 * 1. `challenge`: Issues a 32-byte server-generated random nonce + signed short-lived challengeToken.
 * 2. `verify`:
 *    - Validates challengeToken signature, expiry, recipient, and single-use anti-replay nonce.
 *    - Serializes the NEP-413 Borsh payload prefixed with tag `2^31 + 413` (`2147484061` u32 LE)
 *      and hashes it with SHA-256.
 *    - Verifies the Ed25519 signature cryptographically against `publicKey`.
 *    - Queries NEAR RPC (`view_access_key`) to confirm `publicKey` belongs to `accountId`
 *      and holds `FullAccess` permission.
 *    - Returns a signed stateless session token bound to `(accountId, publicKey)`.
 */

const NEP413_TAG = 2147484061; // (1 << 31) + 413
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const DEFAULT_NEAR_RPC_URL =
  process.env.NEAR_RPC_URL ||
  process.env.VITE_NEAR_RPC_URL ||
  'https://rpc.testnet.fastnear.com';
const DEFAULT_RECIPIENT =
  process.env.VITE_NEAR_MARKET_CONTRACT_ID ||
  process.env.NEAR_MARKET_CONTRACT_ID ||
  'respite.cerria-social.testnet';

// Ephemeral fallback key only for local dev/test when NEAR_AUTH_SECRET is unset
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

const consumedNonces = new Map<string, number>();

function getAuthSecret(): string | null {
  const configured =
    process.env.NEAR_AUTH_SECRET ||
    process.env.WARDROBE_SIGNING_SECRET ||
    '';
  if (configured.trim().length > 0) return configured.trim();
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  if (isProd) return null;
  return EPHEMERAL_DEV_SECRET;
}

function signHmacToken(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyHmacToken<T>(
  token: string,
  secret: string,
): T | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = new Map<string, number>(
  Array.from(BASE58_ALPHABET).map((ch, idx) => [ch, idx]),
);

export function decodeBase58(input: string): Uint8Array {
  if (!input) return new Uint8Array(0);
  const bytes: number[] = [0];
  for (const ch of input) {
    const val = BASE58_MAP.get(ch);
    if (val === undefined) throw new Error(`Invalid base58 character: ${ch}`);
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const ch of input) {
    if (ch === '1') bytes.push(0);
    else break;
  }
  return new Uint8Array(bytes.reverse());
}

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const digits: number[] = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '';
  for (const b of bytes) {
    if (b === 0) out += '1';
    else break;
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

function borshU32(val: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(val >>> 0, 0);
  return buf;
}

function borshString(str: string): Buffer {
  const data = Buffer.from(str, 'utf8');
  return Buffer.concat([borshU32(data.length), data]);
}

function borshOptionString(str?: string | null): Buffer {
  if (str === undefined || str === null) {
    return Buffer.from([0]);
  }
  return Buffer.concat([Buffer.from([1]), borshString(str)]);
}

/**
 * Computes the SHA-256 digest of a Borsh-serialized NEP-413 payload prefixed with tag 2^31 + 413.
 */
export function computeNep413PayloadHash(params: {
  message: string;
  nonce: Uint8Array;
  recipient: string;
  callbackUrl?: string | null;
}): Buffer {
  if (params.nonce.length !== 32) {
    throw new Error('NEP-413 nonce must be exactly 32 bytes');
  }
  const borshBytes = Buffer.concat([
    borshU32(NEP413_TAG),
    borshString(params.message),
    Buffer.from(params.nonce),
    borshString(params.recipient),
    borshOptionString(params.callbackUrl),
  ]);
  return crypto.createHash('sha256').update(borshBytes).digest();
}

function ed25519RawPublicKeyToKeyObject(rawPubKey: Uint8Array): crypto.KeyObject {
  if (rawPubKey.length !== 32) {
    throw new Error('Ed25519 public key must be 32 bytes');
  }
  // ASN.1 SPKI header for Ed25519 (OID 1.3.101.112)
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
  const spkiDer = Buffer.concat([spkiPrefix, Buffer.from(rawPubKey)]);
  return crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
}

export function verifyNep413Signature(params: {
  publicKey: string;
  signatureBase64: string;
  message: string;
  nonce: Uint8Array;
  recipient: string;
  callbackUrl?: string | null;
}): boolean {
  try {
    const cleanPub = params.publicKey.startsWith('ed25519:')
      ? params.publicKey.slice('ed25519:'.length)
      : params.publicKey;
    const rawPubKey = decodeBase58(cleanPub);
    if (rawPubKey.length !== 32) return false;

    const sigBytes = Buffer.from(params.signatureBase64, 'base64');
    if (sigBytes.length !== 64) return false;

    const payloadHash = computeNep413PayloadHash({
      message: params.message,
      nonce: params.nonce,
      recipient: params.recipient,
      callbackUrl: params.callbackUrl,
    });
    const keyObject = ed25519RawPublicKeyToKeyObject(rawPubKey);
    return crypto.verify(null, payloadHash, keyObject, sigBytes);
  } catch {
    return false;
  }
}

export type AccessKeyVerifier = (
  accountId: string,
  publicKey: string,
) => Promise<{ ok: boolean; isFullAccess: boolean; error?: string }>;

async function defaultVerifyAccessKeyOnChain(
  accountId: string,
  publicKey: string,
): Promise<{ ok: boolean; isFullAccess: boolean; error?: string }> {
  try {
    const resp = await fetch(DEFAULT_NEAR_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'near-auth-access-key',
        method: 'query',
        params: {
          request_type: 'view_access_key',
          finality: 'final',
          account_id: accountId,
          public_key: publicKey,
        },
      }),
    });
    if (!resp.ok) {
      return { ok: false, isFullAccess: false, error: `NEAR RPC HTTP ${resp.status}` };
    }
    const data = (await resp.json().catch(() => null)) as any;
    if (data?.error || data?.result?.error) {
      return {
        ok: false,
        isFullAccess: false,
        error: String(data?.result?.error || data?.error?.message || 'Access key not found'),
      };
    }
    const isFullAccess = data?.result?.permission === 'FullAccess';
    return { ok: true, isFullAccess };
  } catch (err) {
    return {
      ok: false,
      isFullAccess: false,
      error: err instanceof Error ? err.message : 'NEAR RPC error',
    };
  }
}

function pruneExpiredConsumedNonces(nowMs: number): void {
  for (const [nonceKey, expiresAt] of consumedNonces.entries()) {
    if (expiresAt <= nowMs) consumedNonces.delete(nonceKey);
  }
}

export interface NearAuthSessionPayload {
  typ: 'near_auth_session';
  accountId: string;
  publicKey: string;
  verifiedAtMs: number;
  expiresAtMs: number;
}

export function verifyNearAuthSessionToken(token: string): NearAuthSessionPayload | null {
  const secret = getAuthSecret();
  if (!secret) return null;
  const payload = verifyHmacToken<NearAuthSessionPayload>(token, secret);
  if (!payload || payload.typ !== 'near_auth_session') return null;
  if (typeof payload.expiresAtMs !== 'number' || Date.now() > payload.expiresAtMs) return null;
  if (typeof payload.accountId !== 'string' || !payload.accountId) return null;
  return payload;
}

export async function handleNearAuthRequest(
  body: Record<string, unknown>,
  deps?: { verifyAccessKey?: AccessKeyVerifier },
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const secret = getAuthSecret();
  if (!secret) {
    return {
      status: 503,
      payload: { ok: false, error: 'NEAR_AUTH_SECRET is not configured on the server.' },
    };
  }

  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';

  if (action === 'challenge') {
    const accountId =
      typeof body.accountId === 'string' ? body.accountId.trim().toLowerCase() : '';
    const recipient =
      typeof body.recipient === 'string' && body.recipient.trim().length > 0
        ? body.recipient.trim()
        : DEFAULT_RECIPIENT;
    const nowMs = Date.now();
    const expiresAtMs = nowMs + CHALLENGE_TTL_MS;
    const nonceBytes = crypto.randomBytes(32);
    const nonceBase64 = nonceBytes.toString('base64');
    const message = accountId
      ? `Authenticate Citizen ${accountId} for Cerria (${new Date(nowMs).toISOString()})`
      : `Authenticate for Cerria (${new Date(nowMs).toISOString()})`;

    const challengeToken = signHmacToken(
      {
        typ: 'nep413_challenge',
        nonceBase64,
        recipient,
        message,
        issuedAtMs: nowMs,
        expiresAtMs,
      },
      secret,
    );

    return {
      status: 200,
      payload: {
        ok: true,
        nonceBase64,
        recipient,
        message,
        challengeToken,
        expiresAtMs,
      },
    };
  }

  if (action === 'verify') {
    const accountId =
      typeof body.accountId === 'string' ? body.accountId.trim().toLowerCase() : '';
    const publicKey = typeof body.publicKey === 'string' ? body.publicKey.trim() : '';
    const signature = typeof body.signature === 'string' ? body.signature.trim() : '';
    const message = typeof body.message === 'string' ? body.message : '';
    const nonceBase64 = typeof body.nonceBase64 === 'string' ? body.nonceBase64.trim() : '';
    const recipient = typeof body.recipient === 'string' ? body.recipient.trim() : '';
    const callbackUrl =
      typeof body.callbackUrl === 'string' && body.callbackUrl.length > 0
        ? body.callbackUrl
        : undefined;
    const challengeToken =
      typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';

    if (!accountId || !publicKey || !signature || !message || !nonceBase64 || !recipient || !challengeToken) {
      return {
        status: 400,
        payload: { ok: false, verified: false, error: 'Missing required NEP-413 verification fields.' },
      };
    }

    const challenge = verifyHmacToken<{
      typ: string;
      nonceBase64: string;
      recipient: string;
      message: string;
      expiresAtMs: number;
    }>(challengeToken, secret);

    const nowMs = Date.now();
    pruneExpiredConsumedNonces(nowMs);

    if (!challenge || challenge.typ !== 'nep413_challenge') {
      return {
        status: 401,
        payload: { ok: false, verified: false, error: 'Invalid challenge token.' },
      };
    }
    if (nowMs > challenge.expiresAtMs) {
      return {
        status: 401,
        payload: { ok: false, verified: false, error: 'Challenge expired.' },
      };
    }
    if (
      challenge.nonceBase64 !== nonceBase64 ||
      challenge.recipient !== recipient ||
      challenge.message !== message
    ) {
      return {
        status: 401,
        payload: { ok: false, verified: false, error: 'Challenge mismatch.' },
      };
    }
    if (consumedNonces.has(nonceBase64)) {
      return {
        status: 401,
        payload: { ok: false, verified: false, error: 'Challenge nonce already used (replay blocked).' },
      };
    }

    const nonceBytes = Buffer.from(nonceBase64, 'base64');
    if (nonceBytes.length !== 32) {
      return {
        status: 400,
        payload: { ok: false, verified: false, error: 'Nonce must decode to 32 bytes.' },
      };
    }

    const normalizedPubKey = publicKey.startsWith('ed25519:') ? publicKey : `ed25519:${publicKey}`;
    const validSig = verifyNep413Signature({
      publicKey: normalizedPubKey,
      signatureBase64: signature,
      message,
      nonce: nonceBytes,
      recipient,
      callbackUrl,
    });
    if (!validSig) {
      return {
        status: 401,
        payload: { ok: false, verified: false, error: 'Invalid NEP-413 Ed25519 signature.' },
      };
    }

    const verifyAccessKey = deps?.verifyAccessKey ?? defaultVerifyAccessKeyOnChain;
    const accessKeyCheck = await verifyAccessKey(accountId, normalizedPubKey);
    if (!accessKeyCheck.ok) {
      return {
        status: 403,
        payload: {
          ok: false,
          verified: false,
          error: accessKeyCheck.error || 'Public key not found on NEAR account.',
        },
      };
    }
    if (!accessKeyCheck.isFullAccess) {
      return {
        status: 403,
        payload: {
          ok: false,
          verified: false,
          error: 'NEP-413 authentication requires a FullAccess key on the NEAR account.',
        },
      };
    }

    // Consume nonce to prevent replay
    consumedNonces.set(nonceBase64, challenge.expiresAtMs);

    const sessionExpiresAtMs = nowMs + SESSION_TTL_MS;
    const sessionToken = signHmacToken(
      {
        typ: 'near_auth_session',
        accountId,
        publicKey: normalizedPubKey,
        verifiedAtMs: nowMs,
        expiresAtMs: sessionExpiresAtMs,
      } satisfies NearAuthSessionPayload,
      secret,
    );

    return {
      status: 200,
      payload: {
        ok: true,
        verified: true,
        accountId,
        publicKey: normalizedPubKey,
        sessionToken,
        expiresAtMs: sessionExpiresAtMs,
      },
    };
  }

  return {
    status: 400,
    payload: { ok: false, error: 'Unsupported action. Expected "challenge" or "verify".' },
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  try {
    const body =
      typeof req.body === 'string'
        ? (JSON.parse(req.body || '{}') as Record<string, unknown>)
        : ((req.body ?? {}) as Record<string, unknown>);
    const out = await handleNearAuthRequest(body);
    res.status(out.status).json(out.payload);
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON payload',
    });
  }
}
