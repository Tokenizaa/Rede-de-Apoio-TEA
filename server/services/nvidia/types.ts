export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessageInput {
  role: ChatRole;
  content: string;
}

export type AITaskKind = 'general' | 'summary' | 'consultation_prep' | 'complex_analysis';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface AIConfig {
  providerName: 'NVIDIA NIM';
  baseUrl: string;
  primaryModel: string;
  fallbackModel: string;
  specializedModel: string;
  enableSpecializedModel: boolean;
  embeddingModel: string;
  timeoutMs: number;
  maxRetries: number;
  circuitFailureThreshold: number;
  circuitResetMs: number;
}

export interface ModelMetricSnapshot {
  modelId: string;
  circuitState: CircuitState;
  consecutiveFailures: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  avgLatencyMs: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastErrorAt: string | null;
  promptTokens: number;
  completionTokens: number;
}

export interface ModelSwitchEvent {
  id: string;
  timestamp: string;
  fromModel: string;
  toModel: string | null;
  reason: string;
  latencyMs: number;
  outcome: 'fallback_succeeded' | 'all_failed' | 'permanent_error';
}

export interface HealthReport {
  provider: 'NVIDIA NIM';
  apiKeyConfigured: boolean;
  activePrimaryModel: string;
  activeFallbackModel: string;
  activeSpecializedModel: string;
  enableSpecializedModel: boolean;
  timeoutMs: number;
  overallStatus: 'operational' | 'degraded' | 'unavailable' | 'unconfigured';
  lastConnectionTest: {
    testedAt: string;
    ok: boolean;
    modelUsed: string;
    latencyMs: number;
    message: string;
  } | null;
  models: ModelMetricSnapshot[];
  errorRatePercent: number;
  totalTokensUsed: number;
  estimatedCostUsd: number;
  recentEvents: ModelSwitchEvent[];
}

export interface CompletionRequest {
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  taskKind?: AITaskKind;
}

export interface CompletionResponse {
  content: string;
  modelUsed: string;
  fallbackUsed: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  switchReason?: string;
}

export class ProviderRequestError extends Error {
  readonly statusCode: number;
  readonly isPermanent: boolean;
  readonly modelId: string;

  constructor(message: string, statusCode: number, isPermanent: boolean, modelId: string) {
    super(message);
    this.name = 'ProviderRequestError';
    this.statusCode = statusCode;
    this.isPermanent = isPermanent;
    this.modelId = modelId;
  }
}

export class AIUnavailableError extends Error {
  readonly attempts: Array<{ model: string; reason: string }>;

  constructor(message: string, attempts: Array<{ model: string; reason: string }>) {
    super(message);
    this.name = 'AIUnavailableError';
    this.attempts = attempts;
  }
}
