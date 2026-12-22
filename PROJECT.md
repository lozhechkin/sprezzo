---
title: Sprezzo
kind: code
status: active
sensitivity: public
updated: 2026-12-22
repo: https://github.com/lozhechkin/sprezzo
next: Приоритизировать первичный 6-шаговый сценарий оценки и улучшения конкретного образа (docs/PO-POSITIONING-2026-12-22.md) в бэклоге и Discovery-исследованиях F&F-когорты
tags: [ai, look, product, multi-tenant, finops, open-source]
links: []
---
# Sprezzo

## Цель
Open-source (MIT) отчуждаемый масштабируемый multi-tenant AI-стилист и пассивный гардероб (`Sprezzo Mini App`: Telegram Bot + React/Vite Mini App + Cloudflare Workers/D1/R2 + Product AI Gateway), развиваемый в цикле Autonomous Discovery + Delivery.

## Текущее состояние
- **2026-12-16 · Открыт под MIT License:** добавлены `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md` и 60-секундный bootstrap-скрипт `scripts/deploy-setup.sh` (без хардкода ID аккаунтов и секретов).
- **2026-12-16 · Спринт 1 (`S1-01..S1-06`):** схема D1 с `TenantScopedRepo`, бинарная очистка EXIF/GPS и SHA-256 дедуп, 3-слойный промпт-движок («Критика 2.0» + `user_style_overlay`), провайдеронезависимый Product AI Gateway (OpenAI adapter + 4-ступенчатый Circuit Breaker + `real_cash_cost_usd` ledger), Cloudflare Worker + React/Vite Mini App («tailor's ledger»).
- **2026-12-16 · Autonomous Discovery Cycle #1:** на основе анализа рыночных фрикций (Whering, Indyx, Acloset, Fits, Alta) сформирован `packages/discovery` (Opportunity Solution Tree `H-01..H-06` + zero-cost eval harness) и доставлены первые Tier 0 (`$0`) фичи: `/outfit`, `/capsule` и `H-02` Privacy Proof Receipt.

## Действующие решения
- **2026-12-22 · Уточнение продуктового позиционирования (`docs/PO-POSITIONING-2026-12-22.md`):** главная ценность Sprezzo — **помогать человеку лучше одеваться**; упрощение ежедневного выбора одежды является вторичной ценностью. Первичный сценарий для бэклога и пользовательских исследований: 6-шаговый цикл «показ образа → анализ с учётом ситуации и предпочтений → что работает удачно → точки улучшения → практичные правки → оценка результата после изменений». Основная проверяемая гипотеза — способен ли пользователь благодаря рекомендации Sprezzo реально улучшить конкретный образ; идеальный формат ответа стилиста исследуется итеративно.
- **Конституция v1.0:** 5 принципов (Unit-Cost Discipline `≤ $0.05/session`, Гиперперсонализация, Чистый UX + Progressive Disclosure, Evolutionary Design, Непрерывный автономный Discovery); Guardrails — Onboarding `>50%`, `D7 >= 20%`, авто-откат при падении `D3 > 10%`.
- **Лицензия:** публичный Open Source под MIT License (конкурентное преимущество — история шкафа, калибровка и hosted-удобство, а не скрытый исходный код).

## Следующие шаги
1. Запустить `./scripts/deploy-setup.sh` с токеном `@BotFather` и project-scoped `OPENAI_API_KEY`.
2. Провести dogfooding (10–20 образов) с замером реального `real_cash_cost_usd/session` и калибровкой промпта.
3. Запустить F&F-когорту и цикл Autonomous Discovery #2 по живым событиям `product_events`.

## Карта файлов
- `migrations/0001_init.sql` — мультитенантная схема D1.
- `packages/domain`, `packages/prompts`, `packages/ai-gateway`, `packages/discovery` — домен, промпты, AI Gateway и автономный Discovery/evals.
- `apps/api`, `apps/miniapp` — Cloudflare Worker и React+Vite Telegram Mini App.
- `scripts/deploy-setup.sh` — интерактивный bootstrap-деплой за 60 секунд.
- `tests/` — полный набор тестов изоляции, EXIF, FinOps, HMAC, капсул и Discovery evals.
