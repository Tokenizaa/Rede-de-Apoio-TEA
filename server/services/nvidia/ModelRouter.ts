import type { AIConfig, AITaskKind } from './types.ts';

export class ModelRouter {
  selectCandidateModels(taskKind: AITaskKind | undefined, config: AIConfig): string[] {
    if (taskKind === 'complex_analysis' && config.enableSpecializedModel && config.specializedModel) {
      return [config.specializedModel, config.primaryModel, config.fallbackModel];
    }
    return [config.primaryModel, config.fallbackModel];
  }
}
