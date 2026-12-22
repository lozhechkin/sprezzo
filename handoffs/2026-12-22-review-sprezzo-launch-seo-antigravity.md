---
filename: 2026-12-22-review-sprezzo-launch-seo-antigravity
date: 2026-12-22
project: sprezzo
provider: antigravity
type: review
sensitivity: public
tags: [sprezzo, landing, seo, telegram, video, launch]
links: [PROJECT.md, docs/PO-POSITIONING-2026-12-22.md]
---
# Итоги запуска Sprezzo: @SprezzoBot, лендинг sprezzo.app (EN/RU/DE), видео и SEO

## Итог в три строки
1. Промо-лендинг `https://sprezzo.app` (EN / RU / DE) доведён до боевого состояния: интерактивные пары «До / После» со стилистическими конфликтами (без лиц), 60-секундные демо-видео с синхронизированной озвучкой и `.vtt`, растровые PNG-превью `1200×630` и JSON-LD (`SoftwareApplication`, `VideoObject`, `FAQPage`).
2. Продакшн-бот переведён на официальный `@SprezzoBot` с автосинхронизацией секретов, `setWebhook` и `setChatMenuButton` в изолированном CI-деплое `production` (`PR #25–#33` все влиты в `main` и выкачены).
3. Проведён аудит Cloudflare Zone API и HTTP-заголовков для `/`, `/ru/` и `/de/`: блокировок краулеров на нашей стороне нет (`fight_mode: false`, `ai_bots_protection: disabled`, `browser_check: off`), кэш Cloudflare сброшен, остались только ручные шаги владельца в Google Search Console и выдача F&F-инвайтов.

## Что сделано
- **Видео и озвучка (`PR #25`, `#26`, `#31`, `#33`):** 60-секундные ролики EN/RU/DE в естественном темпе 1.0x с кнопкой включения/выключения субтитров, детерминированным `?v=<sha8>` cache-busting, исправленными русскими ударениями («СпрЭццо», «телегрАм», «тЭгов»), синхронизированными текстами сцен S2/S6 в `spec.json`, `scripts/{en,ru,de}.md`, `.vtt`, видимом транскрипте и звуковой дорожке MP4.
- **Продуктовый лендинг и визуал (`PR #27`, `#28`, `#30`):** позиционирование «у тебя в шкафу уже есть образ получше», эволюция «День 1 → Неделя 2 → Месяц 2», 4 жизненных сценария, 3 обещания приватности + 5 честных FAQ + свёрнутые технические детали, заметка основателя (текст без фото по решению владельца), наглядные пары «До / После» (клетка на клетку, полоска под кэмел-блейзер, спорт-принт под овершот), фикс перекрытия субтитров WebVTT.
- **Telegram-бот (`PR #29`):** переключение на `@SprezzoBot` (`https://t.me/SprezzoBot`), автосинхронизация `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `setWebhook` и `setChatMenuButton` в `scripts/ci-deploy.sh` строго внутри изолированного контура Sprezzo (WP60-B4 Zero Blast-Radius Firewall).
- **SEO и доступность краулеров (`PR #32`, `#33`):** явные `Allow: /`, `/ru/`, `/de/` для `Googlebot`, `Google-Extended` и `*` в `robots.txt`; `sitemap.xml` с `<lastmod>2026-12-22</lastmod>` и взаимными `hreflang`; мета-теги `robots`, локализованные `<title>` (42–47 симв.) и `description` (142–148 симв.); растровые `1200×630` PNG `og:image` + `twitter:card="summary_large_image"` + `1280×720` PNG видео-постеры; JSON-LD `SoftwareApplication` + `VideoObject` + `FAQPage`; на зоне Cloudflare отключён `browser_check` и выполнен глобальный `purge_cache`.

## Выводы и источники
- По данным Cloudflare Zone API (`bot_management`, `ai-audit/robots`, `page_rules`, `workers/routes`, `rulesets`, `managed_headers`) на `sprezzo.app` отсутствуют любые правила блокировки `/ru/*` или `/de/*`; `/`, `/ru/` и `/de/` отдают идентичный `HTTP/2 200` без `X-Robots-Tag` и `noindex` для обычного UA, `Googlebot` и `Google-Extended` (источник: прямая проверка `curl -I` и Cloudflare API `2026-12-22`).
- Статус `GOOGLE_EXTENDED_OPT_OUT` на `/ru/` и `/de/` после открытия `/` объясняется по-урловым кэшированием `URL_FETCH_STATUS_GOOGLE_EXTENDED_OPT_OUT` на стороне Google URL Fetcher (TTL от нескольких часов до 24–48 ч) и тем, что новый домен ещё не прошёл первичную индексацию (`site:sprezzo.app` пуст на `2026-12-22`).
- При автоматической проверке PageSpeed Insights API без ключа возвращён `429 Quota exceeded`, а локальный Chrome/Lighthouse в контейнерной среде отсутствует — баллы Lighthouse/Rich Results требуют ручного прогона в браузере (ссылки переданы владельцу).

## Решения
- Принято решение владельца не публиковать его фотографию на лендинге (раздел основателя остаётся текстовым).
- Закреплён принцип Zero Blast-Radius Firewall (WP60-B4): `lozhechkin/sprezzo` деплоится строго через свой изолированный `production`-контур GitHub Actions, не используя общий личный Deploy Hub.
- Для совместимости с Telegram, X и LinkedIn социальные превью переведены с SVG на локализованные растровые `1200×630` PNG.
- Все 60-секундные видео, субтитры `.vtt` и транскрипты приведены к единой терминологии раннего доступа (`early access` / «ранний доступ») и единому тону (`one concrete change` / «одно конкретное изменение»).

## Требует проверки
- Вручную добавить `sprezzo.app` в Google Search Console, отправить `https://sprezzo.app/sitemap.xml` и запросить переобход (`URL Inspection → Request Indexing`) для `/`, `/ru/` и `/de/`.
- При желании прогнать `https://sprezzo.app/ru/` в браузере через PageSpeed Insights и Google Rich Results Test, а также обновить кэш превью через `@WebpageBot` в Telegram.
- Выдать первые инвайты Friends & Family через `@SprezzoBot` и начать сбор живой телеметрии (Retention D3/D7, Unit-cost/session) под уточнённое позиционирование из `docs/PO-POSITIONING-2026-12-22.md`.

## Файлы
- `handoffs/2026-12-22-review-sprezzo-launch-seo-antigravity.md`
- Ранее слиты в `main` (`PR #25–#33`): `apps/landing/scripts/build.mjs`, `apps/landing/src/robots.txt`, `apps/landing/src/sitemap.xml`, `apps/landing/src/_headers`, `apps/landing/src/content/locales.json`, `apps/landing/src/assets/og-sprezzo-{en,ru,de}.png`, `apps/landing/src/assets/video-poster-{en,ru,de}.png`, `apps/landing/src/assets/examples/*.jpg`, `apps/landing/src/assets/videos/sprezzo-promo-{en,ru,de}.mp4`, `apps/landing/video/spec.json`, `apps/landing/video/scripts/{en,ru,de}.md`, `scripts/ci-deploy.sh`, `tests/landing-site.test.ts`.

## Предлагаемые правки PROJECT
- В раздел «Текущее состояние» `PROJECT.md` добавить запись `2026-12-21..22` о запуске официального `@SprezzoBot` и боевого лендинга `https://sprezzo.app` (EN/RU/DE, интерактивное «До/После», 60s видео, растровые OG-карточки, JSON-LD, `robots.txt`/`sitemap.xml`).
- В разделе «Следующие шаги» заменить завершённый шаг 1 (`./scripts/deploy-setup.sh`) на ручную отправку `sitemap.xml` + переобход `/`, `/ru/`, `/de/` в Google Search Console и запуск F&F-когорты.

## Подтверждение
Без секретов.
