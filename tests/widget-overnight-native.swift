// Generate main.swift with node tests/widget-overnight-regression.mjs <output-main.swift>.
// Compile with xcrun --sdk iphonesimulator swiftc -target arm64-apple-ios17.0-simulator
//   -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" main.swift -o probe.
// Run via simctl --set <owned-device-set> spawn -s <shutdown-uuid> <probe> <scratch-output-dir>,
// or compile the logic-only slice for macOS with the exact host script.
// Only the App Group, Capacitor call/reload boundaries, and widget-family environment
// are adapted. WidgetKit scheduling and Home Screen rendering are not emulated.
// Overnight candidate: the reader must decode the publisher's optional progress-only
// next-day entry, validate it date- and zone-bound, place it on the midnight timeline
// without any suggestion, fail closed on invalid entries, and keep legacy payloads on
// the existing quiet-midnight fallback.
import UIKit

private var probeContainer: URL? = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
private var probeReloads = 0
final class CAPPluginCall {
    let options: Any
    var rejected: String?
    var resolved: [String: Int]?
    init(_ value: Any) { options = value }
    func getInt(_ key: String) -> Int? { (options as? [String: Any])?[key] as? Int }
    func reject(_ message: String, _ code: String, _ error: Error? = nil) { rejected = code }
    func resolve(_ value: [String: Int]) { resolved = value }
}

private func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    guard condition() else { print("FAIL \(message)"); fflush(nil); exit(1) }
}

private func write(_ payload: [String: Any]) throws -> Data {
    let call = CAPPluginCall(payload)
    let priorReloads = probeReloads
    WidgetSnapshotPlugin().publish(call)
    let bytes = try Data(contentsOf: snapshotURL)
    expect(call.rejected == nil && call.resolved?["bytesWritten"] == bytes.count && probeReloads == priorReloads + 1,
           "actual writer must store bytes, resolve and request reload")
    return bytes
}

private func timeline(_ time: Date, _ family: WidgetFamily, _ zone: TimeZone) -> Timeline<WavelengthEntry> {
    WavelengthProvider().timeline(for: SnapshotReader.load(now: time, deviceTimeZone: zone),
                                  now: time, family: family, deviceTimeZone: zone)
}

private func render(_ entry: WavelengthEntry, _ family: WidgetFamily, _ key: String,
                    dark: Bool = false, type: DynamicTypeSize = .large) throws -> Data {
    try MainActor.assumeIsolated { try renderOnMain(entry, family, key, dark, type) }
}

@MainActor private func renderOnMain(_ entry: WavelengthEntry, _ family: WidgetFamily, _ key: String,
                                     _ dark: Bool, _ type: DynamicTypeSize) throws -> Data {
    let points: CGFloat = family == .systemSmall ? 158 : 338
    let view = WavelengthWidgetView(widgetFamily: family, entry: entry)
        .padding(16).frame(width: points, height: 158)
        .environment(\.widgetRenderingMode, .fullColor)
        .environment(\.colorScheme, dark ? .dark : .light)
        .environment(\.dynamicTypeSize, type)
        .background(dark ? Color(red: 17/255, green: 28/255, blue: 23/255) : Color.white)
    let renderer = ImageRenderer(content: view)
    renderer.scale = 3
    guard let image = renderer.uiImage, let bitmap = image.cgImage, let png = image.pngData(), !png.isEmpty else {
        throw CocoaError(.fileWriteUnknown)
    }
    expect(bitmap.width == Int(points * 3) && bitmap.height == 474, "unexpected fixture geometry")
    try png.write(to: probeContainer!.appendingPathComponent("\(key).png"), options: .withoutOverwriting)
    return png
}

private let snapshotURL = probeContainer!.appendingPathComponent(WavelengthWidgetConstants.snapshotFilename)
private let cases = try JSONSerialization.jsonObject(with: Data(widgetFixtures.utf8)) as! [[String: Any]]
for item in cases {
    let label = item["label"] as! String
    let midnight = SnapshotReader.parseDate(item["midnight"] as! String)!
    let after = midnight.addingTimeInterval(5 * 3600)
    let prior = item["prior"] as! [String: Any]
    let fresh = item["fresh"] as! [String: Any]
    let zone = TimeZone(identifier: item["zone"] as! String)!
    let overnight = item["overnight"] as! [String: Any]
    let overnightProgress = overnight["progress"] as! [String: Any]
    let expectedOvernight = SnapshotProgress(completed: overnightProgress["completed"] as! Int,
                                             total: overnightProgress["total"] as! Int)
    let overnightExpiry = SnapshotReader.parseDate(overnight["expiresAt"] as! String)!
    let written = try write(prior)
    let now = midnight.addingTimeInterval(-1)
    for family in [WidgetFamily.systemSmall, .systemMedium] {
        let scheduled = timeline(now, family, zone)
        expect(scheduled.entries.first?.progress == SnapshotProgress(completed: 1, total: 2), "\(label) \(family): real counts before midnight")
        expect((scheduled.entries.first?.nextWave != nil) == (family == .systemMedium), "\(label) \(family): current recommendation stays medium-only")
        let midnightEntry = scheduled.entries.last { $0.date == midnight }
        expect(midnightEntry != nil, "\(label) \(family): timeline must contain the local midnight boundary entry")
        expect(midnightEntry?.progress == expectedOvernight,
               "\(label) \(family): precomputed midnight entry must carry tomorrow's progress-only counts (got \(String(describing: midnightEntry?.progress)), expected \(expectedOvernight))")
        expect(midnightEntry?.nextWave == nil,
               "\(label) \(family): midnight rollover must never carry yesterday's suggestion forward")
        expect(scheduled.entries.count >= 2, "\(label) \(family): timeline must contain the current and midnight entries")
        let dayAfterEntry = scheduled.entries.last!
        expect(dayAfterEntry.date == overnightExpiry && dayAfterEntry.progress == nil && dayAfterEntry.nextWave == nil,
               "\(label) \(family): the day after the overnight entry must end stale and quiet")
        for time in [midnight, midnight.addingTimeInterval(1), after, overnightExpiry.addingTimeInterval(-1)] {
            let overnightRead = timeline(time, family, zone)
            expect(overnightRead.entries.first?.progress == expectedOvernight && overnightRead.entries.first?.nextWave == nil,
                   "\(label) \(family): a provider reload after midnight must keep the valid precomputed counts without a new write; got \(String(describing: overnightRead.entries.first?.progress))")
            expect(overnightRead.entries.last?.date == overnightExpiry && overnightRead.entries.last?.progress == nil && overnightRead.entries.last?.nextWave == nil,
                   "\(label) \(family): a reloaded timeline must still clear at the second midnight")
        }
        let expired = timeline(overnightExpiry, family, zone)
        expect(expired.entries.count == 1 && expired.entries[0].progress == nil && expired.entries[0].nextWave == nil,
               "\(label) \(family): no numbers or suggestion after the verified look-ahead ends")
        expect(expired.policy == .after(overnightExpiry.addingTimeInterval(900)), "\(label) \(family): retain retry policy when unavailable")
    }
    let overnightBytes = try Data(contentsOf: snapshotURL)
    expect(overnightBytes == written, "overnight reads must not change prior-day bytes")
    // Fail-closed negatives: an invalid or missing overnight entry must keep today's
    // real progress and fall back to the quiet midnight entry, never invent counts.
    var wrongDay = prior
    wrongDay["nextDay"] = ["dayKey": "2099-01-01",
                           "progress": ["completed": 5, "total": 9],
                           "expiresAt": overnight["expiresAt"] as! String]
    _ = try write(wrongDay)
    let wrongDayTimeline = timeline(now, .systemMedium, zone)
    expect(wrongDayTimeline.entries.first?.progress == SnapshotProgress(completed: 1, total: 2),
           "\(label): an invalid overnight entry must not invalidate today's real progress")
    expect(wrongDayTimeline.entries.last?.progress == nil && wrongDayTimeline.entries.last?.nextWave == nil,
           "\(label): a wrong-day overnight entry must fail closed to the quiet midnight fallback")
    var invertedCounts = prior
    invertedCounts["nextDay"] = ["dayKey": overnight["dayKey"] as! String,
                                 "progress": ["completed": 9, "total": 5],
                                 "expiresAt": overnight["expiresAt"] as! String]
    _ = try write(invertedCounts)
    expect(timeline(now, .systemMedium, zone).entries.last?.progress == nil,
           "\(label): an impossible overnight progress pair must fail closed")
    for invalidDay in [wrongDay["nextDay"]!, invertedCounts["nextDay"]!,
                       ["dayKey": overnight["dayKey"]!, "progress": overnightProgress, "expiresAt": "invalid"],
                       ["dayKey": overnight["dayKey"]!, "progress": overnightProgress,
                        "expiresAt": ISO8601DateFormatter().string(from: overnightExpiry.addingTimeInterval(3600))]] {
        var bad = prior
        bad["nextDay"] = invalidDay
        _ = try write(bad)
        expect(timeline(now, .systemMedium, zone).entries.first?.progress == SnapshotProgress(completed: 1, total: 2),
               "\(label): invalid optional overnight data cannot erase valid current-day counts")
        expect(timeline(after, .systemMedium, zone).entries.first?.progress == nil,
               "\(label): invalid optional overnight data cannot show after midnight")
    }
    _ = try write(prior)
    let shifted = TimeZone(secondsFromGMT: zone.secondsFromGMT(for: midnight) + 3600)!
    expect(timeline(after, .systemMedium, shifted).entries.first?.progress == nil,
           "\(label): travel on the same date must not reuse a local-day forecast with different midnight boundaries")
    var legacy = prior
    legacy.removeValue(forKey: "nextDay")
    _ = try write(legacy)
    for family in [WidgetFamily.systemSmall, .systemMedium] {
        expect(timeline(after, family, zone).entries.first?.progress == nil,
               "\(label): legacy payload must not show yesterday after a provider reload")
    }
    let legacyTimeline = timeline(now, .systemMedium, zone)
    expect(legacyTimeline.entries.first?.progress == SnapshotProgress(completed: 1, total: 2),
           "\(label): existing payloads keep their current-day progress")
    expect(legacyTimeline.entries.last?.progress == nil && legacyTimeline.entries.last?.nextWave == nil,
           "\(label): payloads without an overnight entry keep the quiet midnight fallback")
    _ = try write(prior)
    // Extend the otherwise-valid bytes artificially to exercise the day guard independently of expiry.
    var wrongDaySnapshot = prior
    wrongDaySnapshot["expiresAt"] = fresh["expiresAt"]
    _ = try write(wrongDaySnapshot)
    expect(SnapshotReader.load(now: after, deviceTimeZone: zone) == nil, "\(label): day guard independently rejects yesterday")
    _ = try write(fresh)
    for family in [WidgetFamily.systemSmall, .systemMedium] {
        let entry = timeline(after, family, zone).entries[0]
        expect(entry.progress == SnapshotProgress(completed: 0, total: 2), "\(label) \(family): current writer's real zero is shown")
        expect((entry.nextWave != nil) == (family == .systemMedium), "\(label) \(family): current recommendation resumes only in medium")
    }
    print("PASS \(label): writer → file → reader → both timelines with the precomputed midnight entry, 00:00 and 05:00 without another write, then explicit fresh write")
}

let item = cases[0]
let zone = TimeZone(identifier: "America/New_York")!
let midnight = SnapshotReader.parseDate(item["midnight"] as! String)!
let after = midnight.addingTimeInterval(5 * 3600)
_ = try write(item["prior"] as! [String: Any])
let movedToUTC = TimeZone(secondsFromGMT: 0)!
let snapshotStillValidInNY = midnight.addingTimeInterval(-15 * 60)
for family in [WidgetFamily.systemSmall, .systemMedium] {
    let entry = timeline(snapshotStillValidInNY, family, movedToUTC).entries[0]
    expect(entry.progress == nil && entry.nextWave == nil, "travel across the date boundary must not show yesterday")
}
let movedToTonga = TimeZone(identifier: "Pacific/Tongatapu")!
let sameDay = SnapshotReader.parseDate("2026-11-01T23:15:00Z")!
let earlierMidnight = SnapshotReader.parseDate("2026-11-02T11:00:00Z")!
_ = try write(cases[2]["fresh"] as! [String: Any])
for family in [WidgetFamily.systemSmall, .systemMedium] {
    let scheduled = timeline(sameDay, family, movedToTonga)
    expect(scheduled.entries[0].progress == SnapshotProgress(completed: 0, total: 2), "same-day travel preserves actual progress")
    expect(scheduled.entries.last?.date == earlierMidnight && scheduled.entries.last?.progress == nil && scheduled.entries.last?.nextWave == nil,
           "earlier destination midnight caps progress and recommendation")
    let entry = timeline(earlierMidnight, family, movedToTonga).entries[0]
    expect(entry.progress == nil && entry.nextWave == nil, "destination midnight also clears on re-read")
}
print("PASS both families reject an old day after travel and take the earlier midnight on new timelines")
private var missing: [WidgetFamily: WavelengthEntry] = [:]
for (index, invalid) in [nil, Data("{malformed".utf8), Data(repeating: 65, count: 65_537)].enumerated() {
    if let invalid { try invalid.write(to: snapshotURL, options: .atomic) }
    else { try FileManager.default.removeItem(at: snapshotURL) }
    for family in [WidgetFamily.systemSmall, .systemMedium] {
        let entry = timeline(after, family, zone).entries[0]
        expect(entry.progress == nil && entry.nextWave == nil, "missing, malformed and oversized snapshots fail closed")
        if index == 0 { missing[family] = entry }
    }
}
print("PASS missing, malformed and oversized bytes fail closed")
_ = try write(item["prior"] as! [String: Any])
private let expiry = SnapshotReader.parseDate((item["overnight"] as! [String: Any])["expiresAt"] as! String)!
for family in [WidgetFamily.systemSmall, .systemMedium] {
    let scheduled = timeline(midnight.addingTimeInterval(-1), family, zone)
    let rollover = scheduled.entries.first { $0.date == midnight }!
    let reload = timeline(after, family, zone).entries[0]
    let expired = timeline(expiry, family, zone).entries[0]
    expect(rollover.progress != nil && rollover.progress == reload.progress && rollover.nextWave == nil && reload.nextWave == nil,
           "midnight and the later fresh request must both have the same progress-only content")
    expect(expired.progress == nil && expired.nextWave == nil, "expiry must have unavailable content")
    for (mode,dark,size) in [("day",false,DynamicTypeSize.large),("night-ax",true,DynamicTypeSize.accessibility3)] {
        let tag = "\(family)-\(mode)"
        let fresh = try render(scheduled.entries[0], family, "fresh-\(tag)", dark: dark, type: size)
        let atMidnight = try render(rollover, family, "midnight-\(tag)", dark: dark, type: size)
        let atFive = try render(reload, family, "reload-0500-\(tag)", dark: dark, type: size)
        let afterExpiry = try render(expired, family, "expired-\(tag)", dark: dark, type: size)
        let noData = try render(missing[family]!, family, "missing-\(tag)", dark: dark, type: size)
        expect(atMidnight == atFive && atMidnight != fresh && atMidnight != afterExpiry && afterExpiry == noData,
               "\(tag): overnight images agree, differ from active and unavailable, and expired matches missing")
    }
}
print("PASS both widget sizes render identical midnight and reload progress, then the same unavailable state as missing data (Day default / Night AX3)")
