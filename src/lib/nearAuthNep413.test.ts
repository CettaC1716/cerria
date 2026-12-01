import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  computeNep413PayloadHash,
  encodeBase58,
  handleNearAuthRequest,
  verifyNearAuthSessionToken,
} from '../../api/near-auth.ts';

function generateEd25519NearKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  // Last 32 bytes of Ed25519 SPKI DER are the raw public key
  const rawPubKey = spkiDer.subarray(spkiDer.length - 32);
  const nearPublicKey = `ed25519:${encodeBase58(rawPubKey)}`;
  return { privateKey, nearPublicKey };
}

describe('NEP-413 NEAR Backend Authentication (api/near-auth.ts)', () => {
  it('issues challenge, verifies valid NEP-413 Ed25519 signature + FullAccess key, and mints session token', async () => {
    const { privateKey, nearPublicKey } = generateEd25519NearKeypair();

    const ch = await handleNearAuthRequest({
      action: 'challenge',
      accountId: 'alice.cerria.testnet',
      recipient: 'respite.cerria-social.testnet',
    });
    assert.equal(ch.status, 200);
    assert.equal(ch.payload.ok, true);
    const nonceBytes = Buffer.from(String(ch.payload.nonceBase64), 'base64');
    assert.equal(nonceBytes.length, 32);

    const hash = computeNep413PayloadHash({
      message: String(ch.payload.message),
      nonce: nonceBytes,
      recipient: String(ch.payload.recipient),
    });
    const sigBase64 = crypto.sign(null, hash, privateKey).toString('base64');

    const verified = await handleNearAuthRequest(
      {
        action: 'verify',
        accountId: 'alice.cerria.testnet',
        publicKey: nearPublicKey,
        signature: sigBase64,
        message: ch.payload.message,
        nonceBase64: ch.payload.nonceBase64,
        recipient: ch.payload.recipient,
        challengeToken: ch.payload.challengeToken,
      },
      {
        verifyAccessKey: async (acc, pk) => ({
          ok: acc === 'alice.cerria.testnet' && pk === nearPublicKey,
          isFullAccess: true,
        }),
      },
    );
    assert.equal(verified.status, 200);
    assert.equal(verified.payload.verified, true);
    assert.equal(typeof verified.payload.sessionToken, 'string');

    const decoded = verifyNearAuthSessionToken(String(verified.payload.sessionToken));
    assert.ok(decoded);
    assert.equal(decoded.accountId, 'alice.cerria.testnet');
    assert.equal(decoded.publicKey, nearPublicKey);

    // Replay of the exact same nonce must be rejected
    const replay = await handleNearAuthRequest(
      {
        action: 'verify',
        accountId: 'alice.cerria.testnet',
        publicKey: nearPublicKey,
        signature: sigBase64,
        message: ch.payload.message,
        nonceBase64: ch.payload.nonceBase64,
        recipient: ch.payload.recipient,
        challengeToken: ch.payload.challengeToken,
      },
      {
        verifyAccessKey: async () => ({ ok: true, isFullAccess: true }),
      },
    );
    assert.equal(replay.status, 401);
    assert.equal(replay.payload.verified, false);
  });

  it('rejects tampered message or wrong key signature with 401', async () => {
    const { nearPublicKey } = generateEd25519NearKeypair();
    const other = generateEd25519NearKeypair();

    const ch = await handleNearAuthRequest({
      action: 'challenge',
      accountId: 'alice.cerria.testnet',
    });
    const nonceBytes = Buffer.from(String(ch.payload.nonceBase64), 'base64');
    const hash = computeNep413PayloadHash({
      message: String(ch.payload.message),
      nonce: nonceBytes,
      recipient: String(ch.payload.recipient),
    });
    // Signed with wrong private key
    const wrongSig = crypto.sign(null, hash, other.privateKey).toString('base64');

    const res = await handleNearAuthRequest(
      {
        action: 'verify',
        accountId: 'alice.cerria.testnet',
        publicKey: nearPublicKey,
        signature: wrongSig,
        message: ch.payload.message,
        nonceBase64: ch.payload.nonceBase64,
        recipient: ch.payload.recipient,
        challengeToken: ch.payload.challengeToken,
      },
      {
        verifyAccessKey: async () => ({ ok: true, isFullAccess: true }),
      },
    );
    assert.equal(res.status, 401);
    assert.equal(res.payload.verified, false);
  });

  it('rejects FunctionCall (non-FullAccess) key with 403', async () => {
    const { privateKey, nearPublicKey } = generateEd25519NearKeypair();

    const ch = await handleNearAuthRequest({
      action: 'challenge',
      accountId: 'alice.cerria.testnet',
    });
    const nonceBytes = Buffer.from(String(ch.payload.nonceBase64), 'base64');
    const hash = computeNep413PayloadHash({
      message: String(ch.payload.message),
      nonce: nonceBytes,
      recipient: String(ch.payload.recipient),
    });
    const sigBase64 = crypto.sign(null, hash, privateKey).toString('base64');

    const res = await handleNearAuthRequest(
      {
        action: 'verify',
        accountId: 'alice.cerria.testnet',
        publicKey: nearPublicKey,
        signature: sigBase64,
        message: ch.payload.message,
        nonceBase64: ch.payload.nonceBase64,
        recipient: ch.payload.recipient,
        challengeToken: ch.payload.challengeToken,
      },
      {
        verifyAccessKey: async () => ({ ok: true, isFullAccess: false }),
      },
    );
    assert.equal(res.status, 403);
    assert.equal(res.payload.verified, false);
  });
});
