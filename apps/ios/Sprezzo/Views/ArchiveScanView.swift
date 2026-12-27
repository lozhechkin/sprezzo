import SwiftUI

#if canImport(UIKit) && canImport(Photos) && canImport(Vision)
import Photos
import UIKit

enum ArchiveImportItemStatus: Equatable {
    case queued
    case uploading
    case imported(score: Int?)
    case dedupHit
    case rateLimited
    case failed
}

struct ArchiveScanView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var scanner = PhotoArchiveScanner()
    @State private var selectedRange: ArchiveRangePreset = .days90
    @State private var blurFacesBeforeUpload = true
    @State private var selectedIds: Set<String> = []
    @State private var isImporting = false
    @State private var importStatuses: [String: ArchiveImportItemStatus] = [:]
    @State private var importSummaryMessage: String?

    let apiClient: SprezzoAPIClient
    let onImportFinished: ([LookItem]) -> Void

    private let columns = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12),
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        privacyPromiseCard
                        controlsSection

                        if scanner.progress.isScanning || scanner.progress.totalCount > 0 {
                            progressBanner
                        }

                        if let summary = importSummaryMessage {
                            Text(summary)
                                .font(.footnote.weight(.medium))
                                .foregroundStyle(SprezzoTheme.ink)
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(SprezzoTheme.surface)
                                .overlay(
                                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                        .stroke(SprezzoTheme.brass, lineWidth: 1)
                                )
                        }

                        if scanner.candidates.isEmpty && !scanner.progress.isScanning {
                            emptyStateCard
                        } else {
                            candidatesGrid
                        }
                    }
                    .padding(16)
                }

                if !selectedIds.isEmpty {
                    bottomImportBar
                }
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Поиск в архиве")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Закрыть") { dismiss() }
                        .foregroundStyle(SprezzoTheme.ink)
                }
            }
            .onDisappear {
                scanner.cancelScan()
            }
        }
        .tint(SprezzoTheme.brass)
    }

    private var privacyPromiseCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("100% локальный поиск на iPhone")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SprezzoTheme.ink)
            Text("Apple Vision ищет кадры в полный рост прямо на устройстве. В сеть попадут только фото, которые ты сам отметишь — уже без EXIF/GPS.")
                .font(.footnote)
                .foregroundStyle(SprezzoTheme.inkMuted)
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

    private var controlsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                ForEach(ArchiveRangePreset.allCases) { preset in
                    let isSelected = preset == selectedRange
                    Button {
                        selectedRange = preset
                    } label: {
                        Text(preset.labelRu)
                            .font(.footnote.weight(.medium))
                            .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            .foregroundStyle(isSelected ? SprezzoTheme.surface : SprezzoTheme.ink)
                            .background(isSelected ? SprezzoTheme.ink : SprezzoTheme.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                    .stroke(isSelected ? SprezzoTheme.ink : SprezzoTheme.rule, lineWidth: 1)
                            )
                            .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                    }
                    .buttonStyle(.plain)
                    .disabled(scanner.progress.isScanning || isImporting)
                }
            }

            Toggle(isOn: $blurFacesBeforeUpload) {
                Text("Скрывать лицо до отправки")
                    .font(.subheadline)
                    .foregroundStyle(SprezzoTheme.ink)
            }
            .tint(SprezzoTheme.brass)
            .frame(minHeight: SprezzoTheme.minTouchTarget)
            .padding(.horizontal, 14)
            .background(SprezzoTheme.surface)
            .overlay(
                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                    .stroke(SprezzoTheme.rule, lineWidth: 1)
            )
            .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

            Button {
                if scanner.progress.isScanning {
                    scanner.cancelScan()
                } else {
                    selectedIds.removeAll()
                    importStatuses.removeAll()
                    importSummaryMessage = nil
                    scanner.scan(range: selectedRange)
                }
            } label: {
                Text(scanner.progress.isScanning ? "Остановить поиск" : "Найти образы в Фото")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
            }
            .buttonStyle(.borderedProminent)
            .tint(scanner.progress.isScanning ? SprezzoTheme.inkMuted : SprezzoTheme.ink)
            .disabled(isImporting)
        }
    }

    private var progressBanner: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(scanner.progress.isScanning ? "Ищу образы в архиве…" : "Поиск завершён")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(SprezzoTheme.ink)
                Spacer()
                Text("\(scanner.progress.scannedCount)/\(scanner.progress.totalCount) · найдено \(scanner.progress.foundCount)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(SprezzoTheme.inkMuted)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Rectangle()
                        .fill(SprezzoTheme.rule)
                        .frame(height: 2)
                    Rectangle()
                        .fill(SprezzoTheme.brass)
                        .frame(width: geo.size.width * scanner.progress.fraction, height: 2)
                }
            }
            .frame(height: 2)
        }
        .padding(12)
        .background(SprezzoTheme.surface)
        .overlay(
            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                .stroke(SprezzoTheme.rule, lineWidth: 1)
        )
    }

    private var emptyStateCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            if scanner.authorizationStatus == .denied || scanner.authorizationStatus == .restricted {
                Text("Нет доступа к библиотеке Фото")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SprezzoTheme.ink)
                Text("Разреши доступ хотя бы к выбранным фото в Настройках iPhone → Sprezzo → Фото.")
                    .font(.footnote)
                    .foregroundStyle(SprezzoTheme.inkMuted)
            } else if scanner.progress.totalCount > 0 {
                Text("Образы в полный рост за этот период не найдены")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SprezzoTheme.ink)
                Text("Попробуй увеличить период до 6 мес или 1 года — или сними свежий кадр во вкладке «Снять».")
                    .font(.footnote)
                    .foregroundStyle(SprezzoTheme.inkMuted)
            } else {
                Text("Наполни шкаф за 30 секунд")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SprezzoTheme.ink)
                Text("Выбери период выше и нажми «Найти образы в Фото». Серии похожих кадров автоматически схлопнутся в лучший снимок.")
                    .font(.footnote)
                    .foregroundStyle(SprezzoTheme.inkMuted)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SprezzoTheme.surface)
        .overlay(
            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                .stroke(SprezzoTheme.rule, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
    }

    private var candidatesGrid: some View {
        LazyVGrid(columns: columns, spacing: 12) {
            ForEach(scanner.candidates) { candidate in
                let isSelected = selectedIds.contains(candidate.id)
                let itemStatus = importStatuses[candidate.id]
                Button {
                    guard !isImporting else { return }
                    if isSelected {
                        selectedIds.remove(candidate.id)
                    } else if selectedIds.count < 5 {
                        selectedIds.insert(candidate.id)
                    }
                } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        ZStack(alignment: .topTrailing) {
                            if let thumb = scanner.thumbnails[candidate.id] {
                                Image(uiImage: thumb)
                                    .resizable()
                                    .scaledToFill()
                                    .frame(height: 196)
                                    .frame(maxWidth: .infinity)
                                    .clipped()
                            } else {
                                Rectangle()
                                    .fill(SprezzoTheme.paperBackground)
                                    .frame(height: 196)
                            }

                            Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                                .font(.title3)
                                .foregroundStyle(isSelected ? SprezzoTheme.brass : SprezzoTheme.surface)
                                .frame(width: SprezzoTheme.minTouchTarget, height: SprezzoTheme.minTouchTarget)
                        }

                        VStack(alignment: .leading, spacing: 3) {
                            Text(candidate.capturedDateString ?? "Без даты")
                                .font(.caption.weight(.semibold).monospacedDigit())
                                .foregroundStyle(SprezzoTheme.ink)
                            Text(statusLabel(for: itemStatus) ?? candidate.framing.labelRu)
                                .font(.caption2)
                                .foregroundStyle(itemStatus == nil ? SprezzoTheme.inkMuted : SprezzoTheme.brass)
                        }
                        .padding(.horizontal, 10)
                        .padding(.bottom, 10)
                    }
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(isSelected ? SprezzoTheme.brass : SprezzoTheme.rule, lineWidth: isSelected ? 1.5 : 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var bottomImportBar: some View {
        VStack(spacing: 8) {
            Divider().overlay(SprezzoTheme.rule)
            Button {
                Task { await importSelectedCandidates() }
            } label: {
                Text(isImporting ? "Разбираю выбранные…" : "Разобрать выбранные (\(selectedIds.count) из макс. 5)")
                    .font(.subheadline.weight(.semibold).monospacedDigit())
                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
            }
            .buttonStyle(.borderedProminent)
            .tint(SprezzoTheme.ink)
            .disabled(isImporting)
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
        }
        .background(SprezzoTheme.surface)
    }

    private func statusLabel(for status: ArchiveImportItemStatus?) -> String? {
        switch status {
        case .none: return nil
        case .queued: return "В очереди"
        case .uploading: return "Анализ…"
        case .imported(let score):
            if let score { return "Готово · \(score)/10" }
            return "Готово"
        case .dedupHit: return "Уже в шкафу ($0)"
        case .rateLimited: return "Часовой лимит"
        case .failed: return "Не удалось"
        }
    }

    private func importSelectedCandidates() async {
        guard !isImporting else { return }
        isImporting = true
        importSummaryMessage = nil

        let chosen = scanner.candidates.filter { selectedIds.contains($0.id) }
        for item in chosen {
            importStatuses[item.id] = .queued
        }

        var importedLooks: [LookItem] = []
        var rateLimited = false

        for candidate in chosen {
            if rateLimited {
                importStatuses[candidate.id] = .rateLimited
                continue
            }
            importStatuses[candidate.id] = .uploading

            guard let rawImage = await scanner.loadFullImageForUpload(assetId: candidate.id),
                  let processed = ImagePrivacyProcessor.prepareForUpload(
                      image: rawImage,
                      blurFaces: blurFacesBeforeUpload
                  )
            else {
                importStatuses[candidate.id] = .failed
                continue
            }

            do {
                let res = try await apiClient.analyzeLook(
                    jpegData: processed.jpegData,
                    occasion: "",
                    beforeLookId: nil,
                    importMode: .archive,
                    capturedDate: candidate.capturedDateString,
                    width: processed.width,
                    height: processed.height
                )
                importedLooks.append(res.look)
                importStatuses[candidate.id] = res.dedupHit ? .dedupHit : .imported(score: res.look.score)
                if let remaining = res.remainingHourlyQuota, remaining == 0 {
                    rateLimited = true
                }
            } catch let apiErr as SprezzoAPIError {
                if case .serverError(let code, _) = apiErr, code == 429 {
                    importStatuses[candidate.id] = .rateLimited
                    rateLimited = true
                } else {
                    importStatuses[candidate.id] = .failed
                }
            } catch {
                importStatuses[candidate.id] = .failed
            }
        }

        isImporting = false
        if !importedLooks.isEmpty {
            onImportFinished(importedLooks)
            importSummaryMessage = "Импортировано образов: \(importedLooks.count). Вещи уже добавлены во вкладку «Шкаф»."
            selectedIds.removeAll()
        } else if rateLimited {
            importSummaryMessage = "Достигнут часовой лимит разборов — остальные фото можно импортировать через час."
        }
    }
}
#else
struct ArchiveScanView: View {
    let apiClient: SprezzoAPIClient
    let onImportFinished: ([LookItem]) -> Void

    var body: some View {
        Text("Поиск по библиотеке Фото доступен на iPhone (iOS 17+).")
            .padding(16)
    }
}
#endif
