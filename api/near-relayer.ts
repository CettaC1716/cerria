import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RESPITE_UNITS_PER_WHOLE = 100_000_000n; // 8 decimals on respite.cerria-social.testnet

const CANONICAL_MIN_RESPITE_PRICE_BY_SKU: Readonly<Record<string, number>> = {
  private_house_deed: 100,
  spring_courtyard_villa_deed: 180,
  spring_courtyard_villa: 180,
  electric_scooter_bike: 85,
  shop_glass_corner_3story: 250,
  shop_brick_rooftop_deck: 200,
  shop_canopy_storefront_2story: 160,
  nft_golden_poseidon_rod: 15,
  nft_sonar_fishfinder_pro: 12,
  atelier_noir_set: 65,
  atelier_solaris_set: 70,
};

interface NearRpcTxResult {
  status?: { SuccessValue?: string; SuccessReceiptId?: string; Failure?: unknown };
  transaction?: {
    hash?: string;
    signer_id?: string;
    receiver_id?: string;
    actions?: Array<{
      FunctionCall?: { method_name?: string; args?: string; gas?: number; deposit?: string };
    }>;
  };
  receipts_outcome?: Array<{
    id?: string;
    outcome?: { status?: { SuccessValue?: string; Failure?: unknown } };
  }>;
}

function isValidNearTxHashFormat(txHash: string): boolean {
  const clean = txHash.trim();
  return clean.length >= 32 && clean.length <= 64 && /^[1-9A-HJ-NP-Za-km-z]+$/.test(clean);
}

function evaluatePurchaseTxReplay(
  existingRows: ReadonlyArray<{
    actor_near_account?: string | null;
    item_id?: string | null;
    near_tx_hash?: string | null;
  }>,
  buyerAccountId: string,
  skuId: string,
):
  | { status: 'fresh' }
  | { status: 'idempotent_same_order'; existingItemId: string }
  | { status: 'replay_blocked'; reason: string } {
  if (!existingRows || existingRows.length === 0) return { status: 'fresh' };
  const cleanBuyer = buyerAccountId.trim().toLowerCase();
  const cleanSku = skuId.trim().toLowerCase();
  const matching = existingRows.find(
    (r) =>
      String(r.actor_near_account || '').trim().toLowerCase() === cleanBuyer &&
      String(r.item_id || '').trim().toLowerCase() === cleanSku,
  );
  if (matching) {
    return { status: 'idempotent_same_order', existingItemId: String(matching.item_id || skuId) };
  }
  return {
    status: 'replay_blocked',
    reason: 'This transaction receipt has already been redeemed for another purchase.',
  };
}

function evaluateNearCatalogPurchaseRpcResult(input: {
  txResult: NearRpcTxResult | null | undefined;
  buyerAccountId: string;
  skuId: string;
  quantity: number;
  expectedRespite: number;
  respiteContractId: string;
  treasuryAccountId: string;
  assetsContractId: string;
}):
  | {
      ok: true;
      methodName: 'ft_transfer' | 'ft_transfer_call';
      receiverId: string;
      paidBaseUnits: string;
      paidWholeRespite: number;
    }
  | {
      ok: false;
      code:
        | 'tx_not_found'
        | 'tx_failed'
        | 'receipt_failed'
        | 'signer_mismatch'
        | 'invalid_token_contract'
        | 'missing_transfer_action'
        | 'invalid_transfer_args'
        | 'unauthorized_receiver'
        | 'underpaid_or_refunded';
      error: string;
    } {
  const {
    txResult,
    buyerAccountId,
    skuId,
    quantity,
    expectedRespite,
    respiteContractId,
    treasuryAccountId,
    assetsContractId,
  } = input;

  if (!txResult || !txResult.transaction) {
    return {
      ok: false,
      code: 'tx_not_found',
      error: 'Transaction was not found on the NEAR network yet.',
    };
  }
  if (
    !txResult.status ||
    'Failure' in txResult.status ||
    typeof txResult.status.SuccessValue !== 'string'
  ) {
    return { ok: false, code: 'tx_failed', error: 'On-chain payment transaction did not succeed.' };
  }
  const receipts = Array.isArray(txResult.receipts_outcome) ? txResult.receipts_outcome : [];
  for (const r of receipts) {
    if (r?.outcome?.status && 'Failure' in r.outcome.status && r.outcome.status.Failure != null) {
      return {
        ok: false,
        code: 'receipt_failed',
        error: 'An on-chain receipt failed during settlement. Your balance was not charged.',
      };
    }
  }
  const actualSigner = String(txResult.transaction.signer_id || '').trim().toLowerCase();
  if (!actualSigner || actualSigner !== buyerAccountId.trim().toLowerCase()) {
    return {
      ok: false,
      code: 'signer_mismatch',
      error: 'Transaction signer does not match the logged-in buyer account.',
    };
  }
  const actualContract = String(txResult.transaction.receiver_id || '').trim().toLowerCase();
  if (!actualContract || actualContract !== respiteContractId.trim().toLowerCase()) {
    return {
      ok: false,
      code: 'invalid_token_contract',
      error: 'Transaction did not call the official RESPITE token contract.',
    };
  }
  const actions = Array.isArray(txResult.transaction.actions) ? txResult.transaction.actions : [];
  const fnCall = actions.find(
    (a) =>
      a?.FunctionCall?.method_name === 'ft_transfer' ||
      a?.FunctionCall?.method_name === 'ft_transfer_call',
  )?.FunctionCall;
  if (!fnCall || !fnCall.method_name || typeof fnCall.args !== 'string') {
    return {
      ok: false,
      code: 'missing_transfer_action',
      error: 'Transaction does not contain a valid RESPITE transfer action.',
    };
  }
  const methodName = fnCall.method_name as 'ft_transfer' | 'ft_transfer_call';
  let parsedArgs: { receiver_id?: string; amount?: string } = {};
  try {
    parsedArgs = JSON.parse(Buffer.from(fnCall.args, 'base64').toString('utf8'));
  } catch {
    return {
      ok: false,
      code: 'invalid_transfer_args',
      error: 'Could not decode on-chain transfer arguments.',
    };
  }
  const transferReceiver = String(parsedArgs.receiver_id || '').trim().toLowerCase();
  const allowedReceivers = new Set<string>([
    treasuryAccountId.trim().toLowerCase(),
    assetsContractId.trim().toLowerCase(),
  ]);
  if (!transferReceiver || !allowedReceivers.has(transferReceiver)) {
    return {
      ok: false,
      code: 'unauthorized_receiver',
      error: 'Payment receiver is not an authorized Cerria City Treasury account.',
    };
  }
  let transferredBaseUnits: bigint;
  try {
    transferredBaseUnits = BigInt(String(parsedArgs.amount || '0').trim());
  } catch {
    return {
      ok: false,
      code: 'invalid_transfer_args',
      error: 'Invalid transfer amount in transaction.',
    };
  }
  const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));
  const canonicalUnit = CANONICAL_MIN_RESPITE_PRICE_BY_SKU[skuId.trim().toLowerCase()] ?? 0;
  const requiredWholeRespite = Math.max(
    canonicalUnit * safeQty,
    Math.max(1, Math.round(Number(expectedRespite) || 0)),
  );
  const requiredBaseUnits = BigInt(requiredWholeRespite) * RESPITE_UNITS_PER_WHOLE;

  let effectivePaidBaseUnits = transferredBaseUnits;
  if (methodName === 'ft_transfer_call') {
    try {
      const decodedSuccess = Buffer.from(txResult.status.SuccessValue, 'base64')
        .toString('utf8')
        .trim();
      const keptUnits = BigInt(String(JSON.parse(decodedSuccess) || '0').trim());
      if (keptUnits < effectivePaidBaseUnits) effectivePaidBaseUnits = keptUnits;
    } catch {
      return {
        ok: false,
        code: 'underpaid_or_refunded',
        error: 'Could not verify final settled amount from ft_transfer_call.',
      };
    }
  }
  if (effectivePaidBaseUnits < requiredBaseUnits) {
    return {
      ok: false,
      code: 'underpaid_or_refunded',
      error: `Verified payment amount is below the required ${requiredWholeRespite} RESPITE.`,
    };
  }
  return {
    ok: true,
    methodName,
    receiverId: transferReceiver,
    paidBaseUnits: effectivePaidBaseUnits.toString(),
    paidWholeRespite: Number(effectivePaidBaseUnits / RESPITE_UNITS_PER_WHOLE),
  };
}

/**
 * Vercel Serverless Function: `/api/near-relayer`
 * Provisions `<handle>.buddiesblitz.testnet` sub-accounts with Dual-Key custody
 * (`FunctionCall` key scoped to `market.buddiesblitz.testnet` + master recovery)
 * and relays authorized contract calls when `NEAR_MASTER_PRIVATE_KEY` (`ed25519:...`)
 * is configured in environment variables.
 */

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Decode(input: string): Uint8Array {
  let num = 0n;
  for (const ch of input) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base58 character');
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();
  let leadingZeros = 0;
  for (const ch of input) {
    if (ch === '1') leadingZeros += 1;
    else break;
  }
  return new Uint8Array([...new Array(leadingZeros).fill(0), ...bytes]);
}

function base58Encode(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) {
    num = (num << 8n) + BigInt(b);
  }
  let out = '';
  while (num > 0n) {
    const rem = Number(num % 58n);
    out = BASE58_ALPHABET[rem] + out;
    num /= 58n;
  }
  for (const b of bytes) {
    if (b === 0) out = '1' + out;
    else break;
  }
  return out || '1';
}

function borshU32(val: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(val >>> 0, 0);
  return b;
}

function borshU64(val: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(val, 0);
  return b;
}

function borshU128(val: bigint): Buffer {
  const b = Buffer.alloc(16);
  b.writeBigUInt64LE(val & 0xffffffffffffffffn, 0);
  b.writeBigUInt64LE(val >> 64n, 8);
  return b;
}

function borshString(str: string): Buffer {
  const utf8 = Buffer.from(str, 'utf8');
  return Buffer.concat([borshU32(utf8.length), utf8]);
}

function borshPubKeyEd25519(pubKeyBytes32: Uint8Array): Buffer {
  return Buffer.concat([Buffer.from([0]), Buffer.from(pubKeyBytes32)]);
}

function parseMasterEd25519KeyPair(rawSecret: string): {
  keyObject: crypto.KeyObject;
  pubKeyBytes: Uint8Array;
  pubKeyFormatted: string;
} {
  const clean = rawSecret.trim().replace(/^ed25519:/i, '');
  const decoded = base58Decode(clean);
  if (decoded.length !== 64 && decoded.length !== 32) {
    throw new Error('NEAR_MASTER_PRIVATE_KEY must be a 32-byte or 64-byte base58 Ed25519 key');
  }
  const seed32 = decoded.slice(0, 32);
  // PKCS#8 Ed25519 ASN.1 prefix for 32-byte private seed
  const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
  const keyObject = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, Buffer.from(seed32)]),
    format: 'der',
    type: 'pkcs8',
  });
  const spki = crypto.createPublicKey(keyObject).export({ format: 'der', type: 'spki' });
  const pubKeyBytes = new Uint8Array(spki.subarray(spki.length - 32));
  return {
    keyObject,
    pubKeyBytes,
    pubKeyFormatted: `ed25519:${base58Encode(pubKeyBytes)}`,
  };
}

async function nearRpcCall(rpcUrl: string, method: string, params: unknown): Promise<any> {
  const resp = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'cerria-relayer',
      method,
      params,
    }),
  });
  const json = await resp.json();
  if (json.error) {
    throw new Error(json.error?.data || json.error?.message || 'NEAR RPC error');
  }
  return json.result;
}

/* ------------------------------------------------------------------ */
/* Spawn throttle: account creation is free and instant, so the        */
/* relayer is the sybil chokepoint for the whole game economy. Every   */
/* funded creation is logged (IP stored as a sha256 hash) and new      */
/* creations are refused once an IP or the global daily budget runs    */
/* out. Fails OPEN when Supabase is not configured or unreachable:      */
/* real players must never be locked out of sign-up by the limiter.    */
/* Requires table public.cerria_relayer_spawn_log (ip_hash, sub_account_id,*/
/* created_at).                                                        */
/* ------------------------------------------------------------------ */

const SPAWN_LIMIT_PER_IP_PER_DAY = 5;
const SPAWN_LIMIT_GLOBAL_PER_DAY = 40;
const RELAYER_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function relayerSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

async function lookupBoundAccountForEmail(email: string): Promise<{ configured: boolean; accountId: string | null }> {
  const cfg = relayerSupabaseConfig();
  if (!cfg) return { configured: false, accountId: null };
  try {
    const resp = await fetch(`${cfg.url}/rest/v1/rpc/cerria_lookup_account_by_email`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_email: email }),
    });
    if (!resp.ok) return { configured: true, accountId: null };
    const data = (await resp.json().catch(() => null)) as unknown;
    return {
      configured: true,
      accountId: typeof data === 'string' && data ? data.trim().toLowerCase() : null,
    };
  } catch {
    return { configured: true, accountId: null };
  }
}

async function spawnLogCount(query: string): Promise<number | null> {
  const cfg = relayerSupabaseConfig();
  if (!cfg) return null;
  try {
    const resp = await fetch(
      `${cfg.url}/rest/v1/cerria_relayer_spawn_log?select=id&${query}`,
      {
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${cfg.key}`,
          Prefer: 'count=exact',
          Range: '0-0',
        },
      },
    );
    if (!resp.ok) return null;
    const range = resp.headers.get('content-range') || '';
    const total = Number(range.split('/')[1]);
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

async function checkSpawnThrottle(
  ipHash: string,
): Promise<{ blocked: boolean; reason?: string }> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const encodedSince = encodeURIComponent(since);
  const [perIp, global] = await Promise.all([
    spawnLogCount(`ip_hash=eq.${ipHash}&created_at=gte.${encodedSince}`),
    spawnLogCount(`created_at=gte.${encodedSince}`),
  ]);
  if (perIp !== null && perIp >= SPAWN_LIMIT_PER_IP_PER_DAY) {
    return {
      blocked: true,
      reason:
        'Too many wallets created from this network today. Please try again tomorrow.',
    };
  }
  if (global !== null && global >= SPAWN_LIMIT_GLOBAL_PER_DAY) {
    return {
      blocked: true,
      reason: 'Wallet creation is temporarily paused. Please try again later.',
    };
  }
  return { blocked: false };
}

async function logSpawn(ipHash: string, subAccountId: string): Promise<void> {
  const cfg = relayerSupabaseConfig();
  if (!cfg) return;
  try {
    await fetch(`${cfg.url}/rest/v1/cerria_relayer_spawn_log`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ ip_hash: ipHash, sub_account_id: subAccountId }),
    });
  } catch {
    // best effort only
  }
}

const activeWelcomeGiftClaims = new Set<string>();

export async function handleNearRelayerRequest(
  body: Record<string, unknown>,
  clientIpHash = '',
  authHeader?: string,
): Promise<{
  status: number;
  payload: Record<string, unknown>;
}> {
  const rpcUrl = process.env.VITE_NEAR_RPC_URL || 'https://rpc.testnet.fastnear.com';
  const masterAccountId = process.env.NEAR_MASTER_ACCOUNT_ID || 'buddiesblitz.testnet';
  const marketContractId = process.env.VITE_NEAR_MARKET_CONTRACT_ID || 'market.buddiesblitz.testnet';
  let masterSecret = (process.env.NEAR_MASTER_PRIVATE_KEY ?? '').trim();
  if (process.env.NEAR_MASTER_PRIVATE_KEY === undefined && process.env.VERCEL !== '1') {
    try {
      const credPath = path.join(os.homedir(), '.near-credentials', 'testnet', `${masterAccountId}.json`);
      if (fs.existsSync(credPath)) {
        const parsed = JSON.parse(fs.readFileSync(credPath, 'utf8'));
        masterSecret = String(parsed.private_key || parsed.secret_key || '').trim();
      }
    } catch {
      // ignore local keychain read failure
    }
  }

  const action = String(body.action || '').trim();

  if (action === 'create_subaccount') {
    const rawHandle = String(body.handle || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    const sessionPublicKey = String(body.sessionPublicKey || '').trim();
    const strictUniqueHandle = Boolean(body.strictUniqueHandle);

    if (rawHandle.length < 2 || rawHandle.length > 32) {
      return {
        status: 400,
        payload: { ok: false, error: 'Handle must be 2 to 32 lowercase alphanumeric characters.' },
      };
    }

    if (!sessionPublicKey.startsWith('ed25519:') || sessionPublicKey.length < 20) {
      return {
        status: 400,
        payload: {
          ok: false,
          error: 'Valid ed25519: sessionPublicKey is required for Dual-Key FunctionCall onboarding.',
        },
      };
    }

    const subAccountId = `${rawHandle}.${masterAccountId}`;

    // 1. Check if sub-account already exists on NEAR Testnet
    let accountAlreadyExists = false;
    try {
      const existing = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'view_account',
        finality: 'final',
        account_id: subAccountId,
      });
      if (existing && existing.amount) {
        accountAlreadyExists = true;
      }
    } catch {
      // Account does not exist yet — proceed to provision if master key is configured
    }

    // Sybil throttle: only funded creations count — healing an existing
    // account's session key stays free.
    if (!accountAlreadyExists && clientIpHash) {
      const throttle = await checkSpawnThrottle(clientIpHash);
      if (throttle.blocked) {
        return {
          status: 429,
          payload: { ok: false, error: throttle.reason || 'Too many wallet creations.' },
        };
      }
    }

    if (accountAlreadyExists) {
      // Verify whether this browser's Ed25519 self-custody key is already FullAccess on subAccountId
      try {
        const existingKey = await nearRpcCall(rpcUrl, 'query', {
          request_type: 'view_access_key',
          finality: 'final',
          account_id: subAccountId,
          public_key: sessionPublicKey,
        });
        if (existingKey && existingKey.permission === 'FullAccess') {
          return {
            status: 200,
            payload: {
              ok: true,
              subAccountId,
              alreadyExisted: true,
              custodyMode: 'onchain_existing',
              sessionPublicKey,
              marketContractId,
            },
          };
        }
      } catch {
        // Session key not yet added to existing sub-account
      }

      if (strictUniqueHandle) {
        return {
          status: 409,
          payload: {
            ok: false,
            code: 'HANDLE_TAKEN',
            subAccountId,
            error: `Address ${subAccountId} is already registered by another citizen. Please choose a different wallet prefix.`,
          },
        };
      }

      // Security invariant: never attach a new FullAccess session key onto an
      // existing citizen sub-account unless the caller supplies an email whose
      // verified `cerria_lookup_account_by_email` binding matches `subAccountId`.
      const callerEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!callerEmail || !RELAYER_EMAIL_RE.test(callerEmail)) {
        return {
          status: 409,
          payload: {
            ok: false,
            code: 'HANDLE_TAKEN',
            subAccountId,
            error: `Address ${subAccountId} is already registered. Sign in with its linked Google account to recover session access or choose a new wallet prefix.`,
          },
        };
      }

      const binding = await lookupBoundAccountForEmail(callerEmail);
      if (!binding.configured) {
        return {
          status: 503,
          payload: {
            ok: false,
            code: 'IDENTITY_LOOKUP_UNAVAILABLE',
            subAccountId,
            error: `Cannot verify ownership of existing wallet ${subAccountId} right now.`,
          },
        };
      }
      if (binding.accountId !== subAccountId) {
        return {
          status: 403,
          payload: {
            ok: false,
            code: 'EMAIL_NOT_BOUND',
            subAccountId,
            error: `The signed-in Google account is not linked to ${subAccountId}.`,
          },
        };
      }

      if (!masterSecret) {
        return {
          status: 200,
          payload: {
            ok: true,
            subAccountId,
            alreadyExisted: true,
            custodyMode: 'onchain_existing',
            sessionPublicKey,
            marketContractId,
          },
        };
      }

      try {
        const { keyObject, pubKeyBytes, pubKeyFormatted } = parseMasterEd25519KeyPair(masterSecret);
        const masterOnSubView = await nearRpcCall(rpcUrl, 'query', {
          request_type: 'view_access_key',
          finality: 'final',
          account_id: subAccountId,
          public_key: pubKeyFormatted,
        });
        const nextNonce = BigInt(masterOnSubView.nonce) + 1n;
        const blockHashBytes = base58Decode(String(masterOnSubView.block_hash));
        const sessionPubBytes = base58Decode(sessionPublicKey.replace(/^ed25519:/i, ''));
        if (sessionPubBytes.length !== 32) {
          return {
            status: 400,
            payload: { ok: false, error: 'Session public key must decode to 32 Ed25519 bytes.' },
          };
        }

        // NEAR Borsh Action::AddKey = 5, AccessKeyPermission::FullAccess = 1
        const addPlayerFullKeyAction = Buffer.concat([
          Buffer.from([5]),
          borshPubKeyEd25519(sessionPubBytes.slice(0, 32)),
          borshU64(0n),
          Buffer.from([1]), // AccessKeyPermission::FullAccess (isolated strictly to <handle>.buddiesblitz.testnet)
        ]);

        const txBytes = Buffer.concat([
          borshString(subAccountId),
          borshPubKeyEd25519(pubKeyBytes),
          borshU64(nextNonce),
          borshString(subAccountId),
          Buffer.from(blockHashBytes),
          borshU32(1),
          addPlayerFullKeyAction,
        ]);

        const txHash = crypto.createHash('sha256').update(txBytes).digest();
        const signature = crypto.sign(null, txHash, keyObject);
        const signedTxBytes = Buffer.concat([txBytes, Buffer.from([0]), signature]);

        const broadcast = await nearRpcCall(rpcUrl, 'broadcast_tx_commit', [
          signedTxBytes.toString('base64'),
        ]);
        const confirmedHash = String(broadcast?.transaction?.hash || base58Encode(txHash));

        return {
          status: 200,
          payload: {
            ok: true,
            subAccountId,
            txHash: confirmedHash,
            alreadyExisted: true,
            custodyMode: 'onchain_provisioned',
            sessionPublicKey,
            marketContractId,
          },
        };
      } catch {
        return {
          status: 200,
          payload: {
            ok: true,
            subAccountId,
            alreadyExisted: true,
            custodyMode: 'onchain_existing',
            sessionPublicKey,
            marketContractId,
          },
        };
      }
    }

    if (!masterSecret) {
      return {
        status: 200,
        payload: {
          ok: true,
          subAccountId,
          alreadyExisted: false,
          custodyMode: 'session_key_ready',
          sessionPublicKey,
          marketContractId,
          note: 'Session FunctionCall key generated locally. Configure NEAR_MASTER_PRIVATE_KEY on server to broadcast CreateAccount on-chain.',
        },
      };
    }

    try {
      const { keyObject, pubKeyBytes, pubKeyFormatted } = parseMasterEd25519KeyPair(masterSecret);
      const accessKeyView = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'view_access_key',
        finality: 'final',
        account_id: masterAccountId,
        public_key: pubKeyFormatted,
      });

      const nextNonce = BigInt(accessKeyView.nonce) + 1n;
      const blockHashBytes = base58Decode(String(accessKeyView.block_hash));

      const sessionClean = sessionPublicKey.replace(/^ed25519:/i, '');
      const sessionPubBytes =
        sessionClean.length > 10 ? base58Decode(sessionClean) : pubKeyBytes;
      if (sessionPubBytes.length !== 32 || blockHashBytes.length !== 32) {
        return {
          status: 400,
          payload: { ok: false, error: 'Invalid Ed25519 session public key or RPC block hash length.' },
        };
      }

      // Canonical NEAR Protocol Borsh Action & AccessKeyPermission discriminants:
      // Action::CreateAccount = 0
      // Action::Transfer      = 3 (0.08 NEAR initial storage + prepaid gas buffer)
      // Action::AddKey        = 5, AccessKeyPermission::FullAccess = 1
      const createAccountAction = Buffer.from([0]);
      const transferAction = Buffer.concat([
        Buffer.from([3]),
        borshU128(80_000_000_000_000_000_000_000n), // 0.08 NEAR
      ]);
      const addMasterFullKeyAction = Buffer.concat([
        Buffer.from([5]),
        borshPubKeyEd25519(pubKeyBytes),
        borshU64(0n),
        Buffer.from([1]), // AccessKeyPermission::FullAccess
      ]);
      const playerKeySlice = sessionPubBytes.slice(0, 32);
      const actions = [createAccountAction, transferAction, addMasterFullKeyAction];
      if (Buffer.compare(Buffer.from(playerKeySlice), Buffer.from(pubKeyBytes)) !== 0) {
        actions.push(
          Buffer.concat([
            Buffer.from([5]),
            borshPubKeyEd25519(playerKeySlice),
            borshU64(0n),
            Buffer.from([1]), // AccessKeyPermission::FullAccess on <handle>.buddiesblitz.testnet
          ]),
        );
      }

      const txBytes = Buffer.concat([
        borshString(masterAccountId),
        borshPubKeyEd25519(pubKeyBytes),
        borshU64(nextNonce),
        borshString(subAccountId),
        Buffer.from(blockHashBytes),
        borshU32(actions.length),
        ...actions,
      ]);

      const txHash = crypto.createHash('sha256').update(txBytes).digest();
      const signature = crypto.sign(null, txHash, keyObject);
      const signedTxBytes = Buffer.concat([txBytes, Buffer.from([0]), signature]);

      const broadcast = await nearRpcCall(rpcUrl, 'broadcast_tx_commit', [
        signedTxBytes.toString('base64'),
      ]);
      if (broadcast?.status && typeof broadcast.status === 'object' && 'Failure' in broadcast.status) {
        throw new Error(`NEAR execution failed: ${JSON.stringify(broadcast.status.Failure)}`);
      }
      if (Array.isArray(broadcast?.receipts_outcome)) {
        for (const r of broadcast.receipts_outcome) {
          if (r?.outcome?.status && typeof r.outcome.status === 'object' && 'Failure' in r.outcome.status) {
            throw new Error(`NEAR receipt failed: ${JSON.stringify(r.outcome.status.Failure)}`);
          }
        }
      }
      const confirmedHash = String(broadcast?.transaction?.hash || base58Encode(txHash));

      if (clientIpHash) {
        await logSpawn(clientIpHash, subAccountId);
      }

      return {
        status: 200,
        payload: {
          ok: true,
          subAccountId,
          txHash: confirmedHash,
          alreadyExisted: false,
          custodyMode: 'onchain_provisioned',
          sessionPublicKey,
          marketContractId,
        },
      };
    } catch (err) {
      return {
        status: 500,
        payload: {
          ok: false,
          error: err instanceof Error ? err.message : 'Relayer failed to create sub-account',
        },
      };
    }
  }

  if (action === 'claim_welcome_gift') {
    const recipientAccount = String(body.accountId || '')
      .trim()
      .toLowerCase();
    if (
      recipientAccount.length < 3 ||
      recipientAccount.length > 64 ||
      !/^[a-z0-9._-]+$/.test(recipientAccount)
    ) {
      return {
        status: 400,
        payload: { ok: false, error: 'Valid NEAR accountId is required to claim Welcome Pass.' },
      };
    }

    // 1x-per-account guard via BOTH verified Supabase market transactions AND Soulbound item in cerria_profiles.owned_token_ids
    const TESTER_PASS_SOULBOUND_ID = 'cerria_tester_welcome_pass';
    const GIFT_NEAR_AMOUNT = 1.5;
    const GIFT_NEAR_YOCTO = 1_500_000_000_000_000_000_000_000n;
    const GIFT_CERBUCK = 1000;
    const GIFT_CERCOIN = 350;

    const cfg = relayerSupabaseConfig();
    if (!cfg) {
      return {
        status: 503,
        payload: { ok: false, error: 'Welcome Pass relayer is temporarily unavailable (ledger not configured).' },
      };
    }

    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    if (!token) {
      return {
        status: 401,
        payload: { ok: false, error: 'Authentication required to claim Welcome Pass.' },
      };
    }

    const userResp = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userResp.ok) {
      return {
        status: 401,
        payload: { ok: false, error: 'Invalid or expired session token.' },
      };
    }
    const authedUser = (await userResp.json().catch(() => null)) as { id?: string; email?: string } | null;
    const authedEmail = String(authedUser?.email || '').trim().toLowerCase();
    if (!authedUser?.id || !authedEmail) {
      return {
        status: 403,
        payload: { ok: false, error: 'Authenticated account must have a verified email.' },
      };
    }

    const contactResp = await fetch(
      `${cfg.url}/rest/v1/cerria_profile_contacts?near_account_id=eq.${encodeURIComponent(
        recipientAccount,
      )}&email=eq.${encodeURIComponent(authedEmail)}&select=near_account_id&limit=1`,
      {
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${cfg.key}`,
        },
      },
    );
    const contactRows = contactResp.ok ? ((await contactResp.json().catch(() => [])) as unknown[]) : [];
    if (!Array.isArray(contactRows) || contactRows.length === 0) {
      return {
        status: 403,
        payload: { ok: false, error: 'Authenticated user does not own this NEAR account.' },
      };
    }

    if (activeWelcomeGiftClaims.has(recipientAccount)) {
      return {
        status: 429,
        payload: { ok: false, error: 'Welcome Pass claim already in progress for this account.' },
      };
    }
    activeWelcomeGiftClaims.add(recipientAccount);

    try {
    let existingProfile: {
      owned_token_ids: string[];
      cerbuck_balance: number;
      cercoin_balance: number;
      respite_balance: number;
      display_name: string;
    } | null = null;
    if (cfg) {
      try {
        const [txCheckResp, profileCheckResp] = await Promise.all([
          fetch(
            `${cfg.url}/rest/v1/cerria_market_transactions?select=id,amount,near_tx_hash&actor_near_account=eq.${encodeURIComponent(
              recipientAccount,
            )}&action_type=eq.claim_tester_welcome_pass&limit=10`,
            {
              headers: {
                apikey: cfg.key,
                Authorization: `Bearer ${cfg.key}`,
              },
            },
          ),
          fetch(
            `${cfg.url}/rest/v1/cerria_profiles?select=owned_token_ids,cerbuck_balance,cercoin_balance,respite_balance,display_name&near_account_id=eq.${encodeURIComponent(
              recipientAccount,
            )}&limit=1`,
            {
              headers: {
                apikey: cfg.key,
                Authorization: `Bearer ${cfg.key}`,
              },
            },
          ),
        ]);
        if (txCheckResp.ok) {
          const rows = (await txCheckResp.json().catch(() => [])) as Array<{
            id?: string;
            amount?: number | string | null;
            near_tx_hash?: string | null;
          }>;
          const verifiedClaimRow = Array.isArray(rows)
            ? rows.find((r) => Number(r?.amount || 0) > 0 && Boolean(String(r?.near_tx_hash || '').trim()))
            : undefined;
          if (verifiedClaimRow) {
            return {
              status: 200,
              payload: {
                ok: true,
                alreadyClaimed: true,
                soulboundItemId: TESTER_PASS_SOULBOUND_ID,
                txHash: verifiedClaimRow.near_tx_hash || '',
                amountNear: 0,
                amountCerbuck: 0,
                amountCercoin: 0,
              },
            };
          }
        }
        if (profileCheckResp.ok) {
          const profRows = (await profileCheckResp.json().catch(() => [])) as Array<{
            owned_token_ids?: string[] | null;
            cerbuck_balance?: number | null;
            cercoin_balance?: number | null;
            respite_balance?: number | null;
            display_name?: string | null;
          }>;
          if (Array.isArray(profRows) && profRows.length > 0) {
            const row = profRows[0]!;
            const tokens = Array.isArray(row.owned_token_ids) ? row.owned_token_ids : [];
            existingProfile = {
              owned_token_ids: tokens,
              cerbuck_balance: Math.max(0, Math.floor(Number(row.cerbuck_balance ?? 0))),
              cercoin_balance: Math.max(0, Math.floor(Number(row.cercoin_balance ?? 0))),
              respite_balance: Math.max(0, Number(row.respite_balance ?? 0)),
              display_name: String(row.display_name || '').trim(),
            };
            if (tokens.includes(TESTER_PASS_SOULBOUND_ID)) {
              return {
                status: 200,
                payload: {
                  ok: true,
                  alreadyClaimed: true,
                  soulboundItemId: TESTER_PASS_SOULBOUND_ID,
                  txHash: '',
                  amountNear: 0,
                  amountCerbuck: 0,
                  amountCercoin: 0,
                },
              };
            }
          }
        }
      } catch {
        // continue with server-side persistence below
      }
    }

    const isDirectSubOfMaster =
      recipientAccount.endsWith(`.${masterAccountId}`) &&
      recipientAccount.slice(0, -(masterAccountId.length + 1)).indexOf('.') === -1;

    const persistServerClaimRecord = async (
      txHash: string,
      amountNear: number,
    ): Promise<{ nextCerbuck: number; nextCercoin: number }> => {
      const baseCerbuck = existingProfile?.cerbuck_balance ?? 0;
      const baseCercoin = existingProfile?.cercoin_balance ?? 0;
      const nextCerbuck = Math.min(1_000_000, baseCerbuck + GIFT_CERBUCK);
      const nextCercoin = Math.min(1_000_000, baseCercoin + GIFT_CERCOIN);
      const mergedTokens = Array.from(
        new Set([...(existingProfile?.owned_token_ids ?? []), TESTER_PASS_SOULBOUND_ID]),
      ).slice(0, 100);
      if (!cfg) return { nextCerbuck, nextCercoin };
      try {
        await fetch(`${cfg.url}/rest/v1/cerria_market_transactions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.key,
            Authorization: `Bearer ${cfg.key}`,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            merchant_id: 'lobby_cafe',
            actor_near_account: recipientAccount,
            action_type: 'claim_tester_welcome_pass',
            item_id: TESTER_PASS_SOULBOUND_ID,
            currency: 'NEAR',
            amount: amountNear,
            unit_price: 1,
            reasoning_summary: `Cerria Tester Welcome Pass (Soulbound) from Hana · +${amountNear.toFixed(2)} NEAR + ${GIFT_CERBUCK.toLocaleString()} CerBucks + ${GIFT_CERCOIN} CerCoins`,
            near_tx_hash: txHash || null,
          }),
        });
      } catch {
        // non-fatal
      }
      try {
        const nowIso = new Date().toISOString();
        if (existingProfile !== null) {
          await fetch(
            `${cfg.url}/rest/v1/cerria_profiles?near_account_id=eq.${encodeURIComponent(
              recipientAccount,
            )}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                apikey: cfg.key,
                Authorization: `Bearer ${cfg.key}`,
                Prefer: 'return=minimal',
              },
              body: JSON.stringify({
                cerbuck_balance: nextCerbuck,
                cercoin_balance: nextCercoin,
                owned_token_ids: mergedTokens,
                updated_at: nowIso,
              }),
            },
          );
        } else {
          const fallbackName = (recipientAccount.split('.')[0] || 'Citizen').slice(0, 24);
          await fetch(`${cfg.url}/rest/v1/cerria_profiles?on_conflict=near_account_id`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.key,
              Authorization: `Bearer ${cfg.key}`,
              Prefer: 'resolution=merge-duplicates,return=minimal',
            },
            body: JSON.stringify({
              near_account_id: recipientAccount,
              auth_mode: isDirectSubOfMaster ? 'social_invisible' : 'wallet_selector',
              display_name: fallbackName,
              cerbuck_balance: nextCerbuck,
              cercoin_balance: nextCercoin,
              respite_balance: 0,
              warzone_gold: 0,
              owned_token_ids: mergedTokens,
              unlocked_skins: ['default'],
              updated_at: nowIso,
            }),
          });
        }
      } catch {
        // non-fatal
      }
      return { nextCerbuck, nextCercoin };
    };

    if (!masterSecret) {
      return {
        status: 503,
        payload: {
          ok: false,
          error: 'Welcome Pass relayer is temporarily unavailable (master key not configured).',
        },
      };
    }
    if (recipientAccount === masterAccountId) {
      return {
        status: 400,
        payload: {
          ok: false,
          error: 'Master treasury account cannot claim the Tester Welcome Pass.',
        },
      };
    }

    try {
      const { keyObject, pubKeyBytes, pubKeyFormatted } = parseMasterEd25519KeyPair(masterSecret);
      const accessKeyView = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'view_access_key',
        finality: 'final',
        account_id: masterAccountId,
        public_key: pubKeyFormatted,
      });
      const nextNonce = BigInt(accessKeyView.nonce) + 1n;
      const blockHashBytes = base58Decode(String(accessKeyView.block_hash));
      if (blockHashBytes.length !== 32) {
        return {
          status: 500,
          payload: { ok: false, error: 'Invalid NEAR RPC block hash length.' },
        };
      }

      // Check whether recipient already exists on-chain. If it is a citizen sub-account
      // of masterAccountId that wasn't created on-chain yet, create + fund + attach keys
      // atomically in one transaction so the player's in-game wallet works immediately.
      let recipientExists = false;
      try {
        await nearRpcCall(rpcUrl, 'query', {
          request_type: 'view_account',
          finality: 'final',
          account_id: recipientAccount,
        });
        recipientExists = true;
      } catch {
        recipientExists = false;
      }

      const transferAction = Buffer.concat([Buffer.from([3]), borshU128(GIFT_NEAR_YOCTO)]);
      const giftActions: Buffer[] = [];

      if (!recipientExists && isDirectSubOfMaster) {
        const rawSessionPub =
          typeof body.sessionPublicKey === 'string' ? body.sessionPublicKey.trim() : '';
        const sessionClean = rawSessionPub.replace(/^ed25519:/i, '');
        const sessionPubBytes = sessionClean.length > 10 ? base58Decode(sessionClean) : null;

        giftActions.push(Buffer.from([0])); // Action::CreateAccount
        giftActions.push(transferAction); // Action::Transfer (1.50 NEAR)
        giftActions.push(
          Buffer.concat([
            Buffer.from([5]),
            borshPubKeyEd25519(pubKeyBytes),
            borshU64(0n),
            Buffer.from([1]), // FullAccess recovery key for master
          ]),
        );
        if (
          sessionPubBytes &&
          sessionPubBytes.length === 32 &&
          Buffer.compare(Buffer.from(sessionPubBytes), Buffer.from(pubKeyBytes)) !== 0
        ) {
          giftActions.push(
            Buffer.concat([
              Buffer.from([5]),
              borshPubKeyEd25519(sessionPubBytes),
              borshU64(0n),
              Buffer.from([1]), // FullAccess in-game browser key
            ]),
          );
        }
      } else {
        giftActions.push(transferAction);
      }

      const txBytes = Buffer.concat([
        borshString(masterAccountId),
        borshPubKeyEd25519(pubKeyBytes),
        borshU64(nextNonce),
        borshString(recipientAccount),
        Buffer.from(blockHashBytes),
        borshU32(giftActions.length),
        ...giftActions,
      ]);
      const txHash = crypto.createHash('sha256').update(txBytes).digest();
      const signature = crypto.sign(null, txHash, keyObject);
      const signedTxBytes = Buffer.concat([txBytes, Buffer.from([0]), signature]);

      const broadcast = await nearRpcCall(rpcUrl, 'broadcast_tx_commit', [
        signedTxBytes.toString('base64'),
      ]);
      if (
        broadcast?.status &&
        typeof broadcast.status === 'object' &&
        'Failure' in broadcast.status
      ) {
        throw new Error(`NEAR transfer failed: ${JSON.stringify(broadcast.status.Failure)}`);
      }
      const confirmedHash = String(broadcast?.transaction?.hash || base58Encode(txHash));
      const { nextCerbuck, nextCercoin } = await persistServerClaimRecord(
        confirmedHash,
        GIFT_NEAR_AMOUNT,
      );
      return {
        status: 200,
        payload: {
          ok: true,
          alreadyClaimed: false,
          soulboundItemId: TESTER_PASS_SOULBOUND_ID,
          txHash: confirmedHash,
          amountNear: GIFT_NEAR_AMOUNT,
          amountCerbuck: GIFT_CERBUCK,
          amountCercoin: GIFT_CERCOIN,
          cerbuckBalance: nextCerbuck,
          cercoinBalance: nextCercoin,
        },
      };
    } catch (err) {
      // NEVER record a 0-NEAR claim or lock the account when the on-chain transfer fails!
      const rawMsg = err instanceof Error ? err.message : 'On-chain NEAR transfer failed.';
      const friendlyMsg = /NotEnoughBalance/i.test(rawMsg)
        ? 'Cerria Testnet faucet treasury is temporarily low on NEAR. Please try again in a moment.'
        : rawMsg;
      return {
        status: 503,
        payload: {
          ok: false,
          error: friendlyMsg,
        },
      };
    }
    } finally {
      activeWelcomeGiftClaims.delete(recipientAccount);
    }
  }

  if (action === 'ensure_respite_storage') {
    const targetAccount = String(body.accountId || '')
      .trim()
      .toLowerCase();
    if (
      targetAccount.length < 3 ||
      targetAccount.length > 64 ||
      !/^[a-z0-9._-]+$/.test(targetAccount)
    ) {
      return {
        status: 400,
        payload: { ok: false, error: 'Valid NEAR accountId is required for RESPITE storage registration.' },
      };
    }

    const isCerriaManagedAccount =
      targetAccount === masterAccountId ||
      (targetAccount.endsWith(`.${masterAccountId}`) &&
        targetAccount.slice(0, -(masterAccountId.length + 1)).indexOf('.') === -1);
    if (!isCerriaManagedAccount) {
      return {
        status: 403,
        payload: {
          ok: false,
          error: 'Recipient account is not registered to receive RESPITE.',
        },
      };
    }

    // Verify the Cerria sub-account actually exists on-chain before sponsoring storage
    try {
      const acctView = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'view_account',
        finality: 'final',
        account_id: targetAccount,
      });
      if (!acctView || !acctView.amount) {
        return {
          status: 404,
          payload: { ok: false, error: 'Recipient account is not registered.' },
        };
      }
    } catch {
      return {
        status: 404,
        payload: { ok: false, error: 'Recipient account is not registered.' },
      };
    }

    const respiteContractId =
      process.env.VITE_NEAR_RESPITE_CONTRACT_ID || 'respite.cerria-social.testnet';

    // Check if recipient is already registered on the RESPITE NEP-141 contract
    try {
      const argsB64 = Buffer.from(JSON.stringify({ account_id: targetAccount }), 'utf8').toString(
        'base64',
      );
      const view = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'call_function',
        finality: 'final',
        account_id: respiteContractId,
        method_name: 'storage_balance_of',
        args_base64: argsB64,
      });
      if (Array.isArray(view?.result)) {
        const parsed = JSON.parse(Buffer.from(view.result).toString('utf8'));
        if (parsed && typeof parsed === 'object' && parsed.total) {
          return {
            status: 200,
            payload: { ok: true, alreadyRegistered: true, accountId: targetAccount },
          };
        }
      }
    } catch {
      // fall through to registration attempt
    }

    if (!masterSecret) {
      return {
        status: 503,
        payload: { ok: false, error: 'Relayer key not configured for RESPITE storage registration.' },
      };
    }

    try {
      const { keyObject, pubKeyBytes, pubKeyFormatted } = parseMasterEd25519KeyPair(masterSecret);
      const accessKeyView = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'view_access_key',
        finality: 'final',
        account_id: masterAccountId,
        public_key: pubKeyFormatted,
      });
      const nextNonce = BigInt(accessKeyView.nonce) + 1n;
      const blockHashBytes = base58Decode(String(accessKeyView.block_hash));
      if (blockHashBytes.length !== 32) {
        return { status: 500, payload: { ok: false, error: 'Invalid NEAR RPC block hash length.' } };
      }

      const argsJson = Buffer.from(JSON.stringify({ account_id: targetAccount }), 'utf8');
      const STORAGE_DEPOSIT_YOCTO = 1_250_000_000_000_000_000_000n; // 0.00125 NEAR
      const GAS_30_TGAS = 30_000_000_000_000n;
      const fnCallAction = Buffer.concat([
        Buffer.from([2]), // Action::FunctionCall
        borshString('storage_deposit'),
        borshU32(argsJson.length),
        argsJson,
        borshU64(GAS_30_TGAS),
        borshU128(STORAGE_DEPOSIT_YOCTO),
      ]);

      const txBytes = Buffer.concat([
        borshString(masterAccountId),
        borshPubKeyEd25519(pubKeyBytes),
        borshU64(nextNonce),
        borshString(respiteContractId),
        Buffer.from(blockHashBytes),
        borshU32(1),
        fnCallAction,
      ]);
      const txHash = crypto.createHash('sha256').update(txBytes).digest();
      const signature = crypto.sign(null, txHash, keyObject);
      const signedTxBytes = Buffer.concat([txBytes, Buffer.from([0]), signature]);

      const broadcast = await nearRpcCall(rpcUrl, 'broadcast_tx_commit', [
        signedTxBytes.toString('base64'),
      ]);
      if (
        broadcast?.status &&
        typeof broadcast.status === 'object' &&
        'Failure' in broadcast.status
      ) {
        throw new Error(`storage_deposit failed: ${JSON.stringify(broadcast.status.Failure)}`);
      }
      return {
        status: 200,
        payload: {
          ok: true,
          alreadyRegistered: false,
          accountId: targetAccount,
          txHash: String(broadcast?.transaction?.hash || base58Encode(txHash)),
        },
      };
    } catch (err) {
      return {
        status: 503,
        payload: {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not register recipient RESPITE storage.',
        },
      };
    }
  }

  if (action === 'verify_catalog_purchase') {
    const txHash = String(body.txHash || '').trim();
    const buyerAccountId = String(body.buyerAccountId || '')
      .trim()
      .toLowerCase();
    const skuId = String(body.skuId || '').trim();
    const itemTitle = String(body.itemTitle || skuId || 'Catalog Item').trim().slice(0, 120);
    const quantity = Math.max(1, Math.min(99, Math.floor(Number(body.quantity) || 1)));
    const expectedRespite = Math.max(1, Math.round(Number(body.expectedRespite) || 0));
    const merchantId = String(body.merchantId || 'lobby_cafe').trim().slice(0, 48);

    if (!isValidNearTxHashFormat(txHash)) {
      return {
        status: 400,
        payload: { ok: false, code: 'invalid_tx_hash', error: 'Invalid transaction receipt hash.' },
      };
    }
    if (
      buyerAccountId.length < 3 ||
      buyerAccountId.length > 64 ||
      !/^[a-z0-9._-]+$/.test(buyerAccountId)
    ) {
      return {
        status: 400,
        payload: { ok: false, code: 'invalid_buyer', error: 'Valid buyer account is required.' },
      };
    }
    if (!skuId || skuId.length > 120) {
      return {
        status: 400,
        payload: { ok: false, code: 'invalid_sku', error: 'Valid item SKU is required.' },
      };
    }

    const cfg = relayerSupabaseConfig();

    // 1. Replay Attack Guard — check if this txHash was already redeemed in Supabase
    if (cfg) {
      try {
        const replayResp = await fetch(
          `${cfg.url}/rest/v1/cerria_market_transactions?select=id,actor_near_account,item_id,amount,near_tx_hash&near_tx_hash=eq.${encodeURIComponent(
            txHash,
          )}&limit=5`,
          {
            headers: {
              apikey: cfg.key,
              Authorization: `Bearer ${cfg.key}`,
            },
          },
        );
        if (replayResp.ok) {
          const existingRows = (await replayResp.json().catch(() => [])) as Array<{
            actor_near_account?: string | null;
            item_id?: string | null;
            near_tx_hash?: string | null;
          }>;
          const replayCheck = evaluatePurchaseTxReplay(existingRows, buyerAccountId, skuId);
          if (replayCheck.status === 'replay_blocked') {
            return {
              status: 409,
              payload: {
                ok: false,
                code: 'replay_blocked',
                error: replayCheck.reason,
              },
            };
          }
          if (replayCheck.status === 'idempotent_same_order') {
            return {
              status: 200,
              payload: {
                ok: true,
                verified: true,
                alreadyVerified: true,
                txHash,
                skuId,
              },
            };
          }
        }
      } catch {
        // continue to live RPC verification; DB write below will still enforce persistence
      }
    }

    // 2. Fetch live transaction directly from NEAR JSON-RPC (with short retry for fresh broadcast propagation)
    const respiteContractId =
      process.env.VITE_NEAR_RESPITE_CONTRACT_ID || 'respite.cerria-social.testnet';
    const treasuryAccountId =
      process.env.VITE_NEAR_TREASURY_ACCOUNT_ID ||
      process.env.VITE_CERRIA_TREASURY_ACCOUNT_ID ||
      'treasury.cerria-social.testnet';
    const assetsContractId =
      process.env.VITE_NEAR_ASSETS_CONTRACT_ID || 'assets.cerria-social.testnet';

    let rpcTxResult: NearRpcTxResult | null = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const res = (await nearRpcCall(rpcUrl, 'tx', [
          txHash,
          buyerAccountId,
        ])) as NearRpcTxResult;
        if (res && res.transaction && res.status) {
          rpcTxResult = res;
          break;
        }
      } catch {
        // retry shortly if RPC node hasn't finalized/indexed yet
      }
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
    }

    const verification = evaluateNearCatalogPurchaseRpcResult({
      txResult: rpcTxResult,
      buyerAccountId,
      skuId,
      quantity,
      expectedRespite,
      respiteContractId,
      treasuryAccountId,
      assetsContractId,
    });

    if (!verification.ok) {
      return {
        status: verification.code === 'tx_not_found' ? 404 : 400,
        payload: {
          ok: false,
          verified: false,
          code: verification.code,
          error: verification.error,
        },
      };
    }

    // 3. Query live post-purchase RESPITE balance from chain for authoritative profile sync
    let liveRespiteBalance: number | undefined;
    try {
      const balArgsB64 = Buffer.from(
        JSON.stringify({ account_id: buyerAccountId }),
        'utf8',
      ).toString('base64');
      const balView = await nearRpcCall(rpcUrl, 'query', {
        request_type: 'call_function',
        finality: 'final',
        account_id: respiteContractId,
        method_name: 'ft_balance_of',
        args_base64: balArgsB64,
      });
      if (Array.isArray(balView?.result)) {
        const rawStr = JSON.parse(Buffer.from(balView.result).toString('utf8'));
        const rawUnits = BigInt(String(rawStr || '0').trim());
        liveRespiteBalance = Math.max(0, Number(rawUnits / RESPITE_UNITS_PER_WHOLE));
      }
    } catch {
      liveRespiteBalance = undefined;
    }

    // 4. Persist authoritative verified receipt & fulfill owned_token_ids server-side in Supabase
    if (cfg) {
      try {
        await fetch(`${cfg.url}/rest/v1/cerria_market_transactions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.key,
            Authorization: `Bearer ${cfg.key}`,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            merchant_id: merchantId,
            actor_near_account: buyerAccountId,
            action_type: 'VERIFIED_BUY_ITEM',
            item_id: skuId,
            currency: 'RESPITE',
            amount: verification.paidWholeRespite,
            unit_price: 1,
            reasoning_summary: `Verified purchase: ${quantity > 1 ? `${quantity}× ` : ''}${itemTitle} (${verification.paidWholeRespite} RESPITE)`,
            near_tx_hash: txHash,
          }),
        });

        const profResp = await fetch(
          `${cfg.url}/rest/v1/cerria_profiles?select=owned_token_ids,respite_balance&near_account_id=eq.${encodeURIComponent(
            buyerAccountId,
          )}&limit=1`,
          {
            headers: {
              apikey: cfg.key,
              Authorization: `Bearer ${cfg.key}`,
            },
          },
        );
        let prevOwned: string[] = [];
        if (profResp.ok) {
          const rows = (await profResp.json().catch(() => [])) as Array<{
            owned_token_ids?: string[] | null;
          }>;
          if (Array.isArray(rows) && rows[0] && Array.isArray(rows[0].owned_token_ids)) {
            prevOwned = rows[0].owned_token_ids.map((x) => String(x));
          }
        }
        const STACKABLE_FURNITURE_SKUS = new Set([
          'tatami_tea_table',
          'sakura_bonsai_pot',
          'shoji_lamp_arch',
          'velvet_lounge_sofa',
          'retro_arcade_cab',
          'katana_display_stand',
          'zen_koi_aquarium',
        ]);
        const mergedOwned = STACKABLE_FURNITURE_SKUS.has(skuId)
          ? [...prevOwned, ...Array.from({ length: quantity }, () => skuId)]
          : Array.from(new Set([...prevOwned, skuId]));
        const patchPayload: Record<string, unknown> = {
          owned_token_ids: mergedOwned,
          updated_at: new Date().toISOString(),
        };
        if (typeof liveRespiteBalance === 'number') {
          patchPayload.respite_balance = liveRespiteBalance;
        }
        await fetch(
          `${cfg.url}/rest/v1/cerria_profiles?near_account_id=eq.${encodeURIComponent(
            buyerAccountId,
          )}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.key,
              Authorization: `Bearer ${cfg.key}`,
              Prefer: 'return=minimal',
            },
            body: JSON.stringify(patchPayload),
          },
        );
      } catch {
        // Verification succeeded on-chain even if Supabase is transiently unavailable
      }
    }

    return {
      status: 200,
      payload: {
        ok: true,
        verified: true,
        txHash,
        skuId,
        methodName: verification.methodName,
        receiverId: verification.receiverId,
        paidWholeRespite: verification.paidWholeRespite,
        liveRespiteBalance,
      },
    };
  }

  return {
    status: 400,
    payload: { ok: false, error: `Unsupported relayer action: ${action}` },
  };
}

const RELAYER_ALLOWED_ORIGINS = [
  'https://cerria-social-games.vercel.app',
  'https://cettac1716.github.io',
  'https://buddies-rouge.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
];

export default async function handler(req: any, res: any): Promise<void> {
  const requestOrigin = String(req.headers?.origin || '');
  if (RELAYER_ALLOWED_ORIGINS.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  try {
    let body: Record<string, unknown>;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }
    const forwardedFor = String(req.headers?.['x-forwarded-for'] || '')
      .split(',')[0]
      .trim();
    const clientIp = forwardedFor || String(req.socket?.remoteAddress || '');
    const clientIpHash = clientIp
      ? crypto.createHash('sha256').update(clientIp).digest('hex')
      : '';
    const authHeader =
      typeof req.headers?.authorization === 'string' ? req.headers.authorization : undefined;
    const result = await handleNearRelayerRequest(body, clientIpHash, authHeader);
    res.status(result.status).json(result.payload);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected server error',
    });
  }
}
