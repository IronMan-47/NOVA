import { McpExecutionRequest, McpExecutionResult, McpToolDefinition } from './types';

export interface McpRpcRequest {
  jsonrpc: '2.0';
  id?: number | string;
  method: string;
  params?: Record<string, any>;
}

export interface McpRpcResponse {
  jsonrpc: '2.0';
  id?: number | string;
  result?: any;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
}

/**
 * Official Google Gmail MCP Streamable HTTP Client
 * Communicates via JSON-RPC 2.0 over Streamable HTTP at https://gmailmcp.googleapis.com/mcp/v1
 */
export class GmailMcpClient {
  private endpoint = 'https://gmailmcp.googleapis.com/mcp/v1';
  private reqId = 1;
  private isInitialized = false;

  constructor(endpoint?: string) {
    if (endpoint) {
      this.endpoint = endpoint;
    }
  }

  /**
   * Performs standard MCP initialization handshake
   */
  public async initialize(accessToken: string, timeoutMs = 8000): Promise<{ success: boolean; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const initPayload: McpRpcRequest = {
        jsonrpc: '2.0',
        id: this.reqId++,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: {
            name: 'NOVA-Desktop-Assistant',
            version: '2.0.0',
          },
        },
      };

      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(initPayload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        return { success: false, error: `MCP initialize HTTP error (${res.status}): ${text}` };
      }

      const parsed = await this.parseMcpResponse(res);
      if (parsed.error) {
        return { success: false, error: parsed.error.message };
      }

      // Send notifications/initialized as per MCP spec
      try {
        await fetch(this.endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'notifications/initialized',
          }),
        });
      } catch {}

      this.isInitialized = true;
      return { success: true };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, error: 'MCP server handshake timed out.' };
      }
      return { success: false, error: err?.message || String(err) };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Discovers tools on the MCP server via tools/list
   */
  public async listTools(accessToken: string, timeoutMs = 8000): Promise<{ success: boolean; tools?: McpToolDefinition[]; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload: McpRpcRequest = {
        jsonrpc: '2.0',
        id: this.reqId++,
        method: 'tools/list',
        params: {},
      };

      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        return { success: false, error: `MCP tools/list failed with status ${res.status}` };
      }

      const parsed = await this.parseMcpResponse(res);
      if (parsed.error) {
        return { success: false, error: parsed.error.message };
      }

      const rawTools = parsed.result?.tools || [];
      const tools: McpToolDefinition[] = rawTools.map((t: any) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        permissionLevel: t.name === 'create_draft' ? 'draft_confirmation' : 'read_only',
        serverName: 'Google Gmail MCP',
      }));

      return { success: true, tools };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Invokes an MCP tool via tools/call over Streamable HTTP JSON-RPC
   */
  public async callTool(
    accessToken: string,
    toolName: string,
    args: Record<string, any>,
    timeoutMs = 15000
  ): Promise<{ success: boolean; content?: any; isError?: boolean; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload: McpRpcRequest = {
        jsonrpc: '2.0',
        id: this.reqId++,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: args,
        },
      };

      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text();
        return { success: false, error: `MCP tools/call failed (${res.status}): ${errText}` };
      }

      const parsed = await this.parseMcpResponse(res);
      if (parsed.error) {
        return { success: false, error: parsed.error.message, isError: true };
      }

      // Check if MCP result contains tool error (e.g. preview enrollment required)
      const isError = Boolean(parsed.result?.isError);
      return {
        success: !isError,
        isError,
        content: parsed.result?.content || parsed.result,
      };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, error: `MCP tool "${toolName}" timed out after ${timeoutMs}ms.` };
      }
      return { success: false, error: err?.message || String(err) };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Parses JSON-RPC response from application/json or text/event-stream
   */
  private async parseMcpResponse(res: Response): Promise<McpRpcResponse> {
    const contentType = res.headers.get('content-type') || '';

    if (contentType.includes('text/event-stream')) {
      const bodyText = await res.text();
      const lines = bodyText.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          const jsonStr = trimmed.substring(5).trim();
          try {
            return JSON.parse(jsonStr);
          } catch {}
        }
      }
      throw new Error('No valid JSON-RPC event data found in event stream');
    }

    return (await res.json()) as McpRpcResponse;
  }
}
