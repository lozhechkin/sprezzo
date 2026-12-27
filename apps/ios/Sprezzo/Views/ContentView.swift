import SwiftUI

struct ContentView: View {
    @State private var selectedTab = 0
    @State private var beforeLookIdForGhostOverlay: String?
    @State private var showArchiveScanner = false
    @State private var recentImportedLooks: [LookItem] = []

    private let apiClient = SprezzoAPIClient()

    var body: some View {
        TabView(selection: $selectedTab) {
            LooksHomeView(
                importedLooks: recentImportedLooks,
                onStartAfterCheck: { lookId in
                    beforeLookIdForGhostOverlay = lookId
                    selectedTab = 1
                },
                onOpenArchiveSearch: {
                    showArchiveScanner = true
                }
            )
            .tabItem {
                Label("Образы", systemImage: "square.grid.2x2")
            }
            .tag(0)

            MirrorCameraPlaceholderView(
                beforeLookId: beforeLookIdForGhostOverlay,
                onClearBeforeLook: { beforeLookIdForGhostOverlay = nil }
            )
            .tabItem {
                Label("Снять", systemImage: "camera")
            }
            .tag(1)

            ClosetPlaceholderView(
                onOpenArchiveSearch: {
                    showArchiveScanner = true
                }
            )
            .tabItem {
                Label("Шкаф", systemImage: "hanger")
            }
            .tag(2)
        }
        .tint(SprezzoTheme.brass)
        .sheet(isPresented: $showArchiveScanner) {
            ArchiveScanView(apiClient: apiClient) { newLooks in
                recentImportedLooks = newLooks + recentImportedLooks
            }
        }
    }
}

struct LooksHomeView: View {
    let importedLooks: [LookItem]
    let onStartAfterCheck: (String) -> Void
    let onOpenArchiveSearch: () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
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

                    ForEach(importedLooks) { look in
                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Text(look.occasion.isEmpty ? "Архив" : look.occasion)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                                Spacer()
                                if let score = look.score {
                                    Text("\(score) / 10")
                                        .font(.subheadline.weight(.semibold).monospacedDigit())
                                        .foregroundStyle(SprezzoTheme.ink)
                                }
                            }
                            Text(look.review.whatWorks)
                                .font(.body)
                                .foregroundStyle(SprezzoTheme.ink)
                            Text("Попробуй: \(look.review.actionableProbe)")
                                .font(.subheadline)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Button {
                                onStartAfterCheck(look.lookId)
                            } label: {
                                Text("Снять после правки")
                                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(SprezzoTheme.ink)
                        }
                        .padding(16)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("Сегодня · офис")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Spacer()
                            Text("8 / 10")
                                .font(.subheadline.weight(.semibold).monospacedDigit())
                                .foregroundStyle(SprezzoTheme.ink)
                        }
                        Text("Чистая вертикаль тёмно-синего пиджака и серых брюк.")
                            .font(.body)
                            .foregroundStyle(SprezzoTheme.ink)
                        Text("Попробуй: фактурный трикотаж под пиджак — станет выразительнее.")
                            .font(.subheadline)
                            .foregroundStyle(SprezzoTheme.inkMuted)
                        Button {
                            onStartAfterCheck("look_demo")
                        } label: {
                            Text("Снять после правки")
                                .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(SprezzoTheme.ink)
                    }
                    .padding(16)
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                }
                .padding(16)
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Sprezzo")
        }
    }
}

struct MirrorCameraPlaceholderView: View {
    let beforeLookId: String?
    let onClearBeforeLook: () -> Void

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                    .stroke(beforeLookId == nil ? SprezzoTheme.rule : SprezzoTheme.brass, lineWidth: 1.5)
                    .frame(maxWidth: .infinity, maxHeight: 420)
                    .overlay {
                        VStack(spacing: 8) {
                            Image(systemName: "person.and.background.dotted")
                                .font(.largeTitle)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Text(beforeLookId == nil ? "Рамка зеркала в полный рост" : "Ghost Overlay активен (До → После)")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(SprezzoTheme.ink)
                            Text("EXIF/GPS удаляются и лицо скрывается на устройстве до отправки")
                                .font(.caption)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 24)
                        }
                    }

                if beforeLookId != nil {
                    Button("Отменить режим «До → После»", action: onClearBeforeLook)
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                        .foregroundStyle(SprezzoTheme.inkMuted)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Зеркало")
        }
    }
}

struct ClosetPlaceholderView: View {
    let onOpenArchiveSearch: () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section("Быстрый старт") {
                    Button(action: onOpenArchiveSearch) {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Найти образы в архиве Фото")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(SprezzoTheme.ink)
                                Text("Локальный поиск на iPhone · в облако только выбранные")
                                    .font(.caption)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "photo.on.rectangle.angled")
                                .foregroundStyle(SprezzoTheme.brass)
                        }
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                    }
                }
                Section("Вещи из твоих образов") {
                    Text("Структурный тёмно-синий пиджак · 3 выхода")
                    Text("Прямые серые фланелевые брюки · 5 выходов")
                }
            }
            .scrollContentBackground(.hidden)
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Шкаф")
        }
    }
}
