import crypto from 'crypto';
import type {
  AIConfig,
  CircuitState,
  HealthReport,
  ModelMetricSnapshot,
  ModelSwitchEvent,
} from './types.ts';

interface InternalModelStats {
  modelId: string;
  circuitState: CircuitState;
  consecutiveFailures: number;
  openedAtMs: number | null;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastErrorAt: string | null;
  promptTokens: number;
  completionTokens: number;
}

export class AIHealthMonitor {
  private stats = new Map<string, InternalModelStats>();
  private recentEvents: ModelSwitchEvent[] = [];
  private lastTest: HealthReport['lastConnectionTest'] = null;

  private getOrCreate(modelId: string): InternalModelStats {
    let entry = this.stats.get(modelId);
    if (!entry) {
      entry = {
        modelId,
        circuitState: 'CLOSED',
        consecutiveFailures: 0,
        openedAtMs: null,
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        totalLatencyMs: 0,
        lastLatencyMs: null,
        lastError: null,
        lastErrorAt: null,
        promptTokens: 0,
        completionTokens: 0,
      };
      this.stats.set(modelId, entry);
    }
    return entry;
  }

  canCallModel(modelId: string, config: AIConfig): boolean {
    const entry = this.getOrCreate(modelId);
    if (entry.circuitState === 'CLOSED') return true;
    if (entry.circuitState === 'OPEN') {
      const elapsed = Date.now() - (entry.openedAtMs ?? 0);
      if (elapsed >= config.circuitResetMs) {
        entry.circuitState = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    return true;
  }

  recordSuccess(
    modelId: string,
    latencyMs: number,
    usage?: { promptTokens: number; completionTokens: number },
  ): void {
    const entry = this.getOrCreate(modelId);
    entry.circuitState = 'CLOSED';
    entry.consecutiveFailures = 0;
    entry.openedAtMs = null;
    entry.totalRequests += 1;
    entry.successfulRequests += 1;
    entry.totalLatencyMs += latencyMs;
    entry.lastLatencyMs = latencyMs;
    entry.promptTokens += usage?.promptTokens ?? 0;
    entry.completionTokens += usage?.completionTokens ?? 0;
  }

  recordFailure(modelId: string, latencyMs: number, reason: string, config: AIConfig): void {
    const entry = this.getOrCreate(modelId);
    entry.totalRequests += 1;
    entry.failedRequests += 1;
    entry.consecutiveFailures += 1;
    entry.totalLatencyMs += latencyMs;
    entry.lastLatencyMs = latencyMs;
    entry.lastError = reason;
    entry.lastErrorAt = new Date().toISOString();

    if (entry.consecutiveFailures >= config.circuitFailureThreshold) {
      entry.circuitState = 'OPEN';
      entry.openedAtMs = Date.now();
    }
  }

  recordSwitchEvent(event: Omit<ModelSwitchEvent, 'id' | 'timestamp'>): void {
    this.recentEvents.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...event,
    });
    if (this.recentEvents.length > 30) {
      this.recentEvents.length = 30;
    }
  }

  setLastConnectionTest(result: NonNullable<HealthReport['lastConnectionTest']>): void {
    this.lastTest = result;
  }

  resetCircuit(modelId?: string): void {
    if (modelId) {
      const entry = this.getOrCreate(modelId);
      entry.circuitState = 'CLOSED';
      entry.consecutiveFailures = 0;
      entry.openedAtMs = null;
      return;
    }
    for (const entry of this.stats.values()) {
      entry.circuitState = 'CLOSED';
      entry.consecutiveFailures = 0;
      entry.openedAtMs = null;
    }
  }

  getReport(config: AIConfig, apiKeyConfigured: boolean): HealthReport {
    this.getOrCreate(config.primaryModel);
    this.getOrCreate(config.fallbackModel);
    if (config.enableSpecializedModel) {
      this.getOrCreate(config.specializedModel);
    }

    const models: ModelMetricSnapshot[] = [];
    let totalReq = 0;
    let totalFail = 0;
    let totalTokens = 0;

    for (const entry of this.stats.values()) {
      totalReq += entry.totalRequests;
      totalFail += entry.failedRequests;
      totalTokens += entry.promptTokens + entry.completionTokens;
      models.push({
        modelId: entry.modelId,
        circuitState: entry.circuitState,
        consecutiveFailures: entry.consecutiveFailures,
        totalRequests: entry.totalRequests,
        successfulRequests: entry.successfulRequests,
        failedRequests: entry.failedRequests,
        avgLatencyMs: entry.totalRequests > 0 ? Math.round(entry.totalLatencyMs / entry.totalRequests) : 0,
        lastLatencyMs: entry.lastLatencyMs,
        lastError: entry.lastError,
        lastErrorAt: entry.lastErrorAt,
        promptTokens: entry.promptTokens,
        completionTokens: entry.completionTokens,
      });
    }

    const primaryStats = this.getOrCreate(config.primaryModel);
    const fallbackStats = this.getOrCreate(config.fallbackModel);

    let overallStatus: HealthReport['overallStatus'] = 'operational';
    if (!apiKeyConfigured) {
      overallStatus = 'unconfigured';
    } else if (primaryStats.circuitState === 'OPEN' && fallbackStats.circuitState === 'OPEN') {
      overallStatus = 'unavailable';
    } else if (primaryStats.circuitState !== 'CLOSED') {
      overallStatus = 'degraded';
    }

    // Approximate NIM pay-as-you-go estimate (~$0.20 / 1M blended tokens when billed)
    const estimatedCostUsd = Number(((totalTokens / 1_000_000) * 0.2).toFixed(5));

    return {
      provider: 'NVIDIA NIM',
      apiKeyConfigured,
      activePrimaryModel: config.primaryModel,
      activeFallbackModel: config.fallbackModel,
      activeSpecializedModel: config.specializedModel,
      enableSpecializedModel: config.enableSpecializedModel,
      timeoutMs: config.timeoutMs,
      overallStatus,
      lastConnectionTest: this.lastTest,
      models,
      errorRatePercent: totalReq > 0 ? Number(((totalFail / totalReq) * 100).toFixed(1)) : 0,
      totalTokensUsed: totalTokens,
      estimatedCostUsd,
      recentEvents: [...this.recentEvents],
    };
  }
}
