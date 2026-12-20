import { useEffect, useState } from 'react';
import {
  getTelegramInitData,
  miniAppApi,
  type MiniAppCapsule,
  type MiniAppDigest,
  type MiniAppItem,
  type MiniAppLook,
  type MiniAppOverlay,
} from './api.js';

type Tab = 'looks' | 'wardrobe' | 'style' | 'data';

const DEMO_LOOKS: MiniAppLook[] = [
  {
    lookId: 'look_demo01',
    createdAt: new Date().toISOString(),
    occasion: 'офис, +12',
    status: 'complete',
    score: 8,
    photoUrls: [],
    review: {
      confidence: 'high',
      comparison: 'Сильная базовая опорная точка (демо-режим вне Telegram).',
      whatWorks: 'Чёткая вертикаль тёмно-синего верха и спокойного серого низа держит пропорции.',
      mainConstraint: { kind: 'taste', text: 'Спокойный комплект без выраженной фактурной подписи.' },
      actionableProbe: 'Попробовать фактурный трикотаж под пиджак в прохладную погоду.',
    },
  },
];

const DEMO_ITEMS: MiniAppItem[] = [
  {
    itemId: 'itm_demo01',
    code: 'JCKT-001',
    category: 'jacket',
    title: 'Тёмно-синий структурный пиджак',
    color: 'тёмно-синий',
    fabric: 'шерсть',
    confirmedByUser: false,
    wearCount: 3,
  },
  {
    itemId: 'itm_demo02',
    code: 'PANT-001',
    category: 'bottom',
    title: 'Прямые серые фланелевые брюки',
    color: 'серый',
    fabric: 'фланель',
    confirmedByUser: true,
    wearCount: 5,
  },
];

export function App() {
  const [tab, setTab] = useState<Tab>('looks');
  const [looks, setLooks] = useState<MiniAppLook[]>([]);
  const [items, setItems] = useState<MiniAppItem[]>([]);
  const [overlay, setOverlay] = useState<MiniAppOverlay | null>(null);
  const [digest, setDigest] = useState<MiniAppDigest | null>(null);
  const [capsule, setCapsule] = useState<MiniAppCapsule | null>(null);
  const [capsuleDays, setCapsuleDays] = useState(3);
  const [capsuleOccasion, setCapsuleOccasion] = useState('командировка');
  const [styleInput, setStyleInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [mergeSource, setMergeSource] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [demoMode, setDemoMode] = useState(false);

  async function loadAll() {
    if (!getTelegramInitData()) {
      setDemoMode(true);
      setLooks(DEMO_LOOKS);
      setItems(DEMO_ITEMS);
      setDigest({
        generatedAt: new Date().toISOString(),
        totalActiveItems: DEMO_ITEMS.length,
        confirmedItems: 1,
        looksLast7Days: 1,
        avgScoreLast7Days: 8,
        topCombos: [{ title: 'Топ-1 образ (офис, +12)', score: 8, source: 'history', detail: DEMO_LOOKS[0]!.review.whatWorks }],
        workhorses: [DEMO_ITEMS[1]!],
        underwornGems: [DEMO_ITEMS[0]!],
        summaryText: 'Демо-дайджест недели.',
      });
      return;
    }
    try {
      const [l, w, s, d] = await Promise.all([
        miniAppApi.listLooks(),
        miniAppApi.listWardrobe(),
        miniAppApi.getStyle(),
        miniAppApi.getDigest(),
      ]);
      setLooks(l.looks);
      setItems(w.items);
      setOverlay(s.overlay);
      setDigest(d);
    } catch {
      setStatusMsg('Не удалось загрузить данные. Откройте Mini App из Telegram-бота.');
    }
  }

  useEffect(() => {
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();
    void loadAll();
  }, []);

  async function onBuildCapsule() {
    if (demoMode) {
      setCapsule({
        days: capsuleDays,
        occasion: capsuleOccasion,
        selectedItems: items,
        dayPlans: Array.from({ length: capsuleDays }, (_, i) => ({
          day: i + 1,
          items,
          note: `Демо-капсула (${capsuleOccasion})`,
        })),
        gaps: ['В демо-шкафу нет обуви — в живом боте подтянется автоматически.'],
      });
      return;
    }
    const built = await miniAppApi.getCapsule(capsuleDays, capsuleOccasion, false);
    setCapsule(built);
  }

  async function onConfirm(itemId: string) {
    if (demoMode) {
      setItems((prev) => prev.map((x) => (x.itemId === itemId ? { ...x, confirmedByUser: true } : x)));
      return;
    }
    await miniAppApi.confirmItem(itemId);
    await loadAll();
  }

  async function onMergeTarget(targetItemId: string) {
    if (!mergeSource || mergeSource === targetItemId) {
      setMergeSource(null);
      return;
    }
    if (demoMode) {
      setItems((prev) => prev.filter((x) => x.itemId !== mergeSource));
      setMergeSource(null);
      return;
    }
    await miniAppApi.mergeItems(mergeSource, targetItemId);
    setMergeSource(null);
    setStatusMsg('Вещи объединены.');
    await loadAll();
  }

  async function onDeleteItem(itemId: string) {
    if (demoMode) {
      setItems((prev) => prev.filter((x) => x.itemId !== itemId));
      return;
    }
    await miniAppApi.deleteItem(itemId);
    await loadAll();
  }

  async function onSaveStyle() {
    const text = styleInput.trim();
    if (!text) return;
    if (demoMode) {
      setOverlay({
        version: 1,
        rawUserInstruction: text,
        toneLevel: 'custom',
        compiledRules: { tone: 'custom', strictness: 'medium', targetAesthetic: text, customRules: [text] },
      });
      setStyleInput('');
      return;
    }
    const res = await miniAppApi.updateStyle(text);
    setOverlay(res.overlay);
    setStyleInput('');
    setStatusMsg('Стилевой слой обновлён.');
  }

  async function onResetStyle() {
    if (demoMode) {
      setOverlay(null);
      return;
    }
    await miniAppApi.resetStyle();
    setOverlay(null);
    setStatusMsg('Сброшено к базовой «Критике 2.0».');
  }

  async function onSubmitFeedback() {
    const msg = feedbackInput.trim();
    if (!msg) return;
    if (demoMode) {
      setFeedbackInput('');
      setStatusMsg('Демо-режим: отзыв принят локально.');
      return;
    }
    try {
      await miniAppApi.submitFeedback(msg);
      setFeedbackInput('');
      setStatusMsg('Спасибо! Отзыв отправлен продуктовому агенту Sprezzo анонимно.');
    } catch {
      setStatusMsg('Не удалось отправить отзыв (проверь лимит 10/день или попробуй чуть позже).');
    }
  }

  async function onExport() {
    const data = demoMode ? { looks, items, overlay } : await miniAppApi.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sprezzo-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onDeleteAccount() {
    if (!window.confirm('Удалить все образы, вещи и фотографии безвозвратно?')) return;
    if (!demoMode) {
      await miniAppApi.deleteAccount();
    }
    setLooks([]);
    setItems([]);
    setOverlay(null);
    setStatusMsg('Аккаунт и все медиафайлы полностью удалены.');
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand-lockup">
          <img className="brand-mark" src="/logo-mark.png" alt="Sprezzo" width={36} height={36} />
          <div>
            <p className="eyebrow">Tailor&apos;s Ledger</p>
            <h1>Sprezzo</h1>
          </div>
        </div>
        {demoMode && <span className="pill">Preview</span>}
      </header>

      <nav className="tabs" aria-label="Разделы">
        <button className={tab === 'looks' ? 'active' : ''} onClick={() => setTab('looks')}>
          Образы ({looks.length})
        </button>
        <button className={tab === 'wardrobe' ? 'active' : ''} onClick={() => setTab('wardrobe')}>
          Гардероб ({items.length})
        </button>
        <button className={tab === 'style' ? 'active' : ''} onClick={() => setTab('style')}>
          Стиль
        </button>
        <button className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}>
          Данные
        </button>
      </nav>

      {statusMsg && <p className="notice">{statusMsg}</p>}

      {tab === 'looks' && (
        <section className="stack">
          {looks.length === 0 ? (
            <div className="card">
              <h2>Пока нет образов</h2>
              <p>Пришли утреннее селфи в Telegram-бот — здесь автоматически появятся разбор и вещи.</p>
            </div>
          ) : (
            looks.map((look) => (
              <article key={look.lookId} className="card">
                <div className="card-head">
                  <span className="meta">
                    {look.createdAt.slice(0, 10)} {look.occasion ? `· ${look.occasion}` : ''}
                  </span>
                  <span className="score">{look.status === 'complete' ? `${look.score}/10` : look.status}</span>
                </div>
                {look.photoUrls[0] && <img className="look-img" src={look.photoUrls[0]} alt="Образ" loading="lazy" />}
                <p className="comparison">{look.review.comparison}</p>
                <dl className="verdict">
                  <dt>Что работает</dt>
                  <dd>{look.review.whatWorks}</dd>
                  <dt>Ограничение ({look.review.mainConstraint.kind})</dt>
                  <dd>{look.review.mainConstraint.text}</dd>
                  <dt>Проба</dt>
                  <dd>{look.review.actionableProbe}</dd>
                </dl>
              </article>
            ))
          )}
        </section>
      )}

      {tab === 'wardrobe' && (
        <section className="stack">
          {digest && (
            <div className="card">
              <div className="card-head">
                <span className="code">Дайджест · 7 дней · $0</span>
                <span className="meta">
                  Образов: {digest.looksLast7Days}
                  {digest.avgScoreLast7Days !== null ? ` · ср. ${digest.avgScoreLast7Days}/10` : ''}
                </span>
              </div>
              {digest.underwornGems.length > 0 && (
                <p className="meta">
                  Залежались в шкафу: {digest.underwornGems.map((g) => `${g.code} ${g.title}`).join(', ')}
                </p>
              )}
              <div className="actions">
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={14}
                  value={capsuleDays}
                  onChange={(e) => setCapsuleDays(Number(e.target.value) || 3)}
                  aria-label="Дней в поездке"
                />
                <input
                  className="input"
                  type="text"
                  value={capsuleOccasion}
                  onChange={(e) => setCapsuleOccasion(e.target.value)}
                  placeholder="Повод поездки"
                  aria-label="Повод поездки"
                />
                <button className="btn-secondary" onClick={() => void onBuildCapsule()}>
                  Собрать капсулу ($0)
                </button>
              </div>
              {capsule && (
                <div className="overlay-box">
                  <p>
                    <strong>
                      Капсула на {capsule.days} дн. ({capsule.occasion}):
                    </strong>{' '}
                    {capsule.selectedItems.map((i) => i.title).join(', ') || 'пока мало вещей'}
                  </p>
                  {capsule.gaps.length > 0 && <p className="meta">Пробелы: {capsule.gaps.join(' · ')}</p>}
                </div>
              )}
            </div>
          )}
          {mergeSource && (
            <div className="notice">
              Выбери целевую вещь для склейки дубля или{' '}
              <button className="link-btn" onClick={() => setMergeSource(null)}>
                отмени
              </button>
              .
            </div>
          )}
          {items.length === 0 ? (
            <div className="card">
              <h2>Гардероб соберётся сам</h2>
              <p>Не нужно фотографировать шкаф — просто присылай образы в чат.</p>
            </div>
          ) : (
            items.map((item) => (
              <article key={item.itemId} className="card">
                <div className="card-head">
                  <span className="code">{item.code}</span>
                  <span className="meta">Выходов: {item.wearCount}</span>
                </div>
                <h3>{item.title}</h3>
                <p className="meta">
                  {[item.color, item.fabric].filter(Boolean).join(' · ')} {item.confirmedByUser ? '· ✓ подтверждено' : '· ждёт 1-tap'}
                </p>
                <div className="actions">
                  {!item.confirmedByUser && (
                    <button className="btn-primary" onClick={() => void onConfirm(item.itemId)}>
                      ✓ Подтвердить
                    </button>
                  )}
                  {mergeSource ? (
                    mergeSource !== item.itemId && (
                      <button className="btn-secondary" onClick={() => void onMergeTarget(item.itemId)}>
                        Склеить сюда
                      </button>
                    )
                  ) : (
                    <button className="btn-secondary" onClick={() => setMergeSource(item.itemId)}>
                      Склеить дубль
                    </button>
                  )}
                  <button className="btn-ghost" onClick={() => void onDeleteItem(item.itemId)}>
                    Удалить
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      )}

      {tab === 'style' && (
        <section className="stack">
          <div className="card">
            <h2>Критика 2.0 + твой слой</h2>
            <p className="meta">
              По умолчанию — прямой объективный разбор без лести. Можно менять тон и эстетику прямо в Telegram или здесь.
            </p>
            {overlay ? (
              <div className="overlay-box">
                <p>
                  <strong>Тон:</strong> {overlay.compiledRules.tone} · <strong>Строгость:</strong> {overlay.compiledRules.strictness}
                </p>
                {overlay.compiledRules.targetAesthetic && (
                  <p>
                    <strong>Ориентир:</strong> {overlay.compiledRules.targetAesthetic}
                  </p>
                )}
                <button className="btn-ghost" onClick={() => void onResetStyle()}>
                  Сбросить к базовой «Критике 2.0»
                </button>
              </div>
            ) : (
              <p className="meta">Активен базовый протокол «Критика 2.0».</p>
            )}
            <textarea
              className="input"
              rows={3}
              placeholder="Например: смягчи тон, ориентир — sprezzatura / эстетика 90-х"
              value={styleInput}
              onChange={(e) => setStyleInput(e.target.value)}
            />
            <button className="btn-primary" onClick={() => void onSaveStyle()}>
              Сохранить слой стиля
            </button>
          </div>
        </section>
      )}

      {tab === 'data' && (
        <section className="stack">
          <div className="card">
            <h2>Написать продуктовому агенту</h2>
            <p className="meta">
              Идея, баг или ошибка разбора? Сообщение уйдёт анонимно напрямую PO-агенту Sprezzo (без привязки к твоим фото и контактам, $0).
            </p>
            <textarea
              className="input"
              rows={3}
              placeholder="Например: не узнал мою куртку или не хватает кнопки..."
              value={feedbackInput}
              onChange={(e) => setFeedbackInput(e.target.value)}
            />
            <button className="btn-primary" onClick={() => void onSubmitFeedback()}>
              Отправить отзыв
            </button>
          </div>

          <div className="card">
            <h2>Приватность и контроль</h2>
            <p>EXIF и GPS удаляются до сохранения. Распознавания лиц и обучения моделей на твоих фото нет.</p>
            <div className="actions">
              <button className="btn-primary" onClick={() => void onExport()}>
                Скачать JSON-экспорт
              </button>
              <button className="btn-danger" onClick={() => void onDeleteAccount()}>
                Удалить аккаунт и фото
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
