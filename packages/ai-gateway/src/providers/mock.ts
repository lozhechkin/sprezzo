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

    if (req.systemPrompt.includes('ANSWER A FOLLOW-UP OUTFIT QUESTION')) {
      const isEnQ = req.userText.includes('REQUIRED OUTPUT LANGUAGE: ENGLISH ONLY');
      const isDeQ = req.userText.includes('REQUIRED OUTPUT LANGUAGE: GERMAN ONLY');
      const answer = isEnQ
        ? 'For this outfit, dark brown suede loafers or sleek minimal leather boots will keep the line cleaner than chunky utility footwear. Match the belt tone loosely and send a photo after the swap if you want a Before → After check.'
        : isDeQ
          ? 'Dunkelbraune Wildleder-Loafer oder schlichte Lederboots wirken hier ruhiger als grobe Schuhe. Sende gern ein Foto nach dem Wechsel für einen Vorher-Nachher-Vergleich.'
          : 'К этому образу лучше подойдут тёмно-коричневые замшевые лоферы или лаконичные кожаные ботинки без массивной подошвы — так низ будет выглядеть собраннее. Если переобуешься, пришли фото для сравнения «До → После».';
      return {
        provider: this.name,
        model: req.model,
        text: answer,
        promptTokens: 420,
        cachedTokens: 0,
        completionTokens: 85,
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
    const isEn = req.userText.includes('REQUIRED OUTPUT LANGUAGE: ENGLISH ONLY');
    const isDe = req.userText.includes('REQUIRED OUTPUT LANGUAGE: GERMAN ONLY');
    const score = isAfterCheck ? 9 : 8;
    const verdictPayload = isEn
      ? {
          status: 'complete',
          score,
          confidence: 'high',
          comparison: isAfterCheck
            ? `After the adjustment, the outfit looks noticeably cleaner than ${beforeLookId ?? 'the previous version'}.`
            : hasCustomOverlay
              ? 'Custom style preferences applied; clean baseline proportions.'
              : 'First baseline look: balanced silhouette and calm palette.',
          whatWorks: 'Structured navy top and calm grey trousers hold clean proportions without visual clutter.',
          mainConstraint: {
            kind: 'taste',
            text: isAfterCheck
              ? 'No critical constraints remain after the change.'
              : 'Footwear and belt stay very understated — adding a textured layer would sharpen the look.',
          },
          actionableProbe: isAfterCheck
            ? 'No verified improvement needed.'
            : 'Try layering a textured cream knit under the jacket while keeping these trousers.',
          anchorLookIds: beforeLookId ? [beforeLookId] : [],
        }
      : isDe
        ? {
            status: 'complete',
            score,
            confidence: 'high',
            comparison: isAfterCheck
              ? `Nach der Anpassung wirkt der Look deutlich stimmiger als ${beforeLookId ?? 'zuvor'}.`
              : 'Erster Referenz-Look: ausgewogene Silhouette und ruhige Farben.',
            whatWorks: 'Klare vertikale Linie zwischen dunklem Oberteil und grauer Hose.',
            mainConstraint: {
              kind: 'taste',
              text: isAfterCheck
                ? 'Keine wesentlichen Einschränkungen mehr.'
                : 'Sehr zurückhaltende Schuhe — eine strukturierte Schicht würde den Look beleben.',
            },
            actionableProbe: isAfterCheck
              ? 'Keine bestätigte Verbesserung erforderlich.'
              : 'Probiere einen strukturierten Strick unter der Jacke.',
            anchorLookIds: beforeLookId ? [beforeLookId] : [],
          }
        : {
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
          };
    return {
      provider: this.name,
      model: req.model,
      text: JSON.stringify(verdictPayload),
      promptTokens: 2400,
      cachedTokens: 1600,
      completionTokens: 260,
      latencyMs: Math.max(1, Date.now() - start),
    };
  }
}
