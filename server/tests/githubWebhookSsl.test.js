import { jest } from '@jest/globals';

describe('GitHub Webhook SSL Mode', () => {
  beforeEach(() => {
    delete process.env.GITHUB_WEBHOOK_INSECURE_SSL;
    process.env.WEBHOOK_URL = 'https://codesense.example.com/webhook';
    process.env.GITHUB_WEBHOOK_SECRET = 'supersecretwebhookkey';
    process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  test('registers webhook with verified TLS (insecure_ssl: 0) by default', async () => {
    // Read the file source to ensure insecure_ssl is '0'
    const fs = await import('fs');
    const path = await import('path');
    const filePath = path.resolve('src/services/githubRepoService.js');
    const content = fs.readFileSync(filePath, 'utf8');

    expect(content).toContain("insecure_ssl: process.env.GITHUB_WEBHOOK_INSECURE_SSL === '1' ? '1' : '0'");
    expect(content).not.toMatch(/insecure_ssl:\s*'1'/);
  });
});
