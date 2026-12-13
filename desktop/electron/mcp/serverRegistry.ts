import fs from 'fs';
import { McpServerConfig, McpToolDefinition } from './types';
import { resolveNovaDataFile } from '../appPaths';

export const GMAIL_APPROVED_TOOLS: McpToolDefinition[] = [
  {
    name: 'search_threads',
    description: 'Search Gmail email threads matching a search query (e.g. from, subject, unread).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Gmail query string' },
        maxResults: { type: 'number', description: 'Max results to return (1-20)' },
      },
      required: ['query'],
    },
    permissionLevel: 'read_only',
    serverName: 'Google Gmail MCP',
  },
  {
    name: 'get_thread',
    description: 'Retrieve full email thread details including messages, subjects, and senders.',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: { type: 'string', description: 'The Gmail thread ID' },
      },
      required: ['threadId'],
    },
    permissionLevel: 'read_only',
    serverName: 'Google Gmail MCP',
  },
  {
    name: 'list_labels',
    description: 'List user Gmail mailbox labels and system categories (INBOX, SENT, UNREAD, etc.).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    permissionLevel: 'read_only',
    serverName: 'Google Gmail MCP',
  },
  {
    name: 'list_drafts',
    description: 'List recent draft messages created in Gmail.',
    inputSchema: {
      type: 'object',
      properties: {
        maxResults: { type: 'number', description: 'Max drafts to return' },
      },
    },
    permissionLevel: 'read_only',
    serverName: 'Google Gmail MCP',
  },
  {
    name: 'create_draft',
    description: 'Create an email draft in Gmail. Requires explicit human confirmation before saving.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Recipient email address' },
        subject: { type: 'string', description: 'Subject line' },
        body: { type: 'string', description: 'Draft body text' },
      },
      required: ['to', 'subject', 'body'],
    },
    permissionLevel: 'draft_confirmation',
    serverName: 'Google Gmail MCP',
  },
];

export const INITIAL_MCP_SERVERS: McpServerConfig[] = [
  {
    id: 'gmail',
    name: 'Google Gmail MCP',
    description:
      'Official Google Gmail MCP server (Developer Preview). Search threads, inspect emails, and compose drafts with human confirmation. Direct email sending is strictly prohibited.',
    transport: 'http',
    endpointOrCommand: 'https://gmailmcp.googleapis.com/mcp/v1',
    status: 'SETUP_REQUIRED',
    statusMessage:
      'OAuth 2.0 configuration required. Provide Google Cloud Client ID & Secret in Integrations settings.',
    isOfficial: true,
    enabled: false,
    authRequired: true,
    isConfigured: false,
    tools: GMAIL_APPROVED_TOOLS,
  },
];

export class McpServerRegistry {
  private static instance: McpServerRegistry;
  private filePath: string;
  private servers: Map<string, McpServerConfig> = new Map();

  private constructor() {
    this.filePath = resolveNovaDataFile('mcp_servers.json');
    this.load();
  }

  public static getInstance(): McpServerRegistry {
    if (!McpServerRegistry.instance) {
      McpServerRegistry.instance = new McpServerRegistry();
    }
    return McpServerRegistry.instance;
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const list: McpServerConfig[] = JSON.parse(raw);
        list.forEach((s) => this.servers.set(s.id, s));
      }
    } catch (err) {
      console.warn('[McpServerRegistry] Failed to parse servers file:', err);
    }

    // Ensure initial official servers exist
    INITIAL_MCP_SERVERS.forEach((seed) => {
      if (!this.servers.has(seed.id)) {
        this.servers.set(seed.id, seed);
      }
    });

    this.save();
  }

  private save(): void {
    try {
      const list = Array.from(this.servers.values());
      fs.writeFileSync(this.filePath, JSON.stringify(list, null, 2), 'utf-8');
    } catch (err) {
      console.error('[McpServerRegistry] Failed to save servers:', err);
    }
  }

  public getServers(): McpServerConfig[] {
    return Array.from(this.servers.values());
  }

  public getServer(id: string): McpServerConfig | undefined {
    return this.servers.get(id);
  }

  public saveServer(config: McpServerConfig): McpServerConfig {
    this.servers.set(config.id, config);
    this.save();
    return config;
  }

  public removeServer(id: string): boolean {
    const existed = this.servers.delete(id);
    if (existed) {
      this.save();
    }
    return existed;
  }

  public updateStatus(
    id: string,
    status: McpServerConfig['status'],
    statusMessage?: string
  ): void {
    const server = this.servers.get(id);
    if (server) {
      server.status = status;
      if (statusMessage !== undefined) {
        server.statusMessage = statusMessage;
      }
      this.save();
    }
  }
}
