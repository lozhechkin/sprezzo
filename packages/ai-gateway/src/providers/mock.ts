import type { ModelInvocationRequest, ModelInvocationResult, ModelProvider } from './interface.js';

/**
 * Deterministic zero-network MockProvider for offline unit/e2e tests and local preview.
 */
export class MockModelProvider implements ModelProvider {
  readonly name = 'mock';

  async invoke(req: ModelInvocationRequest): Promise<ModelInvocationResult> {
    const start = Date.now();
    if (req.systemPrompt.includes('Detect worn garments')) {
      return {
        provider: this.name,
        model: req.model,
        text: JSON.stringify({
          garments: [
            {
              category: 'jacket',
              title: 'Структурный тёмно-синий пиджак',
              color: 'тёмно-синий',
              fabric: 'шерсть',
              matchedItemId: null,
              confidence: 0.91,
              bbox: [0.15, 0.14, 0.85, 0.58],
            },
            {
              category: 'bottom',
              title: 'Прямые серые брюки',
              color: 'серый',
              fabric: 'фланель',
              matchedItemId: null,
              confidence: 0.88,
              bbox: [0.2, 0.5, 0.8, 0.92],
            },
          ],
        }),
        promptTokens: 1200,
        cachedTokens: 600,
        completionTokens: 180,
        latencyMs: Math.max(1, Date.now() - start),
      };
    }

    if (req.systemPrompt.includes('StyleOverlayRules')) {
      const lower = req.userText.toLowerCase();
      const tone = lower.includes('смягч') ? 'gentle' : lower.includes('жёст') || lower.includes('жест') ? 'strict' : 'custom';
      return {
        provider: this.name,
        model: req.model,
        text: JSON.stringify({
          tone,
          strictness: tone === 'gentle' ? 'low' : tone === 'strict' ? 'high' : 'medium',
          targetAesthetic: req.userText.trim(),
          hardPreferences: [],
          customRules: [req.userText.trim()],
        }),
        promptTokens: 350,
        cachedTokens: 0,
        completionTokens: 90,
        latencyMs: Math.max(1, Date.now() - start),
      };
    }

    const hasCustomOverlay = req.systemPrompt.includes('LAYER 2 — USER CONTEXTUAL STYLE OVERLAY');
    const isAfterCheck = req.userText.includes('BEFORE -> AFTER VERIFICATION MODE (STEP 6)');
    const beforeLookMatch = req.userText.match(/- Previous lookId:\s*(look_[a-zA-Z0-9_-]+)/);
    const beforeLookId = beforeLookMatch?.[1];
    const score = isAfterCheck ? 9 : 8;
    return {
      provider: this.name,
      model: req.model,
      text: JSON.stringify({
        status: 'complete',
        score,
        confidence: 'high',
        comparison: isAfterCheck
          ? `После правки образ стал собраннее по сравнению с ${beforeLookId ?? 'предыдущим кадром'}: снято главное ограничение.`
          : hasCustomOverlay
            ? 'Учтён персональный стилевой слой; чистый ориентир относительно базы.'
            : 'Первая опорная точка в истории: сбалансированный силуэт.',
        whatWorks: 'Чёткая вертикаль тёмно-синего верха и спокойного серого низа держит пропорции без визуального шума.',
        mainConstraint: {
          kind: 'taste',
          text: isAfterCheck
            ? 'Критичных ограничений после корректировки не осталось.'
            : 'Обувь и поясной акцент нейтральны — комплект спокойный, без выраженной фактурной подписи.',
        },
        actionableProbe: isAfterCheck
          ? 'Подтверждённого улучшения не требуется.'
          : 'Попробовать фактурный трикотаж под пиджак при прохладной погоде, сохранив текущие брюки.',
        anchorLookIds: beforeLookId ? [beforeLookId] : [],
      }),
      promptTokens: 2400,
      cachedTokens: 1600,
      completionTokens: 260,
      latencyMs: Math.max(1, Date.now() - start),
    };
  }
}
