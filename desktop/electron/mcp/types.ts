export type McpTransportType = 'http' | 'stdio';

export type McpPermissionLevel = 'read_only' | 'draft_confirmation' | 'destructive';

export type McpServerStatus =
  | 'NOT_CONFIGURED'
  | 'CONFIGURED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'AUTH_EXPIRED'
  | 'ERROR'
  | 'SETUP_REQUIRED'
  | 'DISCONNECTED';

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, any>;
  permissionLevel: McpPermissionLevel;
  serverName?: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  transport: McpTransportType;
  endpointOrCommand: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  status: McpServerStatus;
  statusMessage?: string;
  isOfficial?: boolean;
  enabled: boolean;
  tools?: McpToolDefinition[];
  authRequired?: boolean;
  isConfigured?: boolean;
}

export interface McpExecutionRequest {
  serverId: string;
  toolName: string;
  parameters: Record<string, any>;
  confirmedByUser?: boolean;
  approvalToken?: string;
}

export interface McpExecutionResult {
  success: boolean;
  toolName: string;
  content?: string;
  data?: any;
  error?: string;
  requiresConfirmation?: boolean;
  confirmationPrompt?: string;
  previewData?: any;
  approvalToken?: string;
  expiresAt?: number;
  isUntrustedContent?: boolean;
  transportUsed?: string;
}

export interface GmailAuthConfig {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  accessToken?: string;
  tokenExpiry?: number;
  userEmail?: string;
}
