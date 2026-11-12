import crypto from 'crypto';

// Setup valid 32-byte (64 hex characters) key for test
const testKey = crypto.randomBytes(32).toString('hex');
process.env.TOKEN_ENCRYPTION_KEY = testKey;

describe('Encryption Utility (AES-256-GCM)', () => {
  let encrypt, decrypt;

  beforeAll(async () => {
    const mod = await import('../src/utils/encryption.js');
    encrypt = mod.encrypt;
    decrypt = mod.decrypt;
  });

  test('encrypts and decrypts text correctly with AES-256-GCM', () => {
    const secret = 'gho_mySecretGitHubOAuthToken12345';
    const encrypted = encrypt(secret);

    // Verify format: iv:authTag:ciphertext (3 parts)
    const parts = encrypted.split(':');
    expect(parts.length).toBe(3);
    expect(parts[0].length).toBe(24); // 12-byte IV in hex
    expect(parts[1].length).toBe(32); // 16-byte auth tag in hex

    const decrypted = decrypt(encrypted);
    expect(decrypted).toBe(secret);
  });

  test('detects ciphertext tampering (authenticated encryption)', () => {
    const secret = 'sensitive_data';
    const encrypted = encrypt(secret);
    const parts = encrypted.split(':');

    // Tamper with encrypted data
    const lastByte = parseInt(parts[2].slice(-2), 16);
    const flippedByte = (lastByte ^ 0xff).toString(16).padStart(2, '0');
    const tamperedData = parts[2].slice(0, -2) + flippedByte;
    const tamperedEncrypted = `${parts[0]}:${parts[1]}:${tamperedData}`;

    expect(() => decrypt(tamperedEncrypted)).toThrow();
  });

  test('detects authentication tag tampering', () => {
    const secret = 'sensitive_data';
    const encrypted = encrypt(secret);
    const parts = encrypted.split(':');

    // Tamper with auth tag (flip first byte)
    const firstByte = parseInt(parts[1].slice(0, 2), 16);
    const flippedByte = (firstByte ^ 0x01).toString(16).padStart(2, '0');
    const tamperedTag = flippedByte + parts[1].slice(2);
    const tamperedEncrypted = `${parts[0]}:${tamperedTag}:${parts[2]}`;

    expect(() => decrypt(tamperedEncrypted)).toThrow();
  });

  test('decrypts legacy AES-256-CBC format for backwards compatibility', () => {
    // Generate legacy 2-part AES-256-CBC ciphertext: iv:ciphertext
    const keyBuf = Buffer.from(testKey, 'hex');
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', keyBuf, iv);
    const legacyEncrypted = Buffer.concat([
      cipher.update('legacy-token-data', 'utf8'),
      cipher.final(),
    ]);
    const legacyString = `${iv.toString('hex')}:${legacyEncrypted.toString('hex')}`;

    const decrypted = decrypt(legacyString);
    expect(decrypted).toBe('legacy-token-data');
  });

  test('rejects invalid ciphertext format', () => {
    expect(() => decrypt('invalid-string')).toThrow('Invalid encrypted text format');
  });
});
