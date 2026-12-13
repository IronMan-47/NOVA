import { shell } from 'electron';
import http from 'http';
import url from 'url';
import { McpCredentialStore } from './credentialStore';
import { McpServerRegistry, GMAIL_APPROVED_TOOLS } from './serverRegistry';
import { McpExecutionRequest, McpExecutionResult, GmailAuthConfig } from './types';
import { McpToolExecutor } from './toolExecutor';
import { GmailMcpClient } from './gmailMcpClient';
import { DraftConfirmationManager } from './draftConfirmationManager';

function decodeBase64Url(data: string): string {
  try {
    return Buffer.from(data, 'base64url').toString('utf-8');
  } catch {
    return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
  }
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function unescapeHtml(text: string): string {
  if (!text) return '';
  return text
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function extractMessageBody(part: any): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return unescapeHtml(decodeBase64Url(part.body.data));
  }
  if (part.parts && Array.isArray(part.parts)) {
    for (const subPart of part.parts) {
      const found = extractMessageBody(subPart);
      if (found) return found;
    }
  }
  if (part.mimeType === 'text/html' && part.body?.data) {
    const html = decodeBase64Url(part.body.data);
    const stripped = html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return unescapeHtml(stripped);
  }
  return '';
}

function formatEmailDate(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday = d.toDateString() === yesterday.toDateString();

    const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (isToday) return `Today at ${timeStr}`;
    if (isYesterday) return `Yesterday at ${timeStr}`;
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ` at ${timeStr}`;
  } catch {
    return dateStr;
  }
}

function parseSender(fromStr?: string): { name: string; email: string; display: string } {
  if (!fromStr) return { name: 'Unknown', email: '', display: 'Unknown' };
  const match = fromStr.match(/^"?([^"<]+)"?\s*(?:<([^>]+)>)?$/);
  if (match) {
    const name = match[1]?.trim() || '';
    const email = match[2]?.trim() || '';
    return {
      name: name || email,
      email: email,
      display: email && name && name !== email ? `${name} <${email}>` : name || email,
    };
  }
  return { name: fromStr, email: fromStr, display: fromStr };
}

export class GmailIntegration {
  private static instance: GmailIntegration;
  private credentialStore: McpCredentialStore;
  private serverRegistry: McpServerRegistry;
  private activeOAuthServer: http.Server | null = null;
  private mcpClient: GmailMcpClient;
  private isRefreshing = false;

  private constructor() {
    this.credentialStore = McpCredentialStore.getInstance();
    this.serverRegistry = McpServerRegistry.getInstance();
    this.mcpClient = new GmailMcpClient('https://gmailmcp.googleapis.com/mcp/v1');
    this.refreshServerStatus();
  }

  public static getInstance(): GmailIntegration {
    if (!GmailIntegration.instance) {
      GmailIntegration.instance = new GmailIntegration();
    }
    return GmailIntegration.instance;
  }

  public getAuthConfig(): GmailAuthConfig {
    const clientId = this.credentialStore.getCredential('gmail_client_id') || '';
    const secret = this.credentialStore.getCredential('gmail_client_secret') || '';
    const refreshToken = this.credentialStore.getCredential('gmail_refresh_token') || '';
    const userEmail = this.credentialStore.getCredential('gmail_user_email') || '';

    return {
      clientId,
      clientSecret: secret ? '••••••••' : '',
      refreshToken: refreshToken ? '••••••••' : '',
      userEmail,
    };
  }

  public isConfigured(): boolean {
    const clientId = this.credentialStore.getCredential('gmail_client_id');
    const secret = this.credentialStore.getCredential('gmail_client_secret');
    return Boolean(clientId && secret);
  }

  public isAuthenticated(): boolean {
    const refreshToken = this.credentialStore.getCredential('gmail_refresh_token');
    return Boolean(refreshToken);
  }

  public refreshServerStatus(): void {
    const server = this.serverRegistry.getServer('gmail');
    if (!server) return;

    if (!this.isConfigured()) {
      server.isConfigured = false;
      server.enabled = false;
      this.serverRegistry.updateStatus(
        'gmail',
        'NOT_CONFIGURED',
        'Google Cloud OAuth credentials not configured. Please add Client ID & Secret.'
      );
    } else if (!this.isAuthenticated()) {
      server.isConfigured = true;
      server.enabled = false;
      this.serverRegistry.updateStatus(
        'gmail',
        'CONFIGURED',
        'Credentials configured. Sign in with Google to authorize NOVA Gmail MCP access.'
      );
    } else {
      server.isConfigured = true;
      server.enabled = true;
      this.serverRegistry.updateStatus(
        'gmail',
        'CONNECTED',
        'Authorized with Google Gmail MCP Server.'
      );
    }
  }

  public saveConfig(clientId: string, clientSecret: string): { success: boolean; message: string } {
    if (!clientId.trim() || !clientSecret.trim()) {
      return { success: false, message: 'Client ID and Secret cannot be empty.' };
    }

    this.credentialStore.setCredential('gmail_client_id', clientId.trim());
    this.credentialStore.setCredential('gmail_client_secret', clientSecret.trim());
    this.refreshServerStatus();

    return {
      success: true,
      message: 'Gmail credentials saved securely via safeStorage.',
    };
  }

  public async startOAuthFlow(): Promise<{ success: boolean; authUrl?: string; error?: string }> {
    const clientId = this.credentialStore.getCredential('gmail_client_id');
    const clientSecret = this.credentialStore.getCredential('gmail_client_secret');

    if (!clientId || !clientSecret) {
      return {
        success: false,
        error: 'Please configure Google Cloud Client ID and Secret first.',
      };
    }

    // Google Official Gmail MCP scopes (read & compose only, strictly NO send, NO delete)
    const scopes = [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/userinfo.email',
    ];

    const redirectUri = 'http://127.0.0.1:8765/oauth2callback';

    const authUrl =
      `https://accounts.google.com/o/oauth2/v2/auth?` +
      `client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent(scopes.join(' '))}` +
      `&access_type=offline` +
      `&prompt=consent`;

    try {
      if (this.activeOAuthServer) {
        this.activeOAuthServer.close();
      }

      this.activeOAuthServer = http.createServer(async (req, res) => {
        try {
          const parsed = url.parse(req.url || '', true);
          if (parsed.pathname === '/oauth2callback') {
            const code = parsed.query.code as string;
            const error = parsed.query.error as string;

            if (error) {
              res.writeHead(400, { 'Content-Type': 'text/html' });
              res.end('<h3>OAuth Error</h3><p>' + error + '</p>');
              return;
            }

            if (code) {
              res.writeHead(200, { 'Content-Type': 'text/html' });
              res.end(
                '<h3>Authentication Successful!</h3><p>You can close this tab and return to NOVA.</p>'
              );

              // Exchange authorization code for tokens
              await this.exchangeCodeForTokens(code, redirectUri);
            }
          }
        } finally {
          setTimeout(() => {
            if (this.activeOAuthServer) {
              this.activeOAuthServer.close();
              this.activeOAuthServer = null;
            }
          }, 2000);
        }
      });

      this.activeOAuthServer.listen(8765, '127.0.0.1');

      // Open browser for user authorization
      await shell.openExternal(authUrl);

      return { success: true, authUrl };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  private async exchangeCodeForTokens(code: string, redirectUri: string): Promise<void> {
    const clientId = this.credentialStore.getCredential('gmail_client_id');
    const clientSecret = this.credentialStore.getCredential('gmail_client_secret');

    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId || '',
          client_secret: clientSecret || '',
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      const data = await response.json();
      if (data.refresh_token) {
        this.credentialStore.setCredential('gmail_refresh_token', data.refresh_token);
      }
      if (data.access_token) {
        this.credentialStore.setCredential('gmail_access_token', data.access_token);
        const expiresInSec = Number(data.expires_in) || 3600;
        this.credentialStore.setCredential('gmail_token_expiry', String(Date.now() + expiresInSec * 1000));
      }

      // Fetch user profile email
      if (data.access_token) {
        try {
          const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${data.access_token}` },
          });
          const userData = await userRes.json();
          if (userData.email) {
            this.credentialStore.setCredential('gmail_user_email', userData.email);
          }
        } catch {}
      }

      this.refreshServerStatus();
      console.log('[GmailIntegration] Successfully authenticated and stored OAuth tokens.');
    } catch (err) {
      console.error('[GmailIntegration] Failed to exchange code for tokens:', err);
    }
  }

  public disconnect(): { success: boolean } {
    this.credentialStore.removeCredential('gmail_refresh_token');
    this.credentialStore.removeCredential('gmail_access_token');
    this.credentialStore.removeCredential('gmail_user_email');
    this.credentialStore.removeCredential('gmail_token_expiry');
    this.refreshServerStatus();
    return { success: true };
  }

  public async ensureAccessToken(): Promise<string | null> {
    const refreshToken = this.credentialStore.getCredential('gmail_refresh_token');
    const clientId = this.credentialStore.getCredential('gmail_client_id');
    const clientSecret = this.credentialStore.getCredential('gmail_client_secret');

    if (!refreshToken || !clientId || !clientSecret) {
      return null;
    }

    const expiryStr = this.credentialStore.getCredential('gmail_token_expiry');
    const token = this.credentialStore.getCredential('gmail_access_token');

    // Refresh proactively if within 60 seconds of expiration or missing token
    const now = Date.now();
    const expiryTime = expiryStr ? Number(expiryStr) : 0;
    const isExpiredOrExpiringSoon = !token || (expiryTime > 0 && now >= expiryTime - 60000);

    if (isExpiredOrExpiringSoon) {
      return await this.refreshAccessToken();
    }

    return token;
  }

  public async refreshAccessToken(): Promise<string | null> {
    if (this.isRefreshing) {
      // Prevent concurrent/infinite refresh loops
      await new Promise((res) => setTimeout(res, 500));
      return this.credentialStore.getCredential('gmail_access_token');
    }

    this.isRefreshing = true;
    const refreshToken = this.credentialStore.getCredential('gmail_refresh_token');
    const clientId = this.credentialStore.getCredential('gmail_client_id');
    const clientSecret = this.credentialStore.getCredential('gmail_client_secret');

    if (!refreshToken || !clientId || !clientSecret) {
      this.isRefreshing = false;
      return null;
    }

    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
        }),
      });

      const data = await response.json();
      if (response.ok && data.access_token) {
        this.credentialStore.setCredential('gmail_access_token', data.access_token);
        const expiresInSec = Number(data.expires_in) || 3600;
        this.credentialStore.setCredential('gmail_token_expiry', String(Date.now() + expiresInSec * 1000));
        return data.access_token;
      } else {
        console.error('[GmailIntegration] Token refresh failed:', data);
        if (data.error === 'invalid_grant') {
          // Token revoked or expired
          this.serverRegistry.updateStatus(
            'gmail',
            'AUTH_EXPIRED',
            'Google OAuth authorization has expired or was revoked. Please sign in again in Integrations.'
          );
        }
        return null;
      }
    } catch (err) {
      console.error('[GmailIntegration] Error refreshing access token:', err);
      return null;
    } finally {
      this.isRefreshing = false;
    }
  }

  private async fetchGmailWithAuth(endpoint: string, options: RequestInit = {}): Promise<Response> {
    let token = await this.ensureAccessToken();
    if (!token) {
      throw new Error('Not authenticated with Gmail.');
    }

    let res = await fetch(endpoint, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

    if (res.status === 401) {
      token = await this.refreshAccessToken();
      if (!token) {
        throw new Error('OAuth access token expired and automatic refresh failed.');
      }
      res = await fetch(endpoint, {
        ...options,
        headers: {
          ...(options.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
    }

    return res;
  }

  /**
   * Accurate Unread Counting Algorithm:
   * Pages through threads matching query up to a safety ceiling (500 threads).
   * Inspects message-level labelIds to distinguish total unread messages from unread conversations.
   */
  private async executeSearchThreads(parameters: Record<string, any>): Promise<McpExecutionResult> {
    const rawQuery = (parameters.query && parameters.query.trim()) || 'is:unread -in:draft';
    const isUnreadQuery = /is:unread/i.test(rawQuery);
    const maxPreviewResults = Math.min(Math.max(Number(parameters.maxResults) || 5, 1), 20);

    let totalUnreadMessages = 0;
    let totalUnreadThreads = 0;
    const SAFETY_CEILING_THREADS = 500;
    let countedThreads = 0;
    let pageToken: string | undefined = undefined;

    // Collect threads for accurate counting
    const threadsDetails: Array<{
      id: string;
      subject: string;
      senderName: string;
      senderEmail: string;
      senderDisplay: string;
      date: string;
      snippet: string;
      unread: boolean;
    }> = [];

    // Loop through pages up to the safety ceiling
    do {
      const pageSize = 50;
      const pageUrl = `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=${encodeURIComponent(
        rawQuery
      )}&maxResults=${pageSize}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;

      const res = await this.fetchGmailWithAuth(pageUrl);
      if (!res.ok) {
        const errText = await res.text();
        return {
          success: false,
          toolName: 'search_threads',
          error: `Gmail API search error (${res.status}): ${errText}`,
        };
      }

      const pageData = await res.json();
      const threadsOnPage: Array<{ id: string; snippet?: string }> = pageData.threads || [];
      if (threadsOnPage.length === 0) break;

      for (const t of threadsOnPage) {
        countedThreads++;
        if (countedThreads > SAFETY_CEILING_THREADS) break;

        try {
          const detailRes = await this.fetchGmailWithAuth(
            `https://gmail.googleapis.com/gmail/v1/users/me/threads/${t.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`
          );
          if (detailRes.ok) {
            const detailData = await detailRes.json();
            const msgs = detailData.messages || [];
            let unreadInThread = 0;

            for (const m of msgs) {
              if (m.labelIds && Array.isArray(m.labelIds) && m.labelIds.includes('UNREAD')) {
                unreadInThread++;
              }
            }

            if (unreadInThread > 0) {
              totalUnreadMessages += unreadInThread;
              totalUnreadThreads++;
            }

            // Capture preview for top display candidates
            if (threadsDetails.length < maxPreviewResults) {
              const lastMsg = msgs[msgs.length - 1];
              const headers = (lastMsg && lastMsg.payload && lastMsg.payload.headers) || [];
              const getHeader = (name: string) =>
                headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

              const subject = unescapeHtml(getHeader('Subject') || '(No Subject)');
              const from = getHeader('From') || 'Unknown Sender';
              const dateStr = getHeader('Date') || '';
              const parsedFrom = parseSender(from);

              threadsDetails.push({
                id: t.id,
                subject,
                senderName: parsedFrom.name,
                senderEmail: parsedFrom.email,
                senderDisplay: parsedFrom.display,
                date: formatEmailDate(dateStr),
                snippet: unescapeHtml((t.snippet || lastMsg?.snippet || '').trim()),
                unread: unreadInThread > 0,
              });
            }
          }
        } catch (err) {
          console.warn(`[GmailIntegration] Error inspecting thread ${t.id}:`, err);
        }
      }

      pageToken = pageData.nextPageToken;
    } while (pageToken && countedThreads < SAFETY_CEILING_THREADS);

    if (threadsDetails.length === 0 && totalUnreadMessages === 0) {
      const cleanMsg = `Sir, no emails were found matching "${rawQuery}". Your inbox is clear.`;
      return {
        success: true,
        toolName: 'search_threads',
        content: cleanMsg,
        data: { threads: [], totalUnreadMessages: 0, totalUnreadThreads: 0 },
      };
    }

    let headerText = '';
    if (isUnreadQuery) {
      const ceilingNote = countedThreads >= SAFETY_CEILING_THREADS ? ` (counted up to safety ceiling of ${SAFETY_CEILING_THREADS} threads)` : '';
      headerText = `Sir, you currently have **${totalUnreadMessages.toLocaleString()} unread emails** across **${totalUnreadThreads.toLocaleString()} conversations** in your inbox${ceilingNote}.\n\nHere are your most recent unread messages:`;
    } else {
      headerText = `Sir, here are the emails matching "${rawQuery}":`;
    }

    const items = threadsDetails.map((td, idx) => {
      return `### ${idx + 1}. ${td.subject}\n• **Sender:** ${td.senderDisplay}\n• **Date:** ${td.date}\n• **Preview:** ${td.snippet || 'No preview available'}`;
    });

    const fullContent = `${headerText}\n\n${items.join('\n\n')}`;
    const sanitized = McpToolExecutor.sanitizeExternalContent(fullContent);

    return {
      success: true,
      toolName: 'search_threads',
      content: sanitized.cleanText,
      data: {
        threads: threadsDetails,
        totalUnreadMessages,
        totalUnreadThreads,
      },
      isUntrustedContent: sanitized.flagged,
    };
  }

  private async executeGetThread(parameters: Record<string, any>): Promise<McpExecutionResult> {
    const threadId = parameters.threadId;
    if (!threadId) {
      return {
        success: false,
        toolName: 'get_thread',
        error: 'Missing required parameter "threadId".',
      };
    }

    const res = await this.fetchGmailWithAuth(
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`
    );
    if (!res.ok) {
      const errText = await res.text();
      return {
        success: false,
        toolName: 'get_thread',
        error: `Gmail API thread retrieval error (${res.status}): ${errText}`,
      };
    }

    const threadData = await res.json();
    const messages = threadData.messages || [];
    if (messages.length === 0) {
      return {
        success: false,
        toolName: 'get_thread',
        error: `Thread "${threadId}" contains no messages.`,
      };
    }

    const firstMsg = messages[0];
    const lastMsg = messages[messages.length - 1];
    const headers = (firstMsg.payload && firstMsg.payload.headers) || [];
    const getHeader = (name: string) =>
      headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

    const subject = unescapeHtml(getHeader('Subject') || '(No Subject)');
    const from = getHeader('From') || 'Unknown Sender';
    const dateStr = getHeader('Date') || '';
    const parsedFrom = parseSender(from);

    const bodyText = extractMessageBody(lastMsg.payload) || lastMsg.snippet || '';

    const attachments: Array<{ filename: string; mimeType: string; size: number }> = [];
    function scanAttachments(part: any) {
      if (part.filename && part.body && part.body.attachmentId) {
        attachments.push({
          filename: part.filename,
          mimeType: part.mimeType,
          size: part.body.size || 0,
        });
      }
      if (part.parts && Array.isArray(part.parts)) {
        part.parts.forEach(scanAttachments);
      }
    }
    messages.forEach((m: any) => {
      if (m.payload) scanAttachments(m.payload);
    });

    const actionLines: string[] = [];
    const bodyLines = bodyText.split('\n');
    for (const line of bodyLines) {
      const trimmed = line.trim();
      if (
        /\b(?:deadline|due\s+date|action\s+required|please\s+(?:review|confirm|reply|submit|send|update)|urgent|by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|end of day|eod))\b/i.test(trimmed) &&
        trimmed.length < 150
      ) {
        actionLines.push(trimmed);
      }
    }

    const summaryParts = [
      `### Email Summary: ${subject}`,
      `• **Sender:** ${parsedFrom.display}`,
      `• **Date:** ${formatEmailDate(dateStr)}`,
      `• **Thread Messages:** ${messages.length}`,
      `\n**Main Content:**\n${bodyText.substring(0, 1000)}${bodyText.length > 1000 ? '...' : ''}`,
    ];

    if (actionLines.length > 0) {
      summaryParts.push(`\n**Action Items / Deadlines:**\n${actionLines.slice(0, 3).map((a) => `• ${a}`).join('\n')}`);
    } else {
      summaryParts.push(`\n**Action Items / Deadlines:**\n• None explicitly noted.`);
    }

    if (attachments.length > 0) {
      summaryParts.push(`\n**Attachments (${attachments.length}):**\n${attachments.map((a) => `• ${a.filename} (${(a.size / 1024).toFixed(1)} KB)`).join('\n')}`);
    }

    const fullContent = summaryParts.join('\n');
    const sanitized = McpToolExecutor.sanitizeExternalContent(fullContent);

    return {
      success: true,
      toolName: 'get_thread',
      content: sanitized.cleanText,
      data: {
        threadId,
        subject,
        sender: parsedFrom,
        date: dateStr,
        messageCount: messages.length,
        attachments,
        bodyText,
      },
      isUntrustedContent: sanitized.flagged,
    };
  }

  private async executeListLabels(): Promise<McpExecutionResult> {
    const res = await this.fetchGmailWithAuth('https://gmail.googleapis.com/gmail/v1/users/me/labels');
    if (!res.ok) {
      return {
        success: false,
        toolName: 'list_labels',
        error: `Gmail API labels error: ${res.statusText}`,
      };
    }
    const data = await res.json();
    const labels = (data.labels || []).map((l: any) => `• **${l.name}** (${l.messagesTotal || 0} messages, ${l.messagesUnread || 0} unread)`);
    return {
      success: true,
      toolName: 'list_labels',
      content: `### Gmail Mailbox Labels:\n${labels.join('\n')}`,
      data: data.labels,
    };
  }

  private async executeListDrafts(parameters: Record<string, any>): Promise<McpExecutionResult> {
    const maxResults = Math.min(Math.max(Number(parameters.maxResults) || 5, 1), 20);
    const res = await this.fetchGmailWithAuth(`https://gmail.googleapis.com/gmail/v1/users/me/drafts?maxResults=${maxResults}`);
    if (!res.ok) {
      return {
        success: false,
        toolName: 'list_drafts',
        error: `Gmail API drafts error: ${res.statusText}`,
      };
    }
    const data = await res.json();
    const drafts = data.drafts || [];
    if (drafts.length === 0) {
      return {
        success: true,
        toolName: 'list_drafts',
        content: 'Sir, you have no pending drafts in your Gmail account.',
        data: [],
      };
    }
    return {
      success: true,
      toolName: 'list_drafts',
      content: `### Recent Gmail Drafts (${drafts.length}):\n${drafts.map((d: any, i: number) => `${i + 1}. Draft ID: \`${d.id}\` (Thread ID: \`${d.message?.threadId}\`)`).join('\n')}`,
      data: drafts,
    };
  }

  private async executeCreateDraft(parameters: Record<string, any>): Promise<McpExecutionResult> {
    const { to, subject, body } = parameters;
    if (!to || !subject || !body) {
      return {
        success: false,
        toolName: 'create_draft',
        error: 'Missing required parameters. "to", "subject", and "body" are required.',
      };
    }

    const rawRfc2822 = [
      `To: ${to}`,
      `Subject: ${subject}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      `MIME-Version: 1.0`,
      ``,
      body,
    ].join('\r\n');

    const encoded = encodeBase64Url(rawRfc2822);

    const res = await this.fetchGmailWithAuth('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          raw: encoded,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        success: false,
        toolName: 'create_draft',
        error: `Gmail API draft creation error (${res.status}): ${errText}`,
      };
    }

    const data = await res.json();
    return {
      success: true,
      toolName: 'create_draft',
      content: `Draft successfully created in your Gmail account:\n• **Draft ID:** \`${data.id}\`\n• **To:** ${to}\n• **Subject:** ${subject}\n\n**Body Preview:**\n${body}`,
      data: {
        draftId: data.id,
        to,
        subject,
      },
    };
  }

  /**
   * Executes approved Gmail tools.
   * Priority 1: Genuine MCP first via https://gmailmcp.googleapis.com/mcp/v1.
   * If official server requires Google Workspace Developer Preview enrollment,
   * honestly documents this in transportUsed and engages supplementary fallback.
   */
  public async executeTool(request: McpExecutionRequest): Promise<McpExecutionResult> {
    const tool = GMAIL_APPROVED_TOOLS.find((t) => t.name === request.toolName);
    if (!tool) {
      return {
        success: false,
        toolName: request.toolName,
        error: `Tool "${request.toolName}" is not an approved Gmail MCP tool.`,
      };
    }

    // Permission and confirmation check
    if (tool.name === 'create_draft') {
      const { to, subject, body } = request.parameters || {};
      if (!request.approvalToken) {
        // Register pending draft requiring explicit user confirmation
        const pending = DraftConfirmationManager.getInstance().registerPendingDraft(
          to || '',
          subject || '',
          body || ''
        );
        return {
          success: false,
          toolName: 'create_draft',
          requiresConfirmation: true,
          approvalToken: pending.token,
          expiresAt: pending.expiresAt,
          confirmationPrompt: `Sir, I have prepared a draft email to **${to}** with subject "${subject}". Would you like me to save this draft in Gmail?`,
          previewData: { to, subject, body },
        };
      } else {
        // Verify and consume single-use approval token
        const check = DraftConfirmationManager.getInstance().verifyAndConsume(request.approvalToken, {
          to,
          subject,
          body,
        });
        if (!check.valid) {
          return {
            success: false,
            toolName: 'create_draft',
            error: `Draft authorization failed: ${check.reason}`,
          };
        }
      }
    }

    // Authentication check
    if (!this.isAuthenticated()) {
      return {
        success: false,
        toolName: request.toolName,
        error:
          'SETUP_REQUIRED: Gmail MCP Server is not authenticated. Please configure Google OAuth credentials in Integrations.',
      };
    }

    const token = await this.ensureAccessToken();
    if (!token) {
      return {
        success: false,
        toolName: request.toolName,
        error: 'Unable to acquire valid Google OAuth access token.',
      };
    }

    // 1. Genuine Google Gmail MCP Streamable HTTP attempt
    try {
      const mcpRes = await this.mcpClient.callTool(token, request.toolName, request.parameters || {});
      if (mcpRes.success && !mcpRes.isError && mcpRes.content) {
        return {
          success: true,
          toolName: request.toolName,
          content: typeof mcpRes.content === 'string' ? mcpRes.content : JSON.stringify(mcpRes.content),
          data: mcpRes.content,
          transportUsed: 'Official Google Gmail MCP (Streamable HTTP / JSON-RPC 2.0)',
        };
      } else {
        console.log(
          `[GmailIntegration] Official MCP server response: ${mcpRes.error || 'Preview enrollment required'}. Engaging supplementary Gmail REST fallback.`
        );
      }
    } catch (err: any) {
      console.log(`[GmailIntegration] Official MCP client attempt: ${err?.message}. Engaging supplementary fallback.`);
    }

    // 2. Supplementary Gmail REST API Fallback
    try {
      let result: McpExecutionResult;
      switch (request.toolName) {
        case 'search_threads':
          result = await this.executeSearchThreads(request.parameters || {});
          break;
        case 'get_thread':
          result = await this.executeGetThread(request.parameters || {});
          break;
        case 'list_labels':
          result = await this.executeListLabels();
          break;
        case 'list_drafts':
          result = await this.executeListDrafts(request.parameters || {});
          break;
        case 'create_draft':
          result = await this.executeCreateDraft(request.parameters || {});
          break;
        default:
          return {
            success: false,
            toolName: request.toolName,
            error: `Unsupported tool: ${request.toolName}`,
          };
      }

      result.transportUsed = 'Gmail API (Supplementary Fallback - Workspace Preview Enrollment Required)';
      return result;
    } catch (err: any) {
      return {
        success: false,
        toolName: request.toolName,
        error: `Gmail execution error: ${err?.message || err}`,
        transportUsed: 'Gmail API (Supplementary Fallback - Error)',
      };
    }
  }
}
