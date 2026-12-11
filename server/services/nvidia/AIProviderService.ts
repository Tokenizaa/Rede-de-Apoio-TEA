import fs from 'fs';
import path from 'path';
import { AIHealthMonitor } from './AIHealthMonitor.ts';
import { AIFallbackManager } from './AIFallbackManager.ts';
import { ModelRouter } from './ModelRouter.ts';
import { NvidiaNemotronProvider, type FetchLike } from './NvidiaNemotronProvider.ts';
import type {
  AIConfig,
  CompletionRequest,
  CompletionResponse,
  HealthReport,
} from './types.ts';

const DATA_ROOT = process.env.VERCEL ? '/tmp/rede-apoio-tea' : process.cwd();
const CONFIG_PATH = path.resolve(DATA_ROOT, '.data', 'ai-config.json');

export function buildDefaultAIConfig(): AIConfig {
  const timeoutRaw = Number(process.env.NVIDIA_TIMEOUT_MS || '30000');
  return {
    providerName: 'NVIDIA NIM',
    baseUrl: process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    primaryModel: process.env.NVIDIA_PRIMARY_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b',
    fallbackModel: process.env.NVIDIA_FALLBACK_MODEL || 'nvidia/nemotron-3.5-bolt-e4b',
    specializedModel: process.env.NVIDIA_SPECIALIZED_MODEL || 'nvidia/nemotron-3-super-120b-a12b',
    enableSpecializedModel: false,
    embeddingModel: process.env.NVIDIA_EMBEDDING_MODEL || 'nvidia/nv-embedqa-e5-v5',
    timeoutMs: Number.isFinite(timeoutRaw) && timeoutRaw >= 2000 ? timeoutRaw : 30000,
    maxRetries: 1,
    circuitFailureThreshold: 3,
    circuitResetMs: 45_000,
  };
}

export class AIProviderService {
  private config: AIConfig;
  private readonly monitor: AIHealthMonitor;
  private readonly router: ModelRouter;
  private readonly provider: NvidiaNemotronProvider;
  private readonly fallbackManager: AIFallbackManager;
  private apiKeyOverride: string | undefined;
  private readonly persistConfig: boolean;

  constructor(options?: {
    config?: Partial<AIConfig>;
    fetchImpl?: FetchLike;
    apiKey?: string;
    persistConfig?: boolean;
  }) {
    this.persistConfig = Boolean(options?.persistConfig);
    const savedPatch = this.persistConfig ? this.loadSavedConfigPatch() : {};
    this.config = { ...buildDefaultAIConfig(), ...savedPatch, ...(options?.config ?? {}) };
    this.monitor = new AIHealthMonitor();
    this.router = new ModelRouter();
    this.provider = new NvidiaNemotronProvider(options?.fetchImpl);
    this.fallbackManager = new AIFallbackManager(this.provider, this.monitor);
    this.apiKeyOverride = options?.apiKey;
  }

  private loadSavedConfigPatch(): Partial<AIConfig> {
    try {
      if (!fs.existsSync(CONFIG_PATH)) return {};
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) as Partial<AIConfig>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private saveConfigPatch(cfg: AIConfig): void {
    if (!this.persistConfig) return;
    try {
      const dir = path.dirname(CONFIG_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        CONFIG_PATH,
        JSON.stringify(
          {
            primaryModel: cfg.primaryModel,
            fallbackModel: cfg.fallbackModel,
            specializedModel: cfg.specializedModel,
            enableSpecializedModel: cfg.enableSpecializedModel,
            timeoutMs: cfg.timeoutMs,
            maxRetries: cfg.maxRetries,
            circuitFailureThreshold: cfg.circuitFailureThreshold,
          },
          null,
          2,
        ),
        'utf-8',
      );
    } catch {
      // non-fatal config persistence failure
    }
  }

  private getApiKey(): string {
    if (this.apiKeyOverride !== undefined) return this.apiKeyOverride;
    return process.env.NVIDIA_API_KEY?.trim() ?? '';
  }

  getConfig(): AIConfig {
    return { ...this.config };
  }

  updateConfig(
    patch: Partial<
      Pick<
        AIConfig,
        | 'primaryModel'
        | 'fallbackModel'
        | 'specializedModel'
        | 'enableSpecializedModel'
        | 'timeoutMs'
        | 'maxRetries'
        | 'circuitFailureThreshold'
      >
    >,
  ): AIConfig {
    const next: AIConfig = {
      ...this.config,
      ...patch,
    };
    if (typeof next.timeoutMs !== 'number' || next.timeoutMs < 1000 || next.timeoutMs > 120000) {
      next.timeoutMs = this.config.timeoutMs;
    }
    this.config = next;
    this.monitor.resetCircuit();
    this.saveConfigPatch(next);
    return this.getConfig();
  }

  async generateCompletion(request: CompletionRequest): Promise<CompletionResponse> {
    const candidates = this.router.selectCandidateModels(request.taskKind, this.config);
    return this.fallbackManager.executeWithFallback({
      candidateModels: candidates,
      request,
      config: this.config,
      apiKey: this.getApiKey(),
    });
  }

  async testConnection(): Promise<NonNullable<HealthReport['lastConnectionTest']>> {
    const apiKey = this.getApiKey();
    const startedAt = Date.now();
    if (!apiKey) {
      const result = {
        testedAt: new Date().toISOString(),
        ok: false,
        modelUsed: this.config.primaryModel,
        latencyMs: 0,
        message: 'NVIDIA_API_KEY não configurada no ambiente do servidor.',
      };
      this.monitor.setLastConnectionTest(result);
      return result;
    }

    try {
      const res = await this.generateCompletion({
        messages: [
          {
            role: 'system',
            content: 'Responda apenas com "OK" em português.',
          },
          {
            role: 'user',
            content: 'Teste de conectividade.',
          },
        ],
        maxTokens: 16,
        temperature: 0,
      });

      const result = {
        testedAt: new Date().toISOString(),
        ok: true,
        modelUsed: res.modelUsed,
        latencyMs: res.latencyMs,
        message: res.fallbackUsed
          ? `Conectado via fallback (${res.modelUsed}).`
          : `Conectado ao modelo principal (${res.modelUsed}).`,
      };
      this.monitor.setLastConnectionTest(result);
      return result;
    } catch (err: unknown) {
      const result = {
        testedAt: new Date().toISOString(),
        ok: false,
        modelUsed: this.config.primaryModel,
        latencyMs: Date.now() - startedAt,
        message: err instanceof Error ? err.message : 'Falha ao testar conexão NVIDIA.',
      };
      this.monitor.setLastConnectionTest(result);
      return result;
    }
  }

  getHealthReport(): HealthReport {
    return this.monitor.getReport(this.config, Boolean(this.getApiKey()));
  }

  resetCircuit(modelId?: string): void {
    this.monitor.resetCircuit(modelId);
  }
}

export const aiProviderService = new AIProviderService({ persistConfig: true });
