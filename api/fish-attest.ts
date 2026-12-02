import {
  ACCOUNT_ID_RE,
  ATTEST_ALLOWED_ORIGINS,
  loadEd25519SignerKey,
  serveAttestation,
  signCanonicalMessage,
  type AttestHandlerResult,
  type Ed25519SignerKey,
} from './_attester.js';

/**
 * Vercel Serverless Function: `/api/fish-attest`
 *
 * Signs fish-catch attestations for the market contract's
 * `mint_fish_nft_attested` (contract v1.4.0+). The client sends the catch
 * parameters, this endpoint validates their shape and plausibility, and
 * returns an ed25519 signature over the canonical message
 *   buddies-fish-mint-v1|<owner>|<token_id>|<species_id>|<water_zone>|<rarity>|<weight_kg_x100>|<issued_at_ms>
 * which the contract verifies on-chain against the attester public key
 * installed at migration time. The private key lives ONLY in the
 * `FISH_ATTESTER_PRIVATE_KEY` environment variable (NEAR format,
 * `ed25519:<base58>`) and never leaves the server.
 *
 * Shared signing plumbing lives in `./_attester`.
 */

// Species plausibility bounds, mirrored from FISH_SPECIES_CATALOG in
// src/game/cerriaFishingMarket.ts (maxWeightKg). A tight 1.05x envelope
// accommodates floating-point rounding near trophy weight without allowing
// artificially inflated fish weights.
const SPECIES_MAX_WEIGHT_KG: Record<string, number> = {
  coral_sardine: 1.8,
  striped_mackerel: 3.4,
  azure_reef_snapper: 6.2,
  golden_harbor_tuna: 16.0,
  nebula_coelacanth: 34.0,
  oasis_silver_carp: 2.4,
  emerald_oasis_perch: 3.1,
  sakura_nishikigoi: 6.8,
  volt_fin_arapaima: 19.5,
  astral_dragon_arowana: 29.0,
};

const RARITY_TIERS = new Set(['Common', 'Uncommon', 'Rare', 'Epic', 'Mythic', 'Legendary']);
const TOKEN_ID_RE = /^nep171-fish-[a-z0-9_]+-\d{4}$/;

const FISH_ATTEST_RATE_WINDOW_MS = 60_000;
const FISH_ATTEST_MAX_PER_WINDOW = 30;
const fishAttestBuckets = new Map<string, number[]>();

function isRateLimited(bucketKey: string): boolean {
  const now = Date.now();
  const prev = fishAttestBuckets.get(bucketKey) ?? [];
  const recent = prev.filter((ts) => now - ts < FISH_ATTEST_RATE_WINDOW_MS);
  if (recent.length >= FISH_ATTEST_MAX_PER_WINDOW) {
    fishAttestBuckets.set(bucketKey, recent);
    return true;
  }
  recent.push(now);
  fishAttestBuckets.set(bucketKey, recent);
  return false;
}

export async function handleFishAttestRequest(
  body: Record<string, unknown>,
  clientKey = '',
): Promise<AttestHandlerResult> {
  const secret = process.env.FISH_ATTESTER_PRIVATE_KEY ?? '';
  if (!secret) {
    return {
      status: 503,
      payload: { ok: false, error: 'Fish attestation is not configured on the server.' },
    };
  }

  const playerAccount = typeof body.playerAccount === 'string' ? body.playerAccount.trim() : '';
  const tokenId = typeof body.tokenId === 'string' ? body.tokenId.trim() : '';
  const speciesId = typeof body.speciesId === 'string' ? body.speciesId.trim() : '';
  const waterZone = typeof body.waterZone === 'string' ? body.waterZone.trim() : '';
  const rarity = typeof body.rarity === 'string' ? body.rarity.trim() : '';
  const weightKgX100 =
    typeof body.weightKgX100 === 'number' ? Math.floor(body.weightKgX100) : NaN;

  if (!ACCOUNT_ID_RE.test(playerAccount) || playerAccount.length > 64) {
    return { status: 400, payload: { ok: false, error: 'Invalid player account.' } };
  }
  if (isRateLimited(`acct:${playerAccount}`) || (clientKey && isRateLimited(`ip:${clientKey}`))) {
    return {
      status: 429,
      payload: { ok: false, error: 'Too many fish mint attestations requested. Please wait a moment.' },
    };
  }
  if (!TOKEN_ID_RE.test(tokenId)) {
    return { status: 400, payload: { ok: false, error: 'Invalid fish token id.' } };
  }
  const speciesMaxKg = SPECIES_MAX_WEIGHT_KG[speciesId];
  if (speciesMaxKg === undefined) {
    return { status: 400, payload: { ok: false, error: 'Unknown fish species.' } };
  }
  if (!tokenId.startsWith(`nep171-fish-${speciesId}-`)) {
    return { status: 400, payload: { ok: false, error: 'Token id does not match the species.' } };
  }
  if (!RARITY_TIERS.has(rarity)) {
    return { status: 400, payload: { ok: false, error: 'Unknown rarity tier.' } };
  }
  if (!waterZone || waterZone.length > 48) {
    return { status: 400, payload: { ok: false, error: 'Invalid water zone.' } };
  }
  const maxWeightX100 = Math.ceil(speciesMaxKg * 100 * 1.05);
  if (!Number.isFinite(weightKgX100) || weightKgX100 < 1 || weightKgX100 > maxWeightX100) {
    return { status: 400, payload: { ok: false, error: 'Fish weight out of plausible bounds.' } };
  }

  let attester: Ed25519SignerKey;
  try {
    attester = loadEd25519SignerKey(secret, 'FISH_ATTESTER_PRIVATE_KEY');
  } catch {
    return {
      status: 503,
      payload: { ok: false, error: 'Fish attestation key is misconfigured on the server.' },
    };
  }

  const issuedAtMs = Date.now();
  // Canonical message — must stay byte-identical with
  // CerriaMarketContract::fish_mint_attestation_message in the contract.
  const message = [
    'buddies-fish-mint-v1',
    playerAccount,
    tokenId,
    speciesId,
    waterZone,
    rarity,
    String(weightKgX100),
    String(issuedAtMs),
  ].join('|');
  const signatureHex = signCanonicalMessage(attester, message);

  return {
    status: 200,
    payload: {
      ok: true,
      signatureHex,
      issuedAtMs,
      attesterPublicKey: attester.pubKeyFormatted,
    },
  };
}

export default async function handler(req: any, res: any): Promise<void> {
  await serveAttestation(req, res, {
    origins: ATTEST_ALLOWED_ORIGINS,
    allowMethods: 'POST, OPTIONS',
    handlePost: (body, clientIp) => handleFishAttestRequest(body, clientIp),
  });
}
