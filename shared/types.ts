// Types shared by the server and the web UI.

export type ProviderKind = 'anthropic' | 'openai' | 'claude-cli';

export interface Provider {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  models: string[];
  enabled: boolean;
}

export interface ModelRef {
  provider: string; // provider id
  model: string;
}

export type ApprovalPolicy = 'side-effects' | 'always' | 'never';
export type OutputFormat = 'text' | 'markdown' | 'json';

export interface AgentConfig {
  name: string;
  role: string;
  instructions: string;
  model?: ModelRef; // empty = settings.defaultModel
  tools: string[];
  temperature: number;
  maxSteps: number;
  approval: ApprovalPolicy;
  outputFormat: OutputFormat;
  emoji: string;
  color: string;
  skills?: string[]; // Claude Code skills (by name) this agent may use; Claude plan engine only
  shell?: boolean; // let it run commands and edit files in workspace/ (most skills need this)
}

export interface SkillInfo {
  name: string;
  description: string;
  dir: string;
  source: 'workspace' | 'user';
}

export interface AgentDef extends AgentConfig {
  id: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export type NodeType = 'trigger' | 'agent' | 'supervisor' | 'router' | 'approval' | 'tool' | 'output' | 'note';

export interface RouteDef {
  id: string;
  label: string;
  match: string; // keywords (keyword mode) or description (llm mode)
}

export interface NodeData {
  label: string;
  // trigger
  mode?: 'manual' | 'schedule' | 'watch';
  cron?: string;
  scheduleEnabled?: boolean;
  watchFolder?: string; // workspace-relative folder to watch, e.g. inbox/demos
  watchTypes?: string; // comma-separated extensions, e.g. mp4,mov
  watchEnabled?: boolean;
  defaultInput?: string;
  inputHint?: string;
  // agent / supervisor
  agentId?: string;
  agent?: AgentConfig;
  prompt?: string;
  // router
  routerMode?: 'llm' | 'keyword';
  routes?: RouteDef[];
  routerModel?: ModelRef;
  // approval
  message?: string;
  // tool
  tool?: string;
  args?: string;
  confirm?: boolean;
  // output
  saveTo?: string;
  // note
  text?: string;
  // content teams
  agentFile?: string; // agent: settings + instructions come from this file (teams/...md), read on every run
  runsFor?: string[]; // agent/tool: only runs when one of these outputs is ticked (empty = always)
  pickOutputs?: boolean; // approval: show the output tick-list instead of a plain review
  [key: string]: unknown;
}

/** Pilot: you review every agent's result. Ready: you review only where the team has an approval step. */
export type TeamMode = 'pilot' | 'ready';

/** Something a team can make, such as a LinkedIn post. Ticked per run. */
export interface OutputDef {
  id: string;
  label: string;
  hint?: string;
  kinds?: string[]; // e.g. ['long']: only offered for these video kinds
}

export interface PresetDef {
  id: string;
  label: string;
  outputs: string[];
  defaultFor?: string; // the kind this preset is the default for
}

export interface FlowNode {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: NodeData;
  width?: number;
  height?: number;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface Flow {
  id: string;
  name: string;
  description: string;
  emoji: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  createdAt: number;
  updatedAt: number;
  template?: string;
  budgetUsd?: number; // stop a run once it has used this much (API prices; Claude-plan usage counted at its API value)
  mode?: TeamMode; // default 'ready'
  catalog?: OutputDef[]; // outputs this team can make (content teams)
  presets?: PresetDef[];
}

export type NodeStatus = 'pending' | 'running' | 'waiting' | 'done' | 'skipped' | 'failed' | 'rejected';

export interface Step {
  ts: number;
  type: 'llm' | 'tool' | 'delegate' | 'log' | 'error' | 'approval';
  agent?: string;
  text?: string;
  tool?: string;
  args?: unknown;
  result?: string;
  ms?: number;
}

export interface RunNodeState {
  status: NodeStatus;
  input?: string;
  output?: string;
  error?: string;
  route?: string;
  startedAt?: number;
  endedAt?: number;
  steps: Step[];
  usage?: Usage;
}

/** Token use and what it cost. costUsd is money spent on API keys; planUsd is what Claude-plan usage would cost at API prices. */
export interface Usage {
  inputTokens: number; // includes cached input
  outputTokens: number;
  calls: number;
  cacheReadTokens?: number;
  costUsd?: number;
  planUsd?: number;
  unpriced?: number; // model calls on a paid provider with no known price
}

/** Claude plan usage windows, from Claude Code's rate-limit events. utilization is 0..1. */
export interface PlanLimits {
  at: number;
  status: string;
  windows: { id: string; utilization: number; resetsAt?: number; status?: string }[];
}

export type RunStatus = 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';

export interface Run {
  id: string;
  flowId: string;
  flowName: string;
  flowEmoji: string;
  status: RunStatus;
  input: string;
  trigger: 'manual' | 'schedule' | 'api' | 'watch';
  dryRun: boolean;
  startedAt: number;
  endedAt?: number;
  nodes: Record<string, RunNodeState>;
  output?: string;
  error?: string;
  snapshot: { nodes: FlowNode[]; edges: FlowEdge[] };
  usage: Usage;
  budgetUsd?: number;
  resumes?: number; // times this run was resumed after a restart or retried
  mode?: TeamMode;
  catalog?: OutputDef[];
  presets?: PresetDef[];
  outputs?: string[]; // ticked outputs; undefined = everything runs
  outputsGiven?: boolean; // outputs were chosen when the run started (preset or list)
  kind?: string; // e.g. long / short, found by the first step
}

export interface Approval {
  id: string;
  runId: string;
  flowName: string;
  nodeId: string;
  nodeLabel: string;
  kind: 'node' | 'tool' | 'review' | 'choose'; // review = pilot-mode check of one agent's work; choose = output tick-list
  title: string;
  content: string; // editable text (or JSON args for tools)
  tool?: string;
  choices?: { id: string; label: string; hint?: string; checked: boolean }[]; // choose
  chosen?: string[]; // choose: what was ticked
  round?: number; // review: 1 = first result, 2+ = after being sent back
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  key?: string; // stable id so a resumed run re-attaches to the same approval
  note?: string;
  createdAt: number;
  resolvedAt?: number;
}

export interface CredentialField {
  key: string;
  label: string;
  secret?: boolean;
  help?: string;
}

export interface PluginInfo {
  id: string;
  name: string;
  description: string;
  icon: string;
  credentials: CredentialField[];
  docs?: string;
}

export interface ToolInfo {
  name: string;
  description: string;
  plugin: string;
  source: 'builtin' | 'custom' | 'mcp';
  sideEffect: boolean;
  parameters: Record<string, unknown>;
  ready: boolean; // credentials present
  missing: string[];
}

export interface McpServer {
  id: string;
  name: string;
  enabled: boolean;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface CustomTool {
  id: string;
  name: string;
  description: string;
  parameters: string; // JSON schema text
  code: string; // body of async (args, ctx) => {}
  sideEffect: boolean;
  createdAt: number;
  updatedAt: number;
}

export type TranscriptLanguage = 'auto' | 'hinglish' | 'hi' | 'en' | 'translate';

export interface Settings {
  providers: Provider[];
  defaultModel: ModelRef;
  credentials: Record<string, string>;
  mcpServers: McpServer[];
  claudePath: string;
  claudeAllowedTools: string;
  transcription: 'local-whisper' | 'api';
  whisperModel: string;
  /** Caption language: auto-detect, Hinglish in Roman letters, Hindi in Devanagari, English, or translate the speech into English. */
  transcriptLanguage?: TranscriptLanguage;
  /** Carousel design pack: 'auto' lets the Slide Maker pick by topic, or a pack id to always use it. */
  carouselPack?: string;
  setupDone: boolean;
  prices?: Record<string, { in: number; out: number }>; // USD per 1M tokens, by model name; overrides the built-in table
}

export interface OutboxItem {
  id: string;
  platform: string;
  title?: string;
  content: string;
  media?: string[];
  status: 'draft' | 'posted' | 'archived';
  runId?: string;
  flowName?: string;
  createdAt: number;
  postedAt?: number;
}

export interface FileEntry {
  name: string;
  path: string; // relative to workspace, forward slashes
  dir: boolean;
  size: number;
  mtime: number;
}

export interface Template {
  id: string;
  name: string;
  emoji: string;
  description: string;
  category: string;
  flow: Pick<Flow, 'name' | 'description' | 'emoji' | 'nodes' | 'edges'>;
}

export type ServerEvent =
  | { type: 'run'; run: Run }
  | { type: 'run-removed'; id: string }
  | { type: 'approval'; approval: Approval }
  | { type: 'outbox'; item: OutboxItem }
  | { type: 'outbox-removed'; id: string }
  | { type: 'flows' }
  | { type: 'delta'; runId: string; nodeId: string; agent?: string; text: string; reset?: boolean } // live model text, not saved
  | { type: 'plan-limits'; limits: PlanLimits }
  | { type: 'hello'; at: number };

export const DEFAULT_AGENT: AgentConfig = {
  name: 'New agent',
  role: 'Helpful specialist',
  instructions: 'You are a careful, concise specialist. Do the task you are given and return only the result.',
  tools: [],
  temperature: 0.7,
  maxSteps: 8,
  approval: 'side-effects',
  outputFormat: 'markdown',
  emoji: 'Robot',
  color: '#60a5fa',
};
