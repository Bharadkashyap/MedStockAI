import crypto from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // unambiguous Base32-like charset

function getEncryptionKey() {
  const raw = process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!raw || String(raw).length < 8) {
    throw new Error('TOTP encryption requires TOTP_ENCRYPTION_KEY or JWT_SECRET to be configured.');
  }
  return crypto.createHash('sha256').update(`medstock-totp-aes256-v1:${raw}`).digest();
}

/**
 * Encrypts a plaintext Base32 TOTP secret using AES-256-GCM before storing in MongoDB.
 */
export function encryptTotpSecret(plainSecret) {
  if (!plainSecret) throw new Error('Secret is required for encryption');
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainSecret), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts a stored AES-256-GCM TOTP secret payload.
 */
export function decryptTotpSecret(payload) {
  if (!payload || typeof payload !== 'string') {
    throw new Error('Invalid encrypted TOTP payload');
  }
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted TOTP payload version');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Generates a new RFC 6238 TOTP secret, otpauth URI, and QR code PNG Data URL.
 */
export async function generateTotpSetup({ email, issuer = 'MedStock AI' }) {
  const secret = generateSecret();
  const otpauthUrl = generateURI({
    issuer,
    label: String(email || '').trim().toLowerCase(),
    secret,
  });
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 240,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  return { secret, otpauthUrl, qrCodeDataUrl };
}

/**
 * Validates a 6-digit RFC 6238 TOTP code. Returns { valid, timeStep }.
 * Allows 30s tolerance (adjacent step for minor clock drift).
 */
export function verifyTotpCode(secret, code, { epochTolerance = 30, epoch } = {}) {
  const cleanCode = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false };
  }
  const opts = { token: cleanCode, secret, epochTolerance };
  if (typeof epoch === 'number') opts.epoch = epoch;
  const result = verifySync(opts);
  return {
    valid: Boolean(result?.valid),
    timeStep: typeof result?.timeStep === 'number' ? result.timeStep : undefined,
  };
}

export function normalizeRecoveryCode(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function hashRecoveryDigest(userId, salt, normalizedCode) {
  return crypto
    .createHash('sha256')
    .update(`medstock-backup-v1:${String(userId)}:${salt}:${normalizedCode}`)
    .digest('hex');
}

/**
 * Generates one-time backup recovery codes (XXXXX-XXXXX) and salted SHA-256 hashes.
 * Only hashes + salts are persisted; plainCodes are shown to the user exactly once.
 */
export function generateBackupCodes(userId, count = 8) {
  const plainCodes = [];
  const hashedDocs = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(10);
    let raw = '';
    for (let j = 0; j < 10; j++) {
      raw += RECOVERY_ALPHABET[bytes[j] % RECOVERY_ALPHABET.length];
    }
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5)}`;
    const salt = crypto.randomBytes(8).toString('hex');
    const codeHash = hashRecoveryDigest(userId, salt, raw);
    plainCodes.push(formatted);
    hashedDocs.push({ codeHash, salt, used: false, usedAt: null });
  }
  return { plainCodes, hashedDocs };
}

/**
 * Verifies a submitted recovery code in constant time against unused stored hashes.
 * Marks the matched entry as used on success.
 */
export function verifyAndConsumeBackupCode(user, candidateCode, { consume = true } = {}) {
  const normalized = normalizeRecoveryCode(candidateCode);
  if (!normalized || normalized.length !== 10) {
    return { matched: false };
  }
  const entries = user?.twoFactor?.backupCodes;
  if (!Array.isArray(entries) || entries.length === 0) {
    return { matched: false };
  }

  for (const entry of entries) {
    if (entry.used || !entry.codeHash || !entry.salt) continue;
    const expectedBuf = Buffer.from(entry.codeHash, 'hex');
    const actualBuf = Buffer.from(hashRecoveryDigest(user._id, entry.salt, normalized), 'hex');
    if (expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      if (consume) {
        entry.used = true;
        entry.usedAt = new Date();
      }
      const remaining = entries.filter((item) => !item.used).length;
      return { matched: true, remaining };
    }
  }

  return { matched: false };
}

export function hashChallengeId(challengeId) {
  return crypto.createHash('sha256').update(String(challengeId || '')).digest('hex');
}

export function constantTimeEqualHex(aHex, bHex) {
  if (!aHex || !bHex || typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}
