export type ModelId = 'gemini-3.5-flash-lite' | 'gemini-helium';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type PermissionMode = 'auto' | 'ask' | 'deny';

export interface ToolPermissions {
  readFiles: PermissionMode;
  writeFiles: PermissionMode;
  deleteFiles: PermissionMode;
  executeCode: PermissionMode;
  webSearch: boolean;
  fetchUrl: boolean;
  gitOperations: boolean;
  spawnSubagents: boolean;
  autoGitSync: boolean;
  allowedPaths: string[]; // Relative folder paths; empty or ["."] means full workspace
}

export interface SubAgentTemplate {
  id: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  allowedTools: string[];
  model?: ModelId;
  createdBy?: 'user' | 'agent' | 'builtin';
  updatedAt: number;
}

export interface AgentSettings {
  model: ModelId;
  thinkingLevel: ThinkingLevel;
  systemPrompt: string;
  permissions: ToolPermissions;
  gitAuthorName: string;
  gitAuthorEmail: string;
  gitAutoCommitPrefix: string;
  theme: 'dark' | 'light';
}

export interface SourceLink {
  url: string;
  title?: string;
}

export interface ToolExecutionStep {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'awaiting_approval' | 'completed' | 'denied' | 'error';
  result?: unknown;
  summary?: string;
  durationMs?: number;
  parentSubagentId?: string;
}

export interface SubAgentRun {
  id: string;
  name: string;
  role: string;
  task: string;
  status: 'running' | 'completed' | 'error';
  steps: ToolExecutionStep[];
  output?: string;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

export interface PendingApproval {
  approvalId: string;
  toolName: string;
  title: string;
  description: string;
  targetPath?: string;
  diff?: string;
  codePreview?: string;
  language?: string;
  resolved?: 'allow' | 'allow_session' | 'deny';
}

export interface ReactPreviewPayload {
  id: string;
  title: string;
  code: string;
  html: string;
  createdAt: number;
}

export interface GitSyncEvent {
  committed: boolean;
  hash?: string;
  message: string;
  files?: string[];
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  timestamp: number;
  thoughtSummary?: string;
  steps?: ToolExecutionStep[];
  subagents?: SubAgentRun[];
  sources?: SourceLink[];
  previews?: ReactPreviewPayload[];
  gitSyncs?: GitSyncEvent[];
  approvals?: PendingApproval[];
  isStreaming?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  systemPromptOverride?: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  updatedAt: number;
  extension?: string;
}

export interface GitStatusInfo {
  isRepo: boolean;
  branch: string;
  remoteUrl: string;
  clean: boolean;
  ahead: number;
  behind: number;
  changes: Array<{ status: string; path: string }>;
  commits: Array<{ hash: string; author: string; date: string; message: string }>;
}

export interface CodeRunResult {
  language: 'python' | 'node' | 'react';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  previewHtml?: string;
}

export type ActiveTab = 'chat' | 'files' | 'subagents' | 'settings';
