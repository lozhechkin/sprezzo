import SwiftUI

struct WeeklyDigestSheet: View {
    @ObservedObject var store: AppSessionStore
    @Environment(\.dismiss) private var dismiss

    @State private var digest: WeeklyWardrobeDigest?
    @State private var isLoading = true
    @State private var localError: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if isLoading {
                        ProgressView("Считаю итоги недели…")
                            .frame(maxWidth: .infinity, minHeight: 160)
                    } else if let localError {
                        VStack(alignment: .leading, spacing: 12) {
                            Text(localError)
                                .font(.footnote)
                                .foregroundStyle(SprezzoTheme.ink)
                            Button("Повторить") {
                                Task { await load() }
                            }
                            .font(.subheadline.weight(.medium))
                            .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            .buttonStyle(.bordered)
                            .tint(SprezzoTheme.ink)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.brass, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                    } else if let digest {
                        metricsRow(digest)

                        if !digest.topCombos.isEmpty {
                            cardSection("Топ-комбо недели") {
                                ForEach(Array(digest.topCombos.enumerated()), id: \.element.id) { idx, combo in
                                    if idx > 0 { Divider().overlay(SprezzoTheme.rule) }
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack {
                                            Text(combo.title)
                                                .font(.subheadline.weight(.medium))
                                                .foregroundStyle(SprezzoTheme.ink)
                                            Spacer()
                                            if let score = combo.score {
                                                Text("\(score) / 10")
                                                    .font(.caption.weight(.semibold).monospacedDigit())
                                                    .foregroundStyle(SprezzoTheme.brass)
                                            }
                                        }
                                        Text(combo.detail)
                                            .font(.footnote)
                                            .foregroundStyle(SprezzoTheme.inkMuted)
                                    }
                                }
                            }
                        } else {
                            cardSection("Старт недели") {
                                Text("Добавь 1–2 образа у зеркала или из архива Фото — и здесь появятся лучшие сочетания недели.")
                                    .font(.footnote)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                        }

                        if !digest.workhorses.isEmpty {
                            cardSection("Основа недели") {
                                ForEach(digest.workhorses) { item in
                                    itemRow(item)
                                }
                            }
                        }

                        if !digest.underwornGems.isEmpty {
                            cardSection("Залежались в шкафу") {
                                ForEach(digest.underwornGems) { item in
                                    itemRow(item)
                                }
                            }
                        }
                    }
                }
                .padding(16)
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Итоги недели")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Закрыть") { dismiss() }
                        .foregroundStyle(SprezzoTheme.ink)
                }
            }
            .task {
                await load()
            }
        }
        .tint(SprezzoTheme.brass)
    }

    private func load() async {
        isLoading = true
        localError = nil
        switch await store.fetchDigest() {
        case .success(let loaded):
            digest = loaded
        case .failure(let message):
            localError = message
        }
        isLoading = false
    }

    private func metricsRow(_ digest: WeeklyWardrobeDigest) -> some View {
        HStack(spacing: 10) {
            metricTile("Вещей", "\(digest.totalActiveItems)")
            metricTile("Образов 7д", "\(digest.looksLast7Days)")
            metricTile(
                "Средняя",
                digest.avgScoreLast7Days.map { String(format: "%.1f", $0) } ?? "—"
            )
        }
    }

    private func metricTile(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value)
                .font(.title3.weight(.semibold).monospacedDigit())
                .foregroundStyle(SprezzoTheme.ink)
            Text(label)
                .font(.caption)
                .foregroundStyle(SprezzoTheme.inkMuted)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SprezzoTheme.surface)
        .overlay(
            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                .stroke(SprezzoTheme.rule, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
    }

    private func cardSection<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(SprezzoTheme.inkMuted)
            VStack(alignment: .leading, spacing: 10) {
                content()
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(SprezzoTheme.surface)
            .overlay(
                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                    .stroke(SprezzoTheme.rule, lineWidth: 1)
            )
            .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
        }
    }

    private func itemRow(_ item: WardrobeEntry) -> some View {
        HStack {
            Text(item.title)
                .font(.subheadline)
                .foregroundStyle(SprezzoTheme.ink)
            Spacer()
            Text("\(item.wearCount) вых.")
                .font(.caption.monospacedDigit())
                .foregroundStyle(SprezzoTheme.inkMuted)
        }
    }
}

struct TravelCapsuleSheet: View {
    @ObservedObject var store: AppSessionStore
    @Environment(\.dismiss) private var dismiss

    @State private var days = 3
    @State private var occasion = "командировка"
    @State private var rainyOrCold = false
    @State private var plan: TravelCapsulePlan?
    @State private var isLoading = false
    @State private var localError: String?

    private let dayPresets = [2, 3, 5, 7]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack(spacing: 8) {
                            ForEach(dayPresets, id: \.self) { value in
                                let selected = days == value
                                Button {
                                    days = value
                                } label: {
                                    Text("\(value) дн")
                                        .font(.footnote.weight(.semibold).monospacedDigit())
                                        .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                                        .foregroundStyle(selected ? Color.white : SprezzoTheme.ink)
                                        .background(selected ? SprezzoTheme.ink : SprezzoTheme.surface)
                                        .overlay(
                                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                                .stroke(selected ? SprezzoTheme.ink : SprezzoTheme.rule, lineWidth: 1)
                                        )
                                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        TextField("Повод: командировка, уикенд, выставка", text: $occasion)
                            .padding(12)
                            .frame(minHeight: SprezzoTheme.minTouchTarget)
                            .background(SprezzoTheme.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                    .stroke(SprezzoTheme.rule, lineWidth: 1)
                            )
                            .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

                        Toggle(isOn: $rainyOrCold) {
                            Text("Прохладно или дождь")
                                .font(.subheadline)
                                .foregroundStyle(SprezzoTheme.ink)
                        }
                        .tint(SprezzoTheme.brass)
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                        .padding(.horizontal, 12)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

                        Button {
                            Task { await buildCapsule() }
                        } label: {
                            Text(isLoading ? "Собираю…" : "Собрать капсулу из шкафа")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                        }
                        .accessibilityIdentifier("build_capsule_btn")
                        .buttonStyle(.borderedProminent)
                        .tint(SprezzoTheme.ink)
                        .disabled(isLoading)
                    }

                    if let localError {
                        Text(localError)
                            .font(.footnote)
                            .foregroundStyle(SprezzoTheme.ink)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(SprezzoTheme.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                    .stroke(SprezzoTheme.brass, lineWidth: 1)
                            )
                            .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                    }

                    if let plan {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Text("В чемодан (\(plan.selectedItems.count))")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                                Spacer()
                                Text("\(plan.days) дн · \(plan.occasion)")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                            if plan.selectedItems.isEmpty {
                                Text("В шкафу пока мало вещей. Добавь 1–2 образа, и я соберу капсулу строго из твоей одежды.")
                                    .font(.footnote)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                                    .padding(14)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(SprezzoTheme.surface)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                                    )
                                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                            } else {
                                VStack(alignment: .leading, spacing: 8) {
                                    ForEach(plan.selectedItems) { item in
                                        Text("• \(item.title)")
                                            .font(.subheadline)
                                            .foregroundStyle(SprezzoTheme.ink)
                                    }
                                }
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(SprezzoTheme.surface)
                                .overlay(
                                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                        .stroke(SprezzoTheme.rule, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                            }
                        }

                        if !plan.dayPlans.isEmpty {
                            VStack(alignment: .leading, spacing: 8) {
                                Text("По дням")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                                VStack(alignment: .leading, spacing: 10) {
                                    ForEach(plan.dayPlans) { dp in
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text("День \(dp.day)")
                                                .font(.caption.weight(.semibold).monospacedDigit())
                                                .foregroundStyle(SprezzoTheme.brass)
                                            Text(dp.items.isEmpty ? dp.note : dp.items.map(\.title).joined(separator: " + "))
                                                .font(.footnote)
                                                .foregroundStyle(SprezzoTheme.ink)
                                        }
                                    }
                                }
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(SprezzoTheme.surface)
                                .overlay(
                                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                        .stroke(SprezzoTheme.rule, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                            }
                        }

                        if !plan.gaps.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Что стоит добавить в шкаф")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                                VStack(alignment: .leading, spacing: 6) {
                                    ForEach(plan.gaps, id: \.self) { gap in
                                        Text("• \(gap)")
                                            .font(.footnote)
                                            .foregroundStyle(SprezzoTheme.inkMuted)
                                    }
                                }
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(SprezzoTheme.surface)
                                .overlay(
                                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                        .stroke(SprezzoTheme.rule, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                            }
                        }
                    }
                }
                .padding(16)
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Капсула в поездку")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Закрыть") { dismiss() }
                        .foregroundStyle(SprezzoTheme.ink)
                }
            }
            .task {
                if plan == nil {
                    await buildCapsule()
                }
            }
        }
        .tint(SprezzoTheme.brass)
    }

    private func buildCapsule() async {
        isLoading = true
        localError = nil
        let cleanOccasion = occasion.trimmingCharacters(in: .whitespacesAndNewlines)
        switch await store.fetchCapsule(
            days: days,
            occasion: cleanOccasion.isEmpty ? "поездка" : cleanOccasion,
            rainyOrCold: rainyOrCold
        ) {
        case .success(let loaded):
            plan = loaded
        case .failure(let message):
            localError = message
        }
        isLoading = false
    }
}
