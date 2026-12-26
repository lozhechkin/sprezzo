import { useEffect, useState } from 'react';
import {
  ApiError,
  getTelegramInitData,
  miniAppApi,
  type LegalBundleResponse,
  type MiniAppCapsule,
  type MiniAppDigest,
  type MiniAppInvitesResponse,
  type MiniAppItem,
  type MiniAppLook,
  type MiniAppOverlay,
} from './api.js';
import { detectInitialLocale, MINIAPP_STRINGS, type Locale } from './i18n.js';

type Tab = 'looks' | 'wardrobe' | 'style' | 'data';

const DEMO_LOOKS: MiniAppLook[] = [
  {
    lookId: 'look_demo01',
    createdAt: new Date().toISOString(),
    occasion: 'office, +12°C',
    status: 'complete',
    score: 8,
    photoUrls: [],
    review: {
      confidence: 'high',
      comparison: 'Strong baseline reference point (preview mode outside Telegram).',
      whatWorks: 'Clean vertical line of the navy structured jacket and mid-grey flannel trousers holds balanced proportions.',
      mainConstraint: { kind: 'taste', text: 'Calm pairing without a distinct textural accent.' },
      actionableProbe: 'Try a textured knit under the jacket in cooler weather.',
    },
  },
];

const DEMO_ITEMS: MiniAppItem[] = [
  {
    itemId: 'itm_demo01',
    code: 'JCKT-001',
    category: 'jacket',
    title: 'Navy structured wool blazer',
    color: 'navy',
    fabric: 'wool',
    confirmedByUser: false,
    wearCount: 3,
  },
  {
    itemId: 'itm_demo02',
    code: 'PANT-001',
    category: 'bottom',
    title: 'Straight grey flannel trousers',
    color: 'grey',
    fabric: 'flannel',
    confirmedByUser: true,
    wearCount: 5,
  },
];

function formatLookDate(iso: string, locale: Locale): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso.slice(0, 10);
  const [, , month, day] = m;
  if (locale === 'en') {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[Math.max(0, Number(month) - 1)] ?? month} ${Number(day)}`;
  }
  return `${day}.${month}`;
}

export function App() {
  const [locale, setLocale] = useState<Locale>(() => detectInitialLocale());
  const t = MINIAPP_STRINGS[locale];

  const [tab, setTab] = useState<Tab>('looks');
  const [looks, setLooks] = useState<MiniAppLook[]>([]);
  const [items, setItems] = useState<MiniAppItem[]>([]);
  const [overlay, setOverlay] = useState<MiniAppOverlay | null>(null);
  const [digest, setDigest] = useState<MiniAppDigest | null>(null);
  const [capsule, setCapsule] = useState<MiniAppCapsule | null>(null);
  const [invites, setInvites] = useState<MiniAppInvitesResponse | null>(null);
  const [legalBundle, setLegalBundle] = useState<LegalBundleResponse | null>(null);
  const [showLegal, setShowLegal] = useState(false);
  const [legalAccepted, setLegalAccepted] = useState(true);
  const [isBanned, setIsBanned] = useState(false);

  const [capsuleDays, setCapsuleDays] = useState(3);
  const [capsuleOccasion, setCapsuleOccasion] = useState(t.defaultCapsuleOccasion);
  const [styleInput, setStyleInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [mergeSource, setMergeSource] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [demoMode, setDemoMode] = useState(false);

  async function loadLegal(targetLocale: Locale) {
    if (demoMode) return;
    try {
      const bundle = await miniAppApi.getLegal(targetLocale);
      setLegalBundle(bundle);
    } catch {
      // ignore offline preview
    }
  }

  async function loadAll() {
    if (!getTelegramInitData()) {
      setDemoMode(true);
      setLooks(DEMO_LOOKS);
      setItems(DEMO_ITEMS);
      setLegalAccepted(true);
      setInvites({
        quota: 3,
        remainingQuota: 2,
        referredCount: 1,
        invites: [{ code: 'SPZ-DEMO2026', maxUses: 1, usedCount: 0, revokedAt: null, createdAt: new Date().toISOString() }],
        botUsername: null,
      });
      setDigest({
        generatedAt: new Date().toISOString(),
        totalActiveItems: DEMO_ITEMS.length,
        confirmedItems: 1,
        looksLast7Days: 1,
        avgScoreLast7Days: 8,
        topCombos: [{ title: 'Top-1 look (office, +12°C)', score: 8, source: 'history', detail: DEMO_LOOKS[0]!.review.whatWorks }],
        workhorses: [DEMO_ITEMS[1]!],
        underwornGems: [DEMO_ITEMS[0]!],
        summaryText: 'Demo weekly digest.',
      });
      return;
    }
    try {
      const profile = await miniAppApi.getProfile();
      setLocale(profile.locale);
      setLegalAccepted(profile.legalAccepted);
      setCapsuleOccasion(MINIAPP_STRINGS[profile.locale].defaultCapsuleOccasion);

      const [l, w, s, d, inv, leg] = await Promise.all([
        miniAppApi.listLooks(),
        miniAppApi.listWardrobe(),
        miniAppApi.getStyle(),
        miniAppApi.getDigest(),
        miniAppApi.getInvites(),
        miniAppApi.getLegal(profile.locale),
      ]);
      setLooks(l.looks);
      setItems(w.items);
      setOverlay(s.overlay);
      setDigest(d);
      setInvites(inv);
      setLegalBundle(leg);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403 && err.code === 'user_banned') {
        setIsBanned(true);
        return;
      }
      setStatusMsg(MINIAPP_STRINGS[locale].loadError);
    }
  }

  useEffect(() => {
    window.Telegram?.WebApp?.ready?.();
    window.Telegram?.WebApp?.expand?.();
    void loadAll();
  }, []);

  async function onSwitchLocale(next: Locale) {
    setLocale(next);
    setCapsuleOccasion(MINIAPP_STRINGS[next].defaultCapsuleOccasion);
    if (!demoMode) {
      try {
        await miniAppApi.setLocale(next);
        await loadLegal(next);
        const d = await miniAppApi.getDigest();
        setDigest(d);
      } catch {
        // non-blocking
      }
    }
  }

  async function onAcceptLegal() {
    if (!demoMode) {
      await miniAppApi.acceptConsent();
    }
    setLegalAccepted(true);
    setStatusMsg(t.consentAcceptedMsg);
  }

  async function onCreateInvite() {
    if (demoMode) {
      const code = `SPZ-DEMO${Math.floor(1000 + Math.random() * 9000)}`;
      setInvites((prev) =>
        prev
          ? {
              ...prev,
              remainingQuota: Math.max(0, prev.remainingQuota - 1),
              invites: [{ code, maxUses: 1, usedCount: 0, revokedAt: null, createdAt: new Date().toISOString() }, ...prev.invites],
            }
          : prev
      );
      setStatusMsg(t.inviteCreatedMsg(code));
      return;
    }
    try {
      const created = await miniAppApi.createInvite();
      setStatusMsg(t.inviteCreatedMsg(created.invite.code));
      const inv = await miniAppApi.getInvites();
      setInvites(inv);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invites_frozen') {
        setStatusMsg(t.inviteFrozenMsg);
      }
    }
  }

  async function onBuildCapsule() {
    if (demoMode) {
      setCapsule({
        days: capsuleDays,
        occasion: capsuleOccasion,
        selectedItems: items,
        dayPlans: Array.from({ length: capsuleDays }, (_, i) => ({
          day: i + 1,
          items,
          note: `Demo capsule (${capsuleOccasion})`,
        })),
        gaps: [],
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
    setStatusMsg(t.mergedMsg);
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
      setStatusMsg(t.styleSavedMsg);
      return;
    }
    try {
      const res = await miniAppApi.updateStyle(text);
      setOverlay(res.overlay);
      setStyleInput('');
      setStatusMsg(t.styleSavedMsg);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setStatusMsg(t.quotaExceededMsg);
      } else if (err instanceof ApiError && err.code === 'consent_required') {
        setLegalAccepted(false);
      }
    }
  }

  async function onResetStyle() {
    if (demoMode) {
      setOverlay(null);
      return;
    }
    await miniAppApi.resetStyle();
    setOverlay(null);
    setStatusMsg(t.styleResetMsg);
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
    if (!window.confirm(t.deleteAccountConfirm)) return;
    if (!demoMode) {
      await miniAppApi.deleteAccount();
    }
    setLooks([]);
    setItems([]);
    setOverlay(null);
    setStatusMsg(t.accountDeletedMsg);
  }

  if (isBanned) {
    return (
      <div className="shell">
        <header className="topbar">
          <div>
            <p className="eyebrow">{t.eyebrow}</p>
            <h1>Sprezzo</h1>
          </div>
        </header>
        <div className="card">
          <h2>{t.bannedTitle}</h2>
          <p>{t.bannedBody}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand-lockup">
          <img className="brand-mark" src="/logo-mark.png" alt="Sprezzo" width={36} height={36} />
          <div>
            <p className="eyebrow">{t.eyebrow}</p>
            <h1>Sprezzo</h1>
          </div>
        </div>
        <div className="topbar-right">
          {demoMode && <span className="pill">{t.previewPill}</span>}
          <div className="lang-switch" role="group" aria-label="Language">
            {(['ru', 'en', 'de'] as const).map((code) => (
              <button
                key={code}
                type="button"
                className={locale === code ? 'active' : ''}
                onClick={() => void onSwitchLocale(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </header>

      {!legalAccepted && (
        <section className="card consent-card" aria-label={t.consentTitle}>
          <h2>{t.consentTitle}</h2>
          <p className="meta">{t.consentBody}</p>
          <div className="actions">
            <button className="btn-primary" onClick={() => void onAcceptLegal()}>
              {t.consentAcceptBtn}
            </button>
            <button className="btn-secondary" onClick={() => setShowLegal((v) => !v)}>
              {showLegal ? t.legalHideBtn : t.legalReadBtn}
            </button>
          </div>
          {showLegal && legalBundle && (
            <div className="legal-list">
              {(['eula', 'terms', 'privacy', 'disclaimer'] as const).map((kind) => (
                <details key={kind} className="legal-item">
                  <summary>{legalBundle.documents[kind].title}</summary>
                  <p className="legal-body">{legalBundle.documents[kind].body}</p>
                </details>
              ))}
            </div>
          )}
        </section>
      )}

      <nav className="tabs" aria-label={t.navAria}>
        <button className={tab === 'looks' ? 'active' : ''} onClick={() => setTab('looks')}>
          {t.tabLooks(looks.length)}
        </button>
        <button className={tab === 'wardrobe' ? 'active' : ''} onClick={() => setTab('wardrobe')}>
          {t.tabWardrobe(items.length)}
        </button>
        <button className={tab === 'style' ? 'active' : ''} onClick={() => setTab('style')}>
          {t.tabStyle}
        </button>
        <button className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}>
          {t.tabData}
        </button>
      </nav>

      {statusMsg && <p className="notice">{statusMsg}</p>}

      {tab === 'looks' && (
        <section className="stack">
          {looks.length === 0 ? (
            <div className="card">
              <h2>{t.looksEmptyTitle}</h2>
              <p>{t.looksEmptyBody}</p>
            </div>
          ) : (
            (() => {
              const lookById = new Map(looks.map((item) => [item.lookId, item]));
              return looks.map((look) => {
                const beforeId = look.anchorLookIds?.[0];
                const beforeLook = beforeId ? lookById.get(beforeId) : undefined;
                return (
                  <article key={look.lookId} className="card">
                    <div className="card-head">
                      <span className="meta">
                        {formatLookDate(look.createdAt, locale)} {look.occasion ? `· ${look.occasion}` : ''}
                      </span>
                      <span className="score">{look.status === 'complete' ? `${look.score}/10` : look.status}</span>
                    </div>
                    {beforeLook && (
                      <p className="code">{t.afterCheckBadge(beforeLook.score, look.score)}</p>
                    )}
                    {look.photoUrls[0] && <img className="look-img" src={look.photoUrls[0]} alt={t.lookAlt} loading="lazy" />}
                    <p className="comparison">{look.review.comparison}</p>
                    <dl className="verdict">
                      <dt>{t.whatWorks}</dt>
                      <dd>{look.review.whatWorks}</dd>
                      <dt>{t.constraint(look.review.mainConstraint.kind)}</dt>
                      <dd>{look.review.mainConstraint.text}</dd>
                      <dt>{t.probe}</dt>
                      <dd>{look.review.actionableProbe}</dd>
                    </dl>
                  </article>
                );
              });
            })()
          )}
        </section>
      )}

      {tab === 'wardrobe' && (
        <section className="stack">
          {digest && (
            <div className="card">
              <div className="card-head">
                <span className="code">{t.digestBadge}</span>
                <span className="meta">{t.digestLooks(digest.looksLast7Days, digest.avgScoreLast7Days)}</span>
              </div>
              {digest.underwornGems.length > 0 && (
                <p className="meta">
                  {t.underwornLabel} {digest.underwornGems.map((g) => `${g.code} ${g.title}`).join(', ')}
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
                  aria-label={t.capsuleDaysAria}
                />
                <input
                  className="input"
                  type="text"
                  value={capsuleOccasion}
                  onChange={(e) => setCapsuleOccasion(e.target.value)}
                  placeholder={t.capsuleOccasionPlaceholder}
                  aria-label={t.capsuleOccasionAria}
                />
                <button className="btn-secondary" onClick={() => void onBuildCapsule()}>
                  {t.capsuleBuildBtn}
                </button>
              </div>
              {capsule && (
                <div className="overlay-box">
                  <p>
                    <strong>{t.capsuleResultTitle(capsule.days, capsule.occasion)}</strong>{' '}
                    {capsule.selectedItems.map((i) => i.title).join(', ') || t.capsuleFewItems}
                  </p>
                  {capsule.gaps.length > 0 && (
                    <p className="meta">
                      {t.capsuleGapsLabel} {capsule.gaps.join(' · ')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {mergeSource && (
            <div className="notice">
              {t.mergeBannerPrefix}
              <button className="link-btn" onClick={() => setMergeSource(null)}>
                {t.mergeCancel}
              </button>
              .
            </div>
          )}
          {items.length === 0 ? (
            <div className="card">
              <h2>{t.wardrobeEmptyTitle}</h2>
              <p>{t.wardrobeEmptyBody}</p>
            </div>
          ) : (
            items.map((item) => (
              <article key={item.itemId} className="card">
                <div className="card-head">
                  <span className="code">{item.code}</span>
                  <span className="meta">{t.wearCount(item.wearCount)}</span>
                </div>
                <h3>{item.title}</h3>
                <p className="meta">
                  {[item.color, item.fabric].filter(Boolean).join(' · ')}{' '}
                  {item.confirmedByUser ? t.confirmedTag : t.pendingTag}
                </p>
                <div className="actions">
                  {!item.confirmedByUser && (
                    <button className="btn-primary" onClick={() => void onConfirm(item.itemId)}>
                      {t.confirmBtn}
                    </button>
                  )}
                  {mergeSource ? (
                    mergeSource !== item.itemId && (
                      <button className="btn-secondary" onClick={() => void onMergeTarget(item.itemId)}>
                        {t.mergeHereBtn}
                      </button>
                    )
                  ) : (
                    <button className="btn-secondary" onClick={() => setMergeSource(item.itemId)}>
                      {t.mergeBtn}
                    </button>
                  )}
                  <button className="btn-ghost" onClick={() => void onDeleteItem(item.itemId)}>
                    {t.deleteBtn}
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
            <h2>{t.styleTitle}</h2>
            <p className="meta">{t.styleSubtitle}</p>
            {overlay ? (
              <div className="overlay-box">
                <p>
                  <strong>{t.toneLabel}</strong> {overlay.compiledRules.tone} · <strong>{t.strictnessLabel}</strong>{' '}
                  {overlay.compiledRules.strictness}
                </p>
                {overlay.compiledRules.targetAesthetic && (
                  <p>
                    <strong>{t.aestheticLabel}</strong> {overlay.compiledRules.targetAesthetic}
                  </p>
                )}
                <button className="btn-ghost" onClick={() => void onResetStyle()}>
                  {t.resetStyleBtn}
                </button>
              </div>
            ) : (
              <p className="meta">{t.defaultStyleNote}</p>
            )}
            <textarea
              className="input"
              rows={3}
              placeholder={t.stylePlaceholder}
              value={styleInput}
              onChange={(e) => setStyleInput(e.target.value)}
            />
            <button className="btn-primary" onClick={() => void onSaveStyle()}>
              {t.saveStyleBtn}
            </button>
          </div>
        </section>
      )}

      {tab === 'data' && (
        <section className="stack">
          {invites && (
            <div className="card">
              <h2>{t.invitesTitle}</h2>
              <p className="meta">{t.invitesStats(invites.remainingQuota, invites.quota, invites.referredCount)}</p>
              {invites.invites.length === 0 ? (
                <p className="meta">{t.noInvitesYet}</p>
              ) : (
                <ul className="invite-list">
                  {invites.invites.map((inv) => (
                    <li key={inv.code} className="invite-row">
                      <span className="code">{inv.code}</span>
                      <span className="meta">
                        {inv.usedCount}/{inv.maxUses}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {invites.remainingQuota > 0 && (
                <div className="actions">
                  <button className="btn-secondary" onClick={() => void onCreateInvite()}>
                    {t.createInviteBtn}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="card">
            <h2>{locale === 'en' ? 'Message the Product Agent' : locale === 'de' ? 'Feedback an den Product Agent' : 'Написать продуктовому агенту'}</h2>
            <p className="meta">
              {locale === 'en'
                ? 'Bug, idea, or critique issue? Sent anonymously to the Sprezzo PO agent (no photos or contacts attached, $0).'
                : locale === 'de'
                  ? 'Bug, Idee oder Kritik-Fehler? Wird anonym an den Sprezzo Product Agent gesendet (ohne Fotos oder Kontakte, $0).'
                  : 'Идея, баг или ошибка разбора? Сообщение уйдёт анонимно напрямую PO-агенту Sprezzo (без привязки к твоим фото и контактам, $0).'}
            </p>
            <textarea
              className="input"
              rows={3}
              placeholder={
                locale === 'en'
                  ? 'e.g. missed my jacket or would love a button for...'
                  : locale === 'de'
                    ? 'z.B. Jacke nicht erkannt oder Wunsch nach...'
                    : 'Например: не узнал мою куртку или не хватает кнопки...'
              }
              value={feedbackInput}
              onChange={(e) => setFeedbackInput(e.target.value)}
            />
            <button className="btn-primary" onClick={() => void onSubmitFeedback()}>
              {locale === 'en' ? 'Send feedback' : locale === 'de' ? 'Feedback senden' : 'Отправить отзыв'}
            </button>
          </div>

          <div className="card">
            <h2>{t.legalTitle}</h2>
            <div className="actions">
              <button className="btn-secondary" onClick={() => setShowLegal((v) => !v)}>
                {showLegal ? t.legalHideBtn : t.legalReadBtn}
              </button>
            </div>
            {showLegal && legalBundle && (
              <div className="legal-list">
                {(['eula', 'terms', 'privacy', 'disclaimer'] as const).map((kind) => (
                  <details key={kind} className="legal-item">
                    <summary>{legalBundle.documents[kind].title}</summary>
                    <p className="legal-body">{legalBundle.documents[kind].body}</p>
                  </details>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2>{t.privacyTitle}</h2>
            <p>{t.privacyBody}</p>
            <div className="actions">
              <button className="btn-primary" onClick={() => void onExport()}>
                {t.exportBtn}
              </button>
              <button className="btn-danger" onClick={() => void onDeleteAccount()}>
                {t.deleteAccountBtn}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
