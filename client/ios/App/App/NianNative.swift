import Capacitor
import Security
import UIKit

final class NianViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NianNative())
    }
}

@objc(NianNative)
final class NianNative: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NianNative"
    let jsName = "NianNative"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deviceName", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSecure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openHttps", returnType: CAPPluginReturnPromise)
    ]

    static let shieldPreference = "nian.hideInSwitcher"
    private let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "app.nian.mobile.vault",
        kSecAttrAccount as String: "local-data-v1"
    ]

    @objc func getKey(_ call: CAPPluginCall) {
        var read = query
        read[kSecReturnData as String] = true
        read[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        var status = SecItemCopyMatching(read as CFDictionary, &item)
        if status == errSecItemNotFound {
            var key = Data(count: 32)
            defer { key.resetBytes(in: key.startIndex..<key.endIndex) }
            guard key.withUnsafeMutableBytes({ buffer in
                SecRandomCopyBytes(kSecRandomDefault, buffer.count, buffer.baseAddress!)
            }) == errSecSuccess else {
                call.reject("could not generate vault key")
                return
            }
            var add = query
            add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            add[kSecValueData as String] = key
            status = SecItemAdd(add as CFDictionary, nil)
            if status == errSecSuccess {
                resolve(call, key)
                return
            }
            // A concurrent bridge request may have installed the key first.
            if status == errSecDuplicateItem {
                status = SecItemCopyMatching(read as CFDictionary, &item)
            }
        }
        guard status == errSecSuccess, let key = item as? Data, key.count == 32 else {
            call.reject("keychain unavailable")
            return
        }
        resolve(call, key)
    }

    private func resolve(_ call: CAPPluginCall, _ key: Data) {
        call.resolve(["key": key.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")])
    }

    @objc func deviceName(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["name": UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"])
        }
    }

    @objc func setSecure(_ call: CAPPluginCall) {
        UserDefaults.standard.set(call.getBool("on") ?? false, forKey: NianNative.shieldPreference)
        call.resolve()
    }

    @objc func openHttps(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text),
              url.scheme == "https", url.host != nil, url.user == nil, url.password == nil else {
            call.reject("invalid browser URL")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { opened in
                if opened { call.resolve() }
                else { call.reject("no browser") }
            }
        }
    }
}
