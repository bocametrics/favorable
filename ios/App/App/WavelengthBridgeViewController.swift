import Capacitor
import UIKit

class WavelengthBridgeViewController: CAPBridgeViewController {
    static var pendingWidgetHabitLink: [String: Any]?

    func queueWidgetHabitURL(_ url: URL) {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme == "favorable", parts.host == "widget", parts.path == "/habit",
              parts.user == nil, parts.password == nil, parts.port == nil, parts.fragment == nil else { return }
        let items = parts.queryItems ?? []
        let id = items.first(where: { $0.name == "id" })?.value ?? ""
        let rawExpiry = items.first(where: { $0.name == "expires" })?.value
        let expiry = rawExpiry.flatMap { Int($0) }
        let day = items.first(where: { $0.name == "day" })?.value ?? ""
        if items.count == 3, id.range(of: "^[A-Za-z0-9_-]{1,80}$", options: .regularExpression) != nil,
           day.range(of: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$", options: .regularExpression) != nil, let expiry {
            Self.pendingWidgetHabitLink = ["habitId": id, "dayKey": day, "expiresAt": expiry]
        } else {
            Self.pendingWidgetHabitLink = [:] // A recognized but invalid target falls back to Home.
        }
        webView?.evaluateJavaScript("window.dispatchEvent(new Event('favorableWidgetHabitLink'));", completionHandler: nil)
    }
    private var localClockObservers: [NSObjectProtocol] = []

    deinit {
        for observer in localClockObservers { NotificationCenter.default.removeObserver(observer) }
    }

    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(WidgetSnapshotPlugin())
        // These observers run only when iOS gives the app execution time.
        // They are not a background task and do not extend the finite horizon.
        for observer in localClockObservers { NotificationCenter.default.removeObserver(observer) }
        localClockObservers = [
            (UIApplication.didBecomeActiveNotification, "active"),
            (UIApplication.significantTimeChangeNotification, "clock"),
            (NSNotification.Name.NSSystemTimeZoneDidChange, "zone")
        ].map { name, reason in
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.webView?.evaluateJavaScript(
                    "window.dispatchEvent(new CustomEvent('wavelengthNativeTimeChange', {detail:{reason:'\(reason)'}}));",
                    completionHandler: nil
                )
            }
        }
    }
}
