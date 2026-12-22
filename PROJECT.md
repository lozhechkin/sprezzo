---
title: Sprezzo
kind: code
status: active
sensitivity: public
updated: 2026-12-22
repo: https://github.com/lozhechkin/sprezzo
next: Собрать первые живые сигналы F&F-когорты (@SprezzoBot) и валидировать 6-шаговый сценарий оценки и улучшения конкретного образа (H-14 / H-15, docs/PO-POSITIONING-2026-12-22.md)
tags: [ai, look, product, multi-tenant, finops, open-source]
links: []
---
# Sprezzo

## Цель
Open-source (MIT) отчуждаемый масштабируемый multi-tenant AI-стилист и пассивный гардероб (`Sprezzo Mini App`: Telegram Bot + React/Vite Mini App + Cloudflare Workers/D1/R2 + Product AI Gateway), развиваемый в цикле Autonomous Discovery + Delivery.

## Текущее состояние
- **2026-12-16 · Открыт под MIT License:** добавлены `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md` и 60-секундный bootstrap-скрипт `scripts/deploy-setup.sh` (без хардкода ID аккаунтов и секретов).
- **2026-12-16 · Спринт 1 (`S1-01..S1-06`):** схема D1 с `TenantScopedRepo`, бинарная очистка EXIF/GPS и SHA-256 дедуп, 3-слойный промпт-движок («Критика 2.0» + `user_style_overlay`), провайдеронезависимый Product AI Gateway (OpenAI adapter + 4-ступенчатый Circuit Breaker + `real_cash_cost_usd` ledger), Cloudflare Worker + React/Vite Mini App («tailor's ledger»).
- **2026-12-21..22 · Публичный запуск `@SprezzoBot` и `https://sprezzo.app`:** продакшн-бот переведён на официальный `@SprezzoBot` с автосинхронизацией webhook/menu в изолированном CI-деплое (`PR #29`); выкачен боевой лендинг EN/RU/DE (`PR #25–#33`) с интерактивными парами «До/После», 60s видео с озвучкой и `.vtt`, растровыми `1200×630` PNG OG-карточками, JSON-LD (`SoftwareApplication`, `VideoObject`, `FAQPage`), `robots.txt` и `sitemap.xml`. Проведён аудит Cloudflare (блокировок краулеров нет), владелец добавил `sprezzo.app` в Google Search Console и начал раздачу F&F-инвайтов.
- **2026-12-16 · Autonomous Discovery Cycle #1:** на основе анализа рыночных фрикций (Whering, Indyx, Acloset, Fits, Alta) сформирован `packages/discovery` (Opportunity Solution Tree `H-01..H-06` + zero-cost eval harness) и доставлены первые Tier 0 (`$0`) фичи: `/outfit`, `/capsule` и `H-02` Privacy Proof Receipt.

## Действующие решения
- **2026-12-22 · Уточнение продуктового позиционирования (`docs/PO-POSITIONING-2026-12-22.md`):** главная ценность Sprezzo — **помогать человеку лучше одеваться**; упрощение ежедневного выбора одежды является вторичной ценностью. Первичный сценарий для бэклога и пользовательских исследований: 6-шаговый цикл «показ образа → анализ с учётом ситуации и предпочтений → что работает удачно → точки улучшения → практичные правки → оценка результата после изменений». Основная проверяемая гипотеза — способен ли пользователь благодаря рекомендации Sprezzo реально улучшить конкретный образ; идеальный формат ответа стилиста исследуется итеративно.
- **Конституция v1.0:** 5 принципов (Unit-Cost Discipline `≤ $0.05/session`, Гиперперсонализация, Чистый UX + Progressive Disclosure, Evolutionary Design, Непрерывный автономный Discovery); Guardrails — Onboarding `>50%`, `D7 >= 20%`, авто-откат при падении `D3 > 10%`.
- **Лицензия:** публичный Open Source под MIT License (конкурентное преимущество — история шкафа, калибровка и hosted-удобство, а не скрытый исходный код).

## Следующие шаги
1. Провести dogfooding и собрать первые живые события `product_events` от F&F-когорты (`@SprezzoBot`, инвайты уже начали раздаваться) с замером `real_cash_cost_usd/session` и калибровкой промпта.
2. Запустить Autonomous Discovery Cycle #2 по гипотезам `H-14` (6-шаговый цикл оценки и улучшения конкретного образа) и `H-15` (итеративный тест формата ответа стилиста).
3. Спроектировать бесшовный UX шага 6 («проверка обновлённого образа в том же треде») для Telegram Bot + Mini App.

## Карта файлов
- `migrations/0001_init.sql` — мультитенантная схема D1.
- `packages/domain`, `packages/prompts`, `packages/ai-gateway`, `packages/discovery` — домен, промпты, AI Gateway и автономный Discovery/evals.
- `apps/api`, `apps/miniapp` — Cloudflare Worker и React+Vite Telegram Mini App.
- `scripts/deploy-setup.sh` — интерактивный bootstrap-деплой за 60 секунд.
- `tests/` — полный набор тестов изоляции, EXIF, FinOps, HMAC, капсул и Discovery evals.
