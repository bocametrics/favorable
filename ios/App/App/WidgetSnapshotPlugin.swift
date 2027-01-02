import Capacitor
import Foundation
import WidgetKit

enum NativeStartupEvidence {
    static let appGroupIdentifier = "group.com.bocametrics.wavelength"
    static let snapshotFilename = "widget-snapshot-v1.json"
    static let trackerFilename = "tracker-present-v1"

    static func classify(_ directory: URL?, files: FileManager = .default) -> String {
        guard let directory else { return "unknown" }
        do {
            let names = try files.contentsOfDirectory(atPath: directory.path)
            return names.contains(snapshotFilename) || names.contains(trackerFilename) ? "present" : "absent"
        } catch {
            return "unknown"
        }
    }

    static func recordTracker(in directory: URL, files: FileManager = .default) throws {
        let names = try files.contentsOfDirectory(atPath: directory.path)
        guard !names.contains(trackerFilename) else { return }
        try Data().write(to: directory.appendingPathComponent(trackerFilename), options: .withoutOverwriting)
    }
}

@objc(WidgetSnapshotPlugin)
class WidgetSnapshotPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "WidgetSnapshotPlugin"
    let jsName = "WidgetSnapshot"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "publish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkStartupEvidence", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recordTrackerPresence", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeWidgetHabitLink", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getInstalledVersion", returnType: CAPPluginReturnPromise)
    ]

    private static let maximumSnapshotBytes = 64 * 1024

    @objc func getInstalledVersion(_ call: CAPPluginCall) {
        guard let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String else {
            call.reject("Installed app version unavailable", "APP_VERSION_UNAVAILABLE")
            return
        }
        call.resolve(["version": version, "build": build])
    }

    @objc func checkStartupEvidence(_ call: CAPPluginCall) {
        let group = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: NativeStartupEvidence.appGroupIdentifier)
        call.resolve(["status": NativeStartupEvidence.classify(group)])
    }

    @objc func recordTrackerPresence(_ call: CAPPluginCall) {
        guard let group = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: NativeStartupEvidence.appGroupIdentifier) else {
            call.reject("App Group container is unavailable", "APP_GROUP_UNAVAILABLE")
            return
        }
        do {
            try NativeStartupEvidence.recordTracker(in: group)
            call.resolve()
        } catch {
            call.reject("Unable to record tracker presence", "WRITE_FAILED", error)
        }
    }

    @objc func takeWidgetHabitLink(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let link = WavelengthBridgeViewController.pendingWidgetHabitLink
            WavelengthBridgeViewController.pendingWidgetHabitLink = nil
            if let link { call.resolve(["link": link]) } else { call.resolve() }
        }
    }

    @objc func publish(_ call: CAPPluginCall) {
        guard call.getInt("schemaVersion") == 1 else {
            call.reject("Unsupported widget snapshot schema", "INVALID_SCHEMA")
            return
        }

        guard let snapshot = call.options as? [String: Any],
              JSONSerialization.isValidJSONObject(snapshot) else {
            call.reject("Widget snapshot must be a JSON object", "INVALID_SNAPSHOT")
            return
        }

        let data: Data
        do {
            data = try JSONSerialization.data(withJSONObject: snapshot, options: [.sortedKeys])
        } catch {
            call.reject("Unable to encode widget snapshot", "ENCODING_FAILED", error)
            return
        }

        guard data.count <= Self.maximumSnapshotBytes else {
            call.reject("Widget snapshot exceeds the 64 KiB limit", "SNAPSHOT_TOO_LARGE")
            return
        }

        guard let containerURL = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: NativeStartupEvidence.appGroupIdentifier) else {
            call.reject("App Group container is unavailable", "APP_GROUP_UNAVAILABLE")
            return
        }

        let snapshotURL = containerURL.appendingPathComponent(NativeStartupEvidence.snapshotFilename, isDirectory: false)
        do {
            try data.write(to: snapshotURL, options: .atomic)
        } catch {
            call.reject("Unable to store widget snapshot", "WRITE_FAILED", error)
            return
        }

        WidgetCenter.shared.reloadTimelines(ofKind: "WavelengthWidget")
        call.resolve(["bytesWritten": data.count])
    }
}
