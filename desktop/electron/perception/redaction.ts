export interface RedactionResult {
  redacted: string;
  redactionCount: number;
}

const SENSITIVE_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  // Private key blocks
  {
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: '[REDACTED_PRIVATE_KEY]',
  },
  // Bearer tokens in headers or text
  {
    regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    replacement: 'Bearer [REDACTED_TOKEN]',
  },
  // Known API key prefixes (OpenAI, Google, GitHub, Groq, Slack)
  {
    regex: /\b(?:sk-[A-Za-z0-9_\-]{16,}|AIza[0-9A-Za-z\-_]{20,}|ghp_[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9\-]{10,})\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  // Key-value secret assignments (password=..., api_key: ..., token=..., secret=...)
  {
    regex: /\b(password|passwd|pwd|secret|api_key|apikey|access_token|auth_token|client_secret)\s*([:=])\s*(['"]?)(?!\[REDACTED)([^\s'"\r\n]{4,})\3/gi,
    replacement: '$1$2$3[REDACTED]$3',
  },
];

/**
 * Redacts common credentials, API keys, and secrets from perceived text
 * so sensitive information is not exposed in logs or AI context.
 */
export function redactSensitiveText(text: string): RedactionResult {
  if (!text || typeof text !== 'string') {
    return { redacted: '', redactionCount: 0 };
  }

  let redacted = text;
  let redactionCount = 0;

  for (const { regex, replacement } of SENSITIVE_PATTERNS) {
    regex.lastIndex = 0;
    const matches = redacted.match(regex);
    if (matches && matches.length > 0) {
      redactionCount += matches.length;
      redacted = redacted.replace(regex, replacement);
    }
  }

  return { redacted, redactionCount };
}
