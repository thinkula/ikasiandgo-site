import UIKit
import WebKit
import Capacitor

// The web view tells the page only the languages this app is localized for,
// English and Spanish, so a phone set to Basque, Galician, or Catalan looks
// like an English one from inside the page. This hands the page the phone's
// own list of preferred languages as window.IKASI_DEVICE_LANGS before any of
// its scripts run, and App.jsx picks Spanish for those three from it.
// Main.storyboard names this class as its view controller.
// The script is added here, as the web view is created, and not in
// webViewConfiguration(for:): Capacitor replaces the configuration's
// userContentController between the two, which would drop it.
class MainViewController: CAPBridgeViewController {
    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        if let data = try? JSONSerialization.data(withJSONObject: Locale.preferredLanguages),
           let json = String(data: data, encoding: .utf8) {
            let script = WKUserScript(source: "window.IKASI_DEVICE_LANGS=\(json);",
                                      injectionTime: .atDocumentStart,
                                      forMainFrameOnly: true)
            configuration.userContentController.addUserScript(script)
        }
        return super.webView(with: frame, configuration: configuration)
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

// iOS 27 refuses to launch an app that still uses the plain
// UIApplicationDelegate lifecycle once it is linked against the iOS 26 SDK or
// later, and traps with EXC_BREAKPOINT in
// _UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption. Every shipped
// build of this app, 1.1 through 1.3, was built against iphoneos27.0 with no
// scene manifest, so every one of them dies on launch on iOS 27.
//
// The window and the root view controller still come from Main.storyboard, via
// UISceneStoryboardFile in Info.plist. What does not come for free is the URL
// and user-activity delivery: under the scene lifecycle those arrive here
// rather than at the app delegate, so Capacitor has to be handed them or
// custom URL schemes and universal links stop working.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        // The window arrives with no background colour of its own, which draws
        // as black. Every other surface in the launch is cream, so any instant
        // the bare window is visible reads as a fault rather than as loading.
        window?.backgroundColor = UIColor(red: 0xF8 / 255.0,
                                          green: 0xF7 / 255.0,
                                          blue: 0xF5 / 255.0,
                                          alpha: 1.0)
        for context in connectionOptions.urlContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: [:])
        }
        for activity in connectionOptions.userActivities {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        guard let url = URLContexts.first?.url else { return }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }
}
