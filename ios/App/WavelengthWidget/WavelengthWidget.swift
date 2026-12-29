import SwiftUI
import WidgetKit

private enum WavelengthWidgetConstants {
    static let appGroupIdentifier = "group.com.bocametrics.wavelength"
    static let snapshotFilename = "widget-snapshot-v1.json"
    static let maximumSnapshotBytes = 64 * 1024
    static let retryInterval: TimeInterval = 15 * 60
}

private struct SnapshotProgress: Decodable, Equatable {
    let completed: Int
    let total: Int
}

private struct SnapshotNextWave: Decodable, Equatable {
    let state: String
    let eyebrow: String
    let habitId: String
    let icon: String
    let title: String
    let targetLabel: String
    let detail: String
    let action: String
    let freshUntil: Date
    let retainUntil: String?

    private enum CodingKeys: String, CodingKey {
        case state
        case eyebrow
        case habitId
        case icon
        case title
        case targetLabel
        case detail
        case action
        case freshUntil
        case retainUntil
    }

    var withoutCurrentContext: Self {
        Self(state: state, eyebrow: "Last suggested", habitId: habitId, icon: icon,
             title: title, targetLabel: targetLabel, detail: "", action: action,
             freshUntil: freshUntil, retainUntil: retainUntil)
    }

    func habitURL(dayKey: String, cutoff: Date) -> URL? {
        guard action == "View habit", !habitId.isEmpty else { return nil }
        let deadline = eyebrow == "Last suggested" ? retainUntil.flatMap { SnapshotReader.parseDate($0) } : freshUntil
        guard let deadline else { return nil }
        var components = URLComponents()
        components.scheme = "favorable"
        components.host = "widget"
        components.path = "/habit"
        components.queryItems = [URLQueryItem(name: "id", value: habitId),
                                 URLQueryItem(name: "day", value: dayKey),
                                 URLQueryItem(name: "expires", value: String(Int64(min(deadline, cutoff).timeIntervalSince1970.rounded(.down))))]
        return components.url
    }
}

private struct SnapshotHabit: Decodable {
    let id: String
    let complete: Bool
}

// Precomputed progress-only entry for the NEXT local calendar day. It carries no
// suggestion and no habit rows: WidgetKit cannot execute JavaScript, so Favorable
// writes the rollover counts ahead of midnight instead of assuming background
// execution. Invalid entries fail closed to the quiet midnight fallback.
private struct SnapshotOvernightProgress: Decodable, Equatable {
    let dayKey: String
    let progress: SnapshotProgress
    let expiresAt: Date
}

private struct WidgetSnapshot: Decodable {
    let schemaVersion: Int
    let revision: Int64
    let generatedAt: Date
    let dayKey: String
    let timeZone: String?
    let expiresAt: Date
    let nextRefreshAt: Date
    let progress: SnapshotProgress
    let nextWave: SnapshotNextWave
    let habits: [SnapshotHabit]?
    let nextDay: SnapshotOvernightProgress?

    private enum CodingKeys: String, CodingKey {
        case schemaVersion
        case revision
        case generatedAt
        case dayKey
        case timeZone
        case expiresAt
        case nextRefreshAt
        case progress
        case nextWave
        case habits
        case nextDay
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = try values.decode(Int.self, forKey: .schemaVersion)
        revision = try values.decode(Int64.self, forKey: .revision)
        generatedAt = try values.decode(Date.self, forKey: .generatedAt)
        dayKey = try values.decode(String.self, forKey: .dayKey)
        timeZone = try values.decodeIfPresent(String.self, forKey: .timeZone)
        expiresAt = try values.decode(Date.self, forKey: .expiresAt)
        nextRefreshAt = try values.decode(Date.self, forKey: .nextRefreshAt)
        progress = try values.decode(SnapshotProgress.self, forKey: .progress)
        nextWave = try values.decode(SnapshotNextWave.self, forKey: .nextWave)
        habits = try values.decodeIfPresent([SnapshotHabit].self, forKey: .habits)
        // Malformed optional look-ahead must not erase independently valid current counts.
        nextDay = try? values.decode(SnapshotOvernightProgress.self, forKey: .nextDay)
    }

    private var openHabit: Bool? {
        habits.map { rows in
            let matches = rows.filter { $0.id == nextWave.habitId }
            return matches.count == 1 && matches.first?.complete == false
        }
    }

    var retainUntil: Date? {
        guard openHabit == true,
              let value = nextWave.retainUntil,
              let date = SnapshotReader.parseDate(value),
              date > nextWave.freshUntil, date <= expiresAt else { return nil }
        return date
    }

    var publishingZone: TimeZone? { timeZone.flatMap(TimeZone.init(identifier:)) }

    // Admit only the next full local day, with matching boundaries on the device.
    func validatedOvernight(in deviceZone: TimeZone) -> SnapshotOvernightProgress? {
        guard let next = nextDay, let publishingZone,
              let publishedDay = SnapshotReader.localDay(containing: expiresAt, in: publishingZone),
              let deviceDay = SnapshotReader.localDay(containing: expiresAt, in: deviceZone),
              publishedDay == deviceDay, publishedDay.start == expiresAt,
              publishedDay.end == next.expiresAt,
              SnapshotReader.localDay(containing: generatedAt, in: publishingZone)?.end == expiresAt,
              next.dayKey == SnapshotReader.dayKey(for: expiresAt, in: publishingZone),
              next.dayKey == SnapshotReader.dayKey(for: expiresAt, in: deviceZone),
              next.progress.completed >= 0,
              next.progress.completed <= next.progress.total else { return nil }
        return next
    }

    func recommendation(at now: Date) -> SnapshotNextWave? {
        guard !nextWave.habitId.isEmpty, !nextWave.title.isEmpty,
              openHabit != false, now < expiresAt else { return nil }
        if nextWave.freshUntil > now { return nextWave }
        if let retainUntil, now < retainUntil { return nextWave.withoutCurrentContext }
        return nil
    }
}

private enum SnapshotReader {
    static let maximumSnapshotBytes = WavelengthWidgetConstants.maximumSnapshotBytes

    static func load(now: Date = Date(), deviceTimeZone: TimeZone? = nil) -> WidgetSnapshot? {
        guard let containerURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: WavelengthWidgetConstants.appGroupIdentifier
        ) else {
            return nil
        }

        let snapshotURL = containerURL.appendingPathComponent(
            WavelengthWidgetConstants.snapshotFilename,
            isDirectory: false
        )

        guard let attributes = try? FileManager.default.attributesOfItem(atPath: snapshotURL.path),
              let fileSize = attributes[.size] as? NSNumber,
              fileSize.intValue <= maximumSnapshotBytes,
              let data = try? Data(contentsOf: snapshotURL, options: [.mappedIfSafe]) else {
            return nil
        }
        return decode(data, now: now, deviceTimeZone: deviceTimeZone)
    }

    static func decode(_ data: Data, now: Date, deviceTimeZone: TimeZone? = nil) -> WidgetSnapshot? {
        guard data.count <= maximumSnapshotBytes,
              let snapshot = try? decoder.decode(WidgetSnapshot.self, from: data),
              snapshot.schemaVersion == 1 else {
            return nil
        }

        let expectedRevision = Int64((snapshot.generatedAt.timeIntervalSince1970 * 1000).rounded())
        guard snapshot.generatedAt <= now,
              snapshot.revision == expectedRevision,
              snapshot.nextRefreshAt <= snapshot.expiresAt,
              snapshot.nextWave.freshUntil >= snapshot.nextRefreshAt,
              snapshot.nextWave.freshUntil <= snapshot.expiresAt else {
            return nil
        }

        let progress = snapshot.progress
        guard progress.completed >= 0,
              progress.completed <= progress.total else {
            return nil
        }

        let publishingZone = snapshot.publishingZone ?? deviceTimeZone ?? .current
        let timeZone = deviceTimeZone ?? publishingZone
        let localDayKey = dayKey(for: now, in: timeZone)
        if snapshot.expiresAt > now {
            guard snapshot.dayKey == localDayKey,
                  snapshot.dayKey == dayKey(for: now, in: publishingZone) else { return nil }
            return snapshot
        }
        guard let next = snapshot.validatedOvernight(in: timeZone),
              next.dayKey == localDayKey, now < next.expiresAt else { return nil }
        return snapshot
    }

    private static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let value = try container.decode(String.self)
            if let date = parseDate(value) {
                return date
            }
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Expected an ISO 8601 date"
            )
        }
        return decoder
    }()

    static func parseDate(_ value: String) -> Date? {
        fractionalDateFormatter.date(from: value) ?? dateFormatter.date(from: value)
    }

    private static let fractionalDateFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    private static let dateFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }()

    static func localDay(containing date: Date, in timeZone: TimeZone) -> DateInterval? {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar.dateInterval(of: .day, for: date)
    }

    static func dayKey(for date: Date, in timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }
}

private struct WavelengthEntry: TimelineEntry {
    let date: Date
    let progress: SnapshotProgress?
    let nextWave: SnapshotNextWave?
    var habitURL: URL? = nil
}

private struct WavelengthProvider: TimelineProvider {
    func placeholder(in context: Context) -> WavelengthEntry {
        WavelengthEntry(date: Date(), progress: nil, nextWave: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (WavelengthEntry) -> Void) {
        completion(deviceTimeline(at: Date(), family: context.family).entries[0])
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WavelengthEntry>) -> Void) {
        completion(deviceTimeline(at: Date(), family: context.family))
    }

    private func deviceTimeline(at now: Date, family: WidgetFamily) -> Timeline<WavelengthEntry> {
        let timeZone = TimeZone.current
        return timeline(for: SnapshotReader.load(now: now, deviceTimeZone: timeZone),
                        now: now, family: family, deviceTimeZone: timeZone)
    }

    func timeline(for snapshot: WidgetSnapshot?, now: Date, family: WidgetFamily, deviceTimeZone: TimeZone? = nil) -> Timeline<WavelengthEntry> {
        func unavailable() -> Timeline<WavelengthEntry> {
            let unavailableEntry = WavelengthEntry(date: now, progress: nil, nextWave: nil)
            return Timeline(
                entries: [unavailableEntry],
                policy: .after(now.addingTimeInterval(WavelengthWidgetConstants.retryInterval))
            )
        }
        guard let snapshot else { return unavailable() }
        let timeZone = deviceTimeZone ?? snapshot.publishingZone ?? .current
        let overnight = snapshot.validatedOvernight(in: timeZone)
        if now >= snapshot.expiresAt {
            guard let overnight, now < overnight.expiresAt else { return unavailable() }
            return Timeline(entries: [
                WavelengthEntry(date: now, progress: overnight.progress, nextWave: nil),
                WavelengthEntry(date: overnight.expiresAt, progress: nil, nextWave: nil),
            ], policy: .after(overnight.expiresAt))
        }
        let localExpiry = min(snapshot.expiresAt,
                              SnapshotReader.localDay(containing: now, in: timeZone)?.end ?? snapshot.expiresAt)

        let currentNextWave = family == .systemMedium && SnapshotReader.dayKey(for: now, in: timeZone) == snapshot.dayKey
            ? snapshot.recommendation(at: now) : nil
        let currentEntry = WavelengthEntry(
            date: now,
            progress: snapshot.progress,
            nextWave: currentNextWave,
            habitURL: currentNextWave?.habitURL(dayKey: snapshot.dayKey, cutoff: localExpiry)
        )

        var entries: [WavelengthEntry] = [currentEntry]
        let recommendationDates = [snapshot.nextWave.freshUntil, snapshot.retainUntil].compactMap { $0 }
        let recommendationEntries: [WavelengthEntry] = currentNextWave == nil ? [] : recommendationDates
            .filter { $0 > now && $0 < localExpiry }
            .map { date in
                let suggestion = snapshot.recommendation(at: date)
                return WavelengthEntry(date: date, progress: snapshot.progress, nextWave: suggestion,
                    habitURL: suggestion?.habitURL(dayKey: snapshot.dayKey, cutoff: localExpiry))
            }
        entries.append(contentsOf: recommendationEntries)
        // Never extend current progress past a destination's earlier midnight.
        // An eligible rollover has progress only, and ends at its own midnight.
        let rollover = localExpiry == snapshot.expiresAt ? overnight : nil
        entries.append(WavelengthEntry(date: localExpiry, progress: rollover?.progress, nextWave: nil))
        let refreshDate = ([snapshot.nextRefreshAt, localExpiry] + recommendationDates)
            .filter { $0 > now }.min() ?? localExpiry
        if let rollover {
            entries.append(WavelengthEntry(date: rollover.expiresAt, progress: nil, nextWave: nil))
        }
        return Timeline(entries: entries, policy: .after(refreshDate))
    }
}

private struct WavelengthWidgetView: View {
    @Environment(\.widgetRenderingMode) private var renderingMode
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.widgetFamily) private var widgetFamily
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title3) private var recommendationTitleSize: CGFloat = 19

    let entry: WavelengthEntry

    var body: some View {
        Group {
            switch widgetFamily {
            case .systemMedium:
                mediumWidgetView
            case .systemSmall:
                smallWidgetView
            default:
                smallWidgetView
            }
        }
        .containerBackground(for: .widget) {
            backgroundColor
        }
    }

    @ViewBuilder
    private var smallWidgetView: some View {
        if let progress = entry.progress {
            progressView(progress)
                .privacySensitive()
        } else {
            unavailableView
        }
    }

    @ViewBuilder
    private var mediumWidgetView: some View {
        if let nextWave = entry.nextWave {
            GeometryReader { geometry in
                HStack(spacing: 10) {
                    smallWidgetView
                        .frame(width: geometry.size.width * 0.37)

                    Divider()
                        .padding(.vertical, 6)
                        .accessibilityHidden(true)

                    nextWaveView(nextWave)
                        .privacySensitive()
                }
                // Keep all rows on screen at the largest accessibility sizes in this fixed-height split.
                // The shared progress view still chooses its accessibility layout from the system size.
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            }
            .widgetURL(entry.habitURL)
        } else {
            smallWidgetView
        }
    }

    private func widgetSectionHeader(_ title: String, alignment: Alignment) -> some View {
        Text(title)
            .font(.caption2.weight(.semibold))
            .tracking(0.7)
            .frame(maxWidth: .infinity, alignment: alignment)
            .foregroundStyle(accentColor)
            .widgetAccentable()
    }

    private func nextWaveView(_ nextWave: SnapshotNextWave) -> some View {
        let eyebrow = dynamicTypeSize.isAccessibilitySize && nextWave.eyebrow == "Your next small win" ? "Next Up" : nextWave.eyebrow
        let title = Text(nextWave.title)
            .font(.system(size: min(recommendationTitleSize, 32), weight: .semibold))
            .foregroundStyle(.primary)
            .lineLimit(1)
            .truncationMode(.tail)
            .accessibilityLabel(Text(nextWave.title))

        return VStack(alignment: .leading, spacing: 4) {
            Text(eyebrow)
                .font(.caption2.weight(.semibold))
                .textCase(.uppercase)
                .tracking(0.45)
                .foregroundStyle(accentColor)
                .widgetAccentable()
                .lineLimit(1)
                .truncationMode(.tail)
                .accessibilityLabel(Text(nextWave.eyebrow))

            ViewThatFits(in: .horizontal) {
                if !dynamicTypeSize.isAccessibilitySize, !nextWave.icon.isEmpty {
                    HStack(spacing: 4) {
                        Text(nextWave.icon)
                            .font(.system(size: 13))
                            .frame(width: 18, height: 18)
                            .background(
                                accentColor.opacity(0.12),
                                in: RoundedRectangle(cornerRadius: 6, style: .continuous)
                            )
                            .widgetAccentable()
                            .accessibilityHidden(true)
                        title
                    }
                }
                title
            }
            if !nextWave.targetLabel.isEmpty {
                Text(nextWave.targetLabel)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            if nextWave.action == "View habit" {
                // The whole recommendation widget shares the same habit destination.
                Text(nextWave.action)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(accentColor)
                    .lineLimit(1)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(accentColor.opacity(0.12), in: Capsule())
                    .widgetAccentable()
                    .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .multilineTextAlignment(.leading)
        .accessibilityElement(children: .combine)
    }

    private func progressView(_ progress: SnapshotProgress) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            widgetSectionHeader("TODAY’S HABITS", alignment: .center)

            Spacer(minLength: 0)

            if dynamicTypeSize.isAccessibilitySize {
                accessibilityProgressContent(progress)
            } else {
                ZStack {
                    Circle()
                        .stroke(.secondary.opacity(0.22), lineWidth: 9)
                    Circle()
                        .trim(from: 0, to: progressFraction(progress))
                        .stroke(
                            accentColor,
                            style: StrokeStyle(lineWidth: 9, lineCap: .round)
                        )
                        .rotationEffect(.degrees(-90))
                        .widgetAccentable()

                    VStack(spacing: 0) {
                        Text("\(progress.completed)/\(progress.total)")
                            .font(.title3.weight(.bold).monospacedDigit())
                            .foregroundStyle(.primary)
                            .minimumScaleFactor(0.75)
                        Text("COMPLETED")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Today's progress")
                .accessibilityValue(accessibilityProgressValue(progress))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    private func accessibilityProgressContent(_ progress: SnapshotProgress) -> some View {
        VStack(spacing: 4) {
            Text("\(progress.completed)/\(progress.total)")
                .font(.title3.weight(.bold).monospacedDigit())
                .foregroundStyle(.primary)
                .minimumScaleFactor(0.75)
            Text("COMPLETED")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.secondary)
            ProgressView(value: progressFraction(progress))
                .progressViewStyle(.linear)
                .tint(accentColor)
                .widgetAccentable()
                .frame(height: 9)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, alignment: .center)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Today's progress")
        .accessibilityValue(accessibilityProgressValue(progress))
    }

    private var unavailableView: some View {
        VStack(alignment: .leading, spacing: 6) {
            widgetSectionHeader("TODAY’S HABITS", alignment: .center)

            Text("Progress unavailable")
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .accessibilityElement(children: .combine)
    }

    private var accentColor: Color {
        switch renderingMode {
        case .fullColor:
            return widgetPaletteColor(day: 0x14724F, night: 0x9EE3B9)
        case .accented:
            return .accentColor
        case .vibrant:
            return .primary
        default:
            return .accentColor
        }
    }

    private var backgroundColor: Color {
        switch renderingMode {
        case .fullColor:
            return widgetPaletteColor(day: 0xFFFFFF, night: 0x111C17)
        case .accented:
            return Color(.systemBackground)
        case .vibrant:
            return .clear
        default:
            return Color(.systemBackground)
        }
    }

    private func widgetPaletteColor(day: UInt32, night: UInt32) -> Color {
        let rgb = colorScheme == .dark ? night : day
        return Color(.sRGB,
                     red: Double((rgb >> 16) & 0xFF) / 255,
                     green: Double((rgb >> 8) & 0xFF) / 255,
                     blue: Double(rgb & 0xFF) / 255,
                     opacity: 1)
    }

    private func progressFraction(_ progress: SnapshotProgress) -> CGFloat {
        guard progress.total > 0 else { return 0 }
        return CGFloat(progress.completed) / CGFloat(progress.total)
    }

    private func accessibilityProgressValue(_ progress: SnapshotProgress) -> String {
        let habitWord = progress.total == 1 ? "habit" : "habits"
        return "\(progress.completed) of \(progress.total) \(habitWord) completed today"
    }
}

@main
struct WavelengthWidget: Widget {
    static let kind = "WavelengthWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: WavelengthProvider()) { entry in
            WavelengthWidgetView(entry: entry)
        }
        .configurationDisplayName("Favorable")
        .description("See today’s habit progress or current Next Up suggestion at a glance.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
