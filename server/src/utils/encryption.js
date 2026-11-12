import crypto from 'crypto';

const rawKey = process.env.TOKEN_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY;

if (!rawKey) {
  throw new Error(
    'Missing required environment variable: TOKEN_ENCRYPTION_KEY. ' +
    'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
  );
}

const KEY = Buffer.from(rawKey, 'hex');
if (KEY.length !== 32) {
  throw new Error(
    `Invalid TOKEN_ENCRYPTION_KEY length: expected 32 bytes (64 hex characters), received ${KEY.length} bytes.`
  );
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended by NIST for AES-GCM
const AUTH_TAG_LENGTH = 16; // 128-bit authentication tag

export function encrypt(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Expected text to encrypt to be a string');
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  const encrypted = Buffer.concat([
    cipher.update(text, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  // Store format: iv:authTag:encryptedData (hex encoded)
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decrypt(text) {
  if (!text || typeof text !== 'string') {
    throw new TypeError('Expected encrypted text to be a string');
  }

  const parts = text.split(':');

  // Authenticated AES-256-GCM format: iv:authTag:encryptedData
  if (parts.length === 3) {
    const [ivHex, authTagHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const encrypted = Buffer.from(encryptedHex, 'hex');

    if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
      throw new Error('Invalid IV or authentication tag length');
    }

    const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  // Backwards-compatible legacy AES-256-CBC format: iv:encryptedData
  if (parts.length === 2) {
    const [ivHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const encrypted = Buffer.from(encryptedHex, 'hex');

    const decipher = crypto.createDecipheriv('aes-256-cbc', KEY, iv);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  throw new Error('Invalid encrypted text format');
}
