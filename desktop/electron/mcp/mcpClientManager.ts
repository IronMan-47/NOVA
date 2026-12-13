import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { McpServerRegistry } from './serverRegistry';
import { GmailIntegration } from './gmailIntegration';
import {
  McpServerConfig,
  McpToolDefinition,
  McpExecutionRequest,
  McpExecutionResult,
} from './types';
import { McpToolExecutor } from './toolExecutor';

export class McpClientManager {
  private static instance: McpClientManager;
  private serverRegistry: McpServerRegistry;
  private gmailIntegration: GmailIntegration;
  private activeClients: Map<string, { client: Client; transport: any }> = new Map();

  private constructor() {
    this.serverRegistry = McpServerRegistry.getInstance();
    this.gmailIntegration = GmailIntegration.getInstance();
  }

  public static getInstance(): McpClientManager {
    if (!McpClientManager.instance) {
      McpClientManager.instance = new McpClientManager();
    }
    return McpClientManager.instance;
  }

  public getServers(): McpServerConfig[] {
    return this.serverRegistry.getServers();
  }

  public getServer(id: string): McpServerConfig | undefined {
    return this.serverRegistry.getServer(id);
  }

  public async connectServer(id: string): Promise<{ success: boolean; message: string }> {
    const server = this.serverRegistry.getServer(id);
    if (!server) {
      return { success: false, message: `Server "${id}" not found.` };
    }

    if (id === 'gmail') {
      this.gmailIntegration.refreshServerStatus();
      const updated = this.serverRegistry.getServer('gmail');
      if (updated?.status === 'CONNECTED') {
        return { success: true, message: 'Gmail MCP Server is already authorized and connected.' };
      }
      return {
        success: false,
        message: 'Google Cloud OAuth setup required. Please configure credentials in Integrations.',
      };
    }

    try {
      this.serverRegistry.updateStatus(id, 'CONNECTING', 'Connecting to MCP server...');

      let transport: any;
      if (server.transport === 'stdio') {
        transport = new StdioClientTransport({
          command: server.endpointOrCommand,
          args: server.args || [],
          env: server.env,
        });
      } else {
        transport = new SSEClientTransport(new URL(server.endpointOrCommand));
      }

      const client = new Client(
        { name: 'NOVA-Desktop-Assistant', version: '2.0.0' },
        { capabilities: {} }
      );

      await client.connect(transport);

      // List tools
      const toolsResponse = await client.listTools();
      const toolDefs: McpToolDefinition[] = (toolsResponse.tools || []).map((t: any) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        permissionLevel: 'read_only',
        serverName: server.name,
      }));

      server.tools = toolDefs;
      this.activeClients.set(id, { client, transport });
      this.serverRegistry.updateStatus(id, 'CONNECTED', `Connected. ${toolDefs.length} tools available.`);

      return { success: true, message: `Successfully connected to ${server.name}` };
    } catch (err: any) {
      const errorMsg = err?.message || String(err);
      this.serverRegistry.updateStatus(id, 'ERROR', `Connection failed: ${errorMsg}`);
      return { success: false, message: errorMsg };
    }
  }

  public async disconnectServer(id: string): Promise<{ success: boolean }> {
    if (id === 'gmail') {
      this.gmailIntegration.disconnect();
      return { success: true };
    }

    const active = this.activeClients.get(id);
    if (active) {
      try {
        await active.transport.close();
      } catch {}
      this.activeClients.delete(id);
    }
    this.serverRegistry.updateStatus(id, 'DISCONNECTED', 'Disconnected by user.');
    return { success: true };
  }

  public async getAllTools(): Promise<McpToolDefinition[]> {
    const allTools: McpToolDefinition[] = [];
    const servers = this.serverRegistry.getServers();

    for (const server of servers) {
      if (server.tools && server.tools.length > 0) {
        allTools.push(...server.tools);
      }
    }
    return allTools;
  }

  public async executeTool(request: McpExecutionRequest): Promise<McpExecutionResult> {
    if (request.serverId === 'gmail') {
      return await this.gmailIntegration.executeTool(request);
    }

    const active = this.activeClients.get(request.serverId);
    if (!active) {
      return {
        success: false,
        toolName: request.toolName,
        error: `Server "${request.serverId}" is not currently connected.`,
      };
    }

    const server = this.serverRegistry.getServer(request.serverId);
    const tool = (server?.tools || []).find((t) => t.name === request.toolName);
    if (!tool) {
      return {
        success: false,
        toolName: request.toolName,
        error: `Tool "${request.toolName}" was not found on server "${request.serverId}".`,
      };
    }

    const perm = McpToolExecutor.validatePermissions(tool, request);
    if (!perm.allowed) {
      if (perm.requiresConfirmation) {
        return {
          success: false,
          toolName: request.toolName,
          requiresConfirmation: true,
          confirmationPrompt: perm.reason || 'This tool requires user confirmation.',
          previewData: request.parameters,
        };
      }
      return {
        success: false,
        toolName: request.toolName,
        error: perm.reason || 'Permission denied by security policy.',
      };
    }

    try {
      const response = await active.client.callTool({
        name: request.toolName,
        arguments: request.parameters,
      });

      const content = JSON.stringify(response.content || response);
      const sanitized = McpToolExecutor.sanitizeExternalContent(content);

      return {
        success: !response.isError,
        toolName: request.toolName,
        content: sanitized.sanitized,
        data: response,
        isUntrustedContent: sanitized.flagged,
      };
    } catch (err: any) {
      return {
        success: false,
        toolName: request.toolName,
        error: `MCP Tool Execution Error: ${err?.message || err}`,
      };
    }
  }
}
