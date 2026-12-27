import SwiftUI

struct LookDetailSheet: View {
    let look: LookItem
    @ObservedObject var store: AppSessionStore
    let onStartAfterCheck: (LookItem) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var questionText = ""
    @State private var qaEntries: [(q: String, a: String)] = []
    @State private var isAsking = false
    @State private var feedbackSent: LookFeedbackKind?

    private var isAfterCheck: Bool {
        !(look.anchorLookIds ?? []).isEmpty
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let firstPath = look.photoUrls.first,
                       let url = store.apiClient.fullMediaURL(for: firstPath) {
                        AsyncImage(url: url) { phase in
                            switch phase {
                            case .success(let image):
                                image
                                    .resizable()
                                    .scaledToFit()
                                    .frame(maxWidth: .infinity, maxHeight: 360)
                                    .background(SprezzoTheme.surface)
                            default:
                                Rectangle()
                                    .fill(SprezzoTheme.surface)
                                    .frame(height: 220)
                                    .overlay(ProgressView())
                            }
                        }
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                    }

                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            Text(look.occasion.isEmpty ? "Разбор образа" : look.occasion)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Spacer()
                            if let score = look.score {
                                Text("\(score) / 10")
                                    .font(.headline.monospacedDigit())
                                    .foregroundStyle(SprezzoTheme.ink)
                            }
                        }

                        if isAfterCheck {
                            Text("Проверка До → После")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SprezzoTheme.brass)
                        }

                        sectionRow("Что работает", look.review.whatWorks)
                        Divider().overlay(SprezzoTheme.rule)
                        sectionRow("Главный нюанс", look.review.mainConstraint.text)
                        Divider().overlay(SprezzoTheme.rule)
                        sectionRow("Что попробовать", look.review.actionableProbe)
                    }
                    .padding(16)
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

                    Button {
                        dismiss()
                        onStartAfterCheck(look)
                    } label: {
                        Text("Снять после правки (Ghost Overlay)")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(SprezzoTheme.ink)

                    feedbackSection
                    followUpQASection
                }
                .padding(16)
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Детали образа")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Закрыть") { dismiss() }
                        .foregroundStyle(SprezzoTheme.ink)
                }
            }
        }
        .tint(SprezzoTheme.brass)
    }

    private func sectionRow(_ title: String, _ body: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(SprezzoTheme.inkMuted)
            Text(body)
                .font(.body)
                .foregroundStyle(SprezzoTheme.ink)
        }
    }

    private var feedbackSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(isAfterCheck ? "Правка сработала?" : "Оценка разбора")
                .font(.caption.weight(.semibold))
                .foregroundStyle(SprezzoTheme.inkMuted)

            HStack(spacing: 10) {
                if isAfterCheck {
                    feedbackButton("Стало лучше", kind: .improved)
                    feedbackButton("Примерно так же", kind: .same)
                } else {
                    feedbackButton("Полезно", kind: .useful)
                    feedbackButton("Есть неточность", kind: .wrongFact)
                }
            }
        }
    }

    private func feedbackButton(_ title: String, kind: LookFeedbackKind) -> some View {
        let active = feedbackSent == kind
        return Button {
            Task {
                if await store.sendFeedback(lookId: look.lookId, kind: kind) {
                    feedbackSent = kind
                }
            }
        } label: {
            Text(active ? "✓ \(title)" : title)
                .font(.footnote.weight(.medium))
                .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                .foregroundStyle(active ? SprezzoTheme.surface : SprezzoTheme.ink)
                .background(active ? SprezzoTheme.brass : SprezzoTheme.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                        .stroke(active ? SprezzoTheme.brass : SprezzoTheme.rule, lineWidth: 1)
                )
                .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
        }
        .buttonStyle(.plain)
    }

    private var followUpQASection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Спроси стилиста про этот образ")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SprezzoTheme.ink)

            ForEach(Array(qaEntries.enumerated()), id: \.offset) { _, entry in
                VStack(alignment: .leading, spacing: 6) {
                    Text(entry.q)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(SprezzoTheme.inkMuted)
                    Text(entry.a)
                        .font(.subheadline)
                        .foregroundStyle(SprezzoTheme.ink)
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(SprezzoTheme.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                        .stroke(SprezzoTheme.rule, lineWidth: 1)
                )
            }

            HStack(spacing: 8) {
                TextField("Например: подойдут ли замшевые лоферы?", text: $questionText)
                    .accessibilityIdentifier("qa_input")
                    .padding(12)
                    .frame(minHeight: SprezzoTheme.minTouchTarget)
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                    )
                Button {
                    let q = questionText.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !q.isEmpty else { return }
                    questionText = ""
                    isAsking = true
                    Task {
                        if let answer = await store.askAboutLook(lookId: look.lookId, question: q) {
                            qaEntries.append((q: q, a: answer))
                        }
                        isAsking = false
                    }
                } label: {
                    Text(isAsking ? "…" : "Спросить")
                        .font(.footnote.weight(.semibold))
                        .padding(.horizontal, 14)
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                }
                .accessibilityIdentifier("qa_submit")
                .buttonStyle(.borderedProminent)
                .tint(SprezzoTheme.ink)
                .disabled(isAsking || questionText.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }
}
