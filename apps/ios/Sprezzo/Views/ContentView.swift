import SwiftUI

struct ContentView: View {
    @ObservedObject var store: AppSessionStore
    @State private var selectedTab = 0
    @State private var beforeLookForGhostOverlay: LookItem?
    @State private var selectedLookForDetail: LookItem?
    @State private var showArchiveScanner = false

    var body: some View {
        Group {
            if store.gateState == .ready {
                mainTabs
            } else {
                OnboardingAuthView(store: store)
            }
        }
        .task {
            if store.gateState == .restoring {
                await store.restoreSession()
            }
        }
    }

    private var mainTabs: some View {
        TabView(selection: $selectedTab) {
            LooksHomeView(
                store: store,
                onSelectLook: { look in
                    selectedLookForDetail = look
                },
                onStartAfterCheck: { look in
                    beforeLookForGhostOverlay = look
                    selectedTab = 1
                },
                onOpenArchiveSearch: {
                    showArchiveScanner = true
                }
            )
            .tabItem {
                Label("Образы", systemImage: "square.grid.2x2")
            }
            .toolbarBackground(SprezzoTheme.paperBackground, for: .tabBar)
            .toolbarBackground(.visible, for: .tabBar)
            .tag(0)

            MirrorCameraView(
                store: store,
                beforeLook: beforeLookForGhostOverlay,
                onClearBeforeLook: { beforeLookForGhostOverlay = nil },
                onLookAnalyzed: { freshLook in
                    beforeLookForGhostOverlay = nil
                    selectedTab = 0
                    selectedLookForDetail = freshLook
                }
            )
            .tabItem {
                Label("Снять", systemImage: "camera")
            }
            .toolbarBackground(SprezzoTheme.paperBackground, for: .tabBar)
            .toolbarBackground(.visible, for: .tabBar)
            .tag(1)

            ClosetView(
                store: store,
                onOpenArchiveSearch: {
                    showArchiveScanner = true
                }
            )
            .tabItem {
                Label("Шкаф", systemImage: "hanger")
            }
            .toolbarBackground(SprezzoTheme.paperBackground, for: .tabBar)
            .toolbarBackground(.visible, for: .tabBar)
            .tag(2)
        }
        .tint(SprezzoTheme.brass)
        .sheet(isPresented: $showArchiveScanner) {
            ArchiveScanView(apiClient: store.apiClient) { newLooks in
                store.prependLooks(newLooks)
                Task { await store.refreshAllData() }
            }
        }
        .sheet(item: $selectedLookForDetail) { look in
            LookDetailSheet(look: look, store: store) { beforeLook in
                beforeLookForGhostOverlay = beforeLook
                selectedTab = 1
            }
        }
    }
}

struct LooksHomeView: View {
    @ObservedObject var store: AppSessionStore
    let onSelectLook: (LookItem) -> Void
    let onStartAfterCheck: (LookItem) -> Void
    let onOpenArchiveSearch: () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if store.looks.count < 3 {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Наполнить шкаф из архива Фото")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(SprezzoTheme.ink)
                            Text("iPhone локально найдёт твои образы в полный рост — без загрузки всей галереи.")
                                .font(.footnote)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Button(action: onOpenArchiveSearch) {
                                Text("Найти образы в архиве")
                                    .font(.subheadline.weight(.medium))
                                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            }
                            .buttonStyle(.bordered)
                            .tint(SprezzoTheme.brass)
                        }
                        .padding(16)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                    }

                    if store.looks.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Пока нет разобранных образов")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(SprezzoTheme.ink)
                            Text("Сними образ у зеркала во вкладке «Снять» или выбери несколько старых кадров через поиск в архиве Фото.")
                                .font(.footnote)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                    } else {
                        ForEach(store.looks) { look in
                            lookCard(look)
                        }
                    }
                }
                .padding(16)
            }
            .refreshable {
                await store.refreshAllData()
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Sprezzo")
        }
    }

    private func lookCard(_ look: LookItem) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(look.occasion.isEmpty ? "Разбор образа" : look.occasion)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SprezzoTheme.inkMuted)
                Spacer()
                if let score = look.score {
                    Text("\(score) / 10")
                        .font(.subheadline.weight(.semibold).monospacedDigit())
                        .foregroundStyle(SprezzoTheme.ink)
                }
            }

            if !(look.anchorLookIds ?? []).isEmpty {
                Text("До → После")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SprezzoTheme.brass)
            }

            Text(look.review.whatWorks)
                .font(.body)
                .foregroundStyle(SprezzoTheme.ink)

            Text(formattedProbe(look.review.actionableProbe))
                .font(.subheadline)
                .foregroundStyle(SprezzoTheme.inkMuted)

            HStack(spacing: 10) {
                Button {
                    onSelectLook(look)
                } label: {
                    Text("Детали и вопрос")
                        .font(.footnote.weight(.medium))
                        .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                }
                .buttonStyle(.bordered)
                .tint(SprezzoTheme.ink)

                Button {
                    onStartAfterCheck(look)
                } label: {
                    Text("После правки")
                        .font(.footnote.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                }
                .buttonStyle(.borderedProminent)
                .tint(SprezzoTheme.ink)
            }
        }
        .padding(16)
        .background(SprezzoTheme.surface)
        .overlay(
            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                .stroke(SprezzoTheme.rule, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
    }

    private func formattedProbe(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        if lower.hasPrefix("попробуй") || lower.hasPrefix("try ") || lower.hasPrefix("probier") {
            return trimmed
        }
        return "Попробуй: \(trimmed)"
    }
}
