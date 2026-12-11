import type { AIHealthMonitor } from './AIHealthMonitor.ts';
import type { NvidiaNemotronProvider } from './NvidiaNemotronProvider.ts';
import {
  AIUnavailableError,
  ProviderRequestError,
  type AIConfig,
  type CompletionRequest,
  type CompletionResponse,
} from './types.ts';

export class AIFallbackManager {
  private readonly provider: NvidiaNemotronProvider;
  private readonly monitor: AIHealthMonitor;

  constructor(provider: NvidiaNemotronProvider, monitor: AIHealthMonitor) {
    this.provider = provider;
    this.monitor = monitor;
  }

  async executeWithFallback(params: {
    candidateModels: string[];
    request: CompletionRequest;
    config: AIConfig;
    apiKey: string;
  }): Promise<CompletionResponse> {
    const uniqueModels = Array.from(new Set(params.candidateModels.filter(Boolean)));
    const attempts: Array<{ model: string; reason: string }> = [];
    const primaryModel = uniqueModels[0] ?? params.config.primaryModel;

    for (let idx = 0; idx < uniqueModels.length; idx++) {
      const modelId = uniqueModels[idx];
      const isFallback = idx > 0;

      if (!this.monitor.canCallModel(modelId, params.config)) {
        const reason = `Circuito aberto para ${modelId} após falhas consecutivas.`;
        attempts.push({ model: modelId, reason });
        continue;
      }

      const startedAt = Date.now();
      try {
        const result = await this.provider.completeChat({
          baseUrl: params.config.baseUrl,
          apiKey: params.apiKey,
          model: modelId,
          messages: params.request.messages,
          temperature: params.request.temperature,
          maxTokens: params.request.maxTokens,
          timeoutMs: params.config.timeoutMs,
          maxRetries: params.config.maxRetries,
        });

        this.monitor.recordSuccess(modelId, result.latencyMs, {
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        });

        if (isFallback) {
          const switchReason = attempts.map((a) => `${a.model}: ${a.reason}`).join(' | ');
          this.monitor.recordSwitchEvent({
            fromModel: primaryModel,
            toModel: modelId,
            reason: switchReason,
            latencyMs: result.latencyMs,
            outcome: 'fallback_succeeded',
          });
          return {
            content: result.content,
            modelUsed: result.modelUsed,
            fallbackUsed: true,
            latencyMs: result.latencyMs,
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            switchReason,
          };
        }

        return {
          content: result.content,
          modelUsed: result.modelUsed,
          fallbackUsed: false,
          latencyMs: result.latencyMs,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        };
      } catch (err: unknown) {
        const elapsed = Date.now() - startedAt;
        const message = err instanceof Error ? err.message : 'Erro desconhecido';

        if (err instanceof ProviderRequestError && err.isPermanent) {
          this.monitor.recordFailure(modelId, elapsed, message, params.config);
          this.monitor.recordSwitchEvent({
            fromModel: modelId,
            toModel: null,
            reason: `Erro permanente (${err.statusCode}): ${message}`,
            latencyMs: elapsed,
            outcome: 'permanent_error',
          });
          // Do NOT run fallback on permanent validation/auth errors (400/401/403)
          throw err;
        }

        this.monitor.recordFailure(modelId, elapsed, message, params.config);
        attempts.push({ model: modelId, reason: message });
      }
    }

    this.monitor.recordSwitchEvent({
      fromModel: primaryModel,
      toModel: null,
      reason: attempts.map((a) => `${a.model}: ${a.reason}`).join(' | ') || 'Modelos indisponíveis',
      latencyMs: 0,
      outcome: 'all_failed',
    });

    throw new AIUnavailableError(
      'O assistente de IA está temporariamente indisponível no momento. Tente novamente em instantes ou consulte diretamente a Biblioteca de Conteúdos.',
      attempts,
    );
  }
}
