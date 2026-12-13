import { describe, it, expect } from 'vitest';
import { validateEndpoint } from '../electron/validation';

describe('Ollama Endpoint Validation (SSRF Prevention)', () => {
  it('accepts IPv4 loopback http://127.0.0.1:11434', () => {
    const res = validateEndpoint('http://127.0.0.1:11434');
    expect(res.valid).toBe(true);
    expect(res.value).toBe('http://127.0.0.1:11434');
  });

  it('accepts IPv4 loopback with trailing slash and normalizes it', () => {
    const res = validateEndpoint('http://127.0.0.1:11434/');
    expect(res.valid).toBe(true);
    expect(res.value).toBe('http://127.0.0.1:11434');
  });

  it('accepts localhost:11434', () => {
    const res = validateEndpoint('http://localhost:11434');
    expect(res.valid).toBe(true);
    expect(res.value).toBe('http://localhost:11434');
  });

  it('accepts IPv6 loopback http://[::1]:11434', () => {
    const res = validateEndpoint('http://[::1]:11434');
    expect(res.valid).toBe(true);
    expect(res.value).toBe('http://[::1]:11434');
  });

  it('rejects public or remote IP addresses', () => {
    const res1 = validateEndpoint('http://192.168.1.100:11434');
    expect(res1.valid).toBe(false);
    expect(res1.error).toContain('not permitted');

    const res2 = validateEndpoint('http://8.8.8.8:11434');
    expect(res2.valid).toBe(false);
  });

  it('rejects arbitrary or external hostnames', () => {
    const res = validateEndpoint('http://attacker.com:11434');
    expect(res.valid).toBe(false);
    expect(res.error).toContain('not permitted');
  });

  it('rejects non-http protocols (https, ftp, file)', () => {
    const resHttps = validateEndpoint('https://127.0.0.1:11434');
    expect(resHttps.valid).toBe(false);
    expect(resHttps.error).toContain('Only unencrypted local "http:"');

    const resFile = validateEndpoint('file:///etc/passwd');
    expect(resFile.valid).toBe(false);
  });

  it('rejects embedded credentials', () => {
    const res = validateEndpoint('http://admin:secret@127.0.0.1:11434');
    expect(res.valid).toBe(false);
    expect(res.error).toContain('credentials');
  });

  it('rejects non-standard ports', () => {
    const res = validateEndpoint('http://127.0.0.1:8080');
    expect(res.valid).toBe(false);
    expect(res.error).toContain('Only Ollama port 11434');
  });

  it('rejects unexpected paths or query parameters', () => {
    const resPath = validateEndpoint('http://127.0.0.1:11434/api/generate');
    expect(resPath.valid).toBe(false);
    expect(resPath.error).toContain('Custom endpoint path');

    const resQuery = validateEndpoint('http://127.0.0.1:11434?leak=true');
    expect(resQuery.valid).toBe(false);
    expect(resQuery.error).toContain('Query parameters');
  });
});
