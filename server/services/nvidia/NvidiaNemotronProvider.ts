import {
  ProviderRequestError,
  type ChatMessageInput,
} from './types.ts';

export interface NvidiaCallOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
  maxRetries: number;
}

export interface NvidiaCallResult {
  content: string;
  modelUsed: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
}

export type FetchLike = typeof fetch;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPermanentHttpStatus(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 422;
}

/**
 * NVIDIA NIM can return HTTP 400 when its hosted function is unhealthy.
 * This is an upstream availability failure, not a malformed request.
 */
function isDegradedNvidiaFunctionError(message: string): boolean {
  return /DEGRADED\s+function cannot be invoked/i.test(message);
}

export class NvidiaNemotronProvider {
  private readonly fetchImpl: FetchLike;

  constructor(fetchImpl: FetchLike = fetch) {
    this.fetchImpl = fetchImpl;
  }

  async completeChat(options: NvidiaCallOptions): Promise<NvidiaCallResult> {
    if (!options.apiKey) {
      throw new ProviderRequestError(
        'Credencial NVIDIA_API_KEY não configurada no servidor.',
        401,
        true,
        options.model,
      );
    }

    const endpoint = options.baseUrl.replace(/\/+$/, '') + '/chat/completions';
    let lastError: ProviderRequestError | null = null;

    for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
      const startedAt = Date.now();
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), options.timeoutMs);

      try {
        const response = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + options.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: options.model,
            messages: options.messages,
            temperature: options.temperature ?? 0.5,
            max_tokens: options.maxTokens ?? 1024,
            stream: false,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutHandle);
        const latencyMs = Date.now() - startedAt;

        if (!response.ok) {
          let detail = 'Erro HTTP ' + response.status + ' ao consultar modelo ' + options.model;
          try {
            const errJson = (await response.json()) as {
              error?: { message?: string };
              detail?: string;
              message?: string;
              title?: string;
            };
            detail = errJson?.error?.message || errJson?.detail || errJson?.message || errJson?.title || detail;
          } catch {
            // ignore non-json error body
          }

          const degraded = isDegradedNvidiaFunctionError(detail);
          const permanent = isPermanentHttpStatus(response.status) && !degraded;
          const err = new ProviderRequestError(detail, response.status, permanent, options.model);

          // A degraded hosted function will not recover by repeating the same
          // invocation. Return immediately so AIFallbackManager can try another model.
          if (degraded || permanent || attempt >= options.maxRetries) {
            throw err;
          }
          lastError = err;
        } else {
          const payload = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
            model?: string;
          };

          const content = payload.choices?.[0]?.message?.content?.trim();
          if (!content) {
            throw new ProviderRequestError(
              'Resposta vazia retornada pelo modelo ' + options.model + '.',
              502,
              false,
              options.model,
            );
          }

          return {
            content,
            modelUsed: payload.model || options.model,
            latencyMs,
            promptTokens: payload.usage?.prompt_tokens ?? 0,
            completionTokens: payload.usage?.completion_tokens ?? 0,
          };
        }
      } catch (err: unknown) {
        clearTimeout(timeoutHandle);
        if (err instanceof ProviderRequestError) {
          if (
            err.isPermanent
            || isDegradedNvidiaFunctionError(err.message)
            || attempt >= options.maxRetries
          ) {
            throw err;
          }
          lastError = err;
        } else if (err instanceof Error && err.name === 'AbortError') {
          lastError = new ProviderRequestError(
            'Tempo limite (' + options.timeoutMs + ' ms) excedido para ' + options.model + '.',
            504,
            false,
            options.model,
          );
          if (attempt >= options.maxRetries) {
            throw lastError;
          }
        } else {
          const msg = err instanceof Error ? err.message : 'Falha de rede na chamada NVIDIA.';
          lastError = new ProviderRequestError(msg, 503, false, options.model);
          if (attempt >= options.maxRetries) {
            throw lastError;
          }
        }
      }

      const backoffMs = Math.min(2000, 250 * Math.pow(2, attempt));
      await sleep(backoffMs);
    }

    throw (
      lastError ??
      new ProviderRequestError('Falha inesperada ao consultar ' + options.model + '.', 503, false, options.model)
    );
  }
}
