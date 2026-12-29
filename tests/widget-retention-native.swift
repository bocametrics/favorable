// Run with the production WidgetKit provider (everything before WavelengthWidgetView)
// concatenated above this file and compiled with macOS Swift.
func date(_ value: String) -> Date {
    ISO8601DateFormatter().date(from: "2026-09-30T\(value)Z")!
}

func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    guard condition() else { fatalError(message) }
}

func fixture(retain: String? = "2026-09-30T14:40:00.001Z", id: String = "learn-safe",
             row: [String: Any]? = ["id": "learn-safe", "complete": false],
             schema: Int = 1) -> Data {
    var wave: [String: Any] = ["state": "ideal-now", "eyebrow": "Ideal now", "habitId": id,
        "icon": "📖", "title": "Focused learning", "targetLabel": "20 min", "detail": "Current context", "action": "View habit",
        "freshUntil": "2026-09-30T12:15:00Z"]
    if let retain { wave["retainUntil"] = retain }
    var payload: [String: Any] = ["schemaVersion": schema,
        "revision": Int(date("12:00:00").timeIntervalSince1970 * 1000),
        "generatedAt": "2026-09-30T12:00:00Z", "dayKey": "2026-09-30", "timeZone": "UTC",
        "expiresAt": "2026-10-01T00:00:00Z", "nextRefreshAt": "2026-09-30T12:05:00Z",
        "progress": ["completed": 2, "total": 3], "nextWave": wave]
    if let row { payload["habits"] = [row] }
    return try! JSONSerialization.data(withJSONObject: payload)
}

let start = date("12:00:00")
let soft = date("12:05:00")
let contextEnd = date("12:15:00")
let hard = SnapshotReader.parseDate("2026-09-30T14:40:00.001Z")!
let midnight = ISO8601DateFormatter().date(from: "2026-10-01T00:00:00Z")!
private func checkTimeline(_ bytes: Data, at now: Date, family: WidgetFamily = .systemMedium) -> Timeline<WavelengthEntry> {
    WavelengthProvider().timeline(for: SnapshotReader.decode(bytes, now: now), now: now, family: family)
}

private let timeline = checkTimeline(fixture(), at: start)
expect(timeline.entries.map(\.date) == [start, contextEnd, hard, midnight], "medium timeline must pre-author both transitions and midnight: \(timeline.entries.map { $0.date.timeIntervalSince1970 })")
expect(timeline.policy == .after(soft), "reload is scheduled at the soft date")
expect(timeline.entries[0].nextWave?.detail == "Current context", "fresh copy is preserved")
expect(checkTimeline(fixture(), at: soft).entries[0].nextWave?.eyebrow == "Ideal now", "crossing soft refresh must not change the fresh card")
private let retained = checkTimeline(fixture(), at: contextEnd).entries[0].nextWave
expect(retained?.title == "Focused learning" && retained?.targetLabel == "20 min", "retention must preserve the same actual habit and target")
expect(retained?.eyebrow == "Last suggested" && retained?.detail == "" && retained?.action == "View habit", "retained visible and accessible copy cannot claim freshness")
expect(timeline.entries[1].nextWave == retained, "scheduled stale entry agrees with reloading stale bytes")
func query(_ url: URL?) -> [String: String] {
    Dictionary(uniqueKeysWithValues: (url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? [])
        .map { ($0.name, $0.value ?? "") })
}
expect(query(timeline.entries[0].habitURL) == ["id": "learn-safe", "day": "2026-09-30", "expires": String(Int(contextEnd.timeIntervalSince1970))], "fresh link carries the snapshot day and fresh deadline")
expect(query(timeline.entries[1].habitURL)["expires"] == String(Int(hard.timeIntervalSince1970)), "retained links use retention expiry")
let travelNow = date("12:10:00")
private let travelSnapshot = SnapshotReader.decode(fixture(), now: travelNow)
private let east = WavelengthProvider().timeline(for: travelSnapshot, now: travelNow, family: .systemMedium, deviceTimeZone: TimeZone(secondsFromGMT: 43_200))
expect(east.entries[0].nextWave == nil && east.entries[0].habitURL == nil, "a new local day cannot present a link from the old day")
private let beforeTravelMidnight = WavelengthProvider().timeline(for: travelSnapshot, now: travelNow, family: .systemMedium, deviceTimeZone: TimeZone(secondsFromGMT: 42_480))
expect(query(beforeTravelMidnight.entries[0].habitURL)["expires"] == String(Int(date("12:12:00").timeIntervalSince1970)), "destination midnight caps the still-valid same-day link")
expect(checkTimeline(fixture(), at: hard.addingTimeInterval(-0.001)).entries[0].nextWave != nil, "last legal millisecond keeps the habit")
expect(checkTimeline(fixture(), at: hard).entries[0].nextWave == nil, "hard cutoff is exclusive")
expect(timeline.entries[2].nextWave == nil && timeline.entries[2].progress?.completed == 2, "scheduled hard cutoff shows progress only")
expect(timeline.entries[3].nextWave == nil && timeline.entries[3].progress == nil, "midnight clears previous-day progress")
expect(checkTimeline(fixture(), at: midnight).entries[0].progress == nil, "wrong-day snapshot cannot restore old progress")
expect(checkTimeline(fixture(), at: start, family: .systemSmall).entries.map(\.date) == [start, midnight], "small progress must not flip at either recommendation boundary")

private let legacy = checkTimeline(fixture(retain: nil, row: nil), at: start).entries
expect(legacy[0].nextWave?.title == "Focused learning" && legacy[1].date == contextEnd && legacy[1].nextWave == nil,
       "legacy v1 without retention or rows preserves its original deadline")
expect(checkTimeline(fixture(row: nil), at: contextEnd).entries[0].nextWave == nil, "no supporting row means no extension")
for keep in ["2026-10-01T00:01:00Z", "2026-09-30T12:12:00Z", "not-a-date"] {
    let entry = checkTimeline(fixture(retain: keep), at: contextEnd).entries[0]
    expect(entry.nextWave == nil && entry.progress != nil, "bad extension cannot widen original freshness or erase progress")
}
for bytes in [fixture(id: ""), fixture(row: ["id": "different", "complete": false]),
              fixture(row: ["id": "learn-safe", "complete": true])] {
    let entry = checkTimeline(bytes, at: start).entries[0]
    expect(entry.nextWave == nil && entry.progress?.total == 3, "absent/archived/completed habit shows current progress only")
}
expect(checkTimeline(fixture(schema: 2), at: start).entries[0].progress == nil, "unsupported schema is empty")
expect(checkTimeline(Data("bad JSON".utf8), at: start).entries[0].progress == nil, "malformed snapshot is empty")
print("PASS native WidgetKit timelines: soft/current/retained/hard/midnight, legacy, known absence, both families")
