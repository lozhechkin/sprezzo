import SwiftUI

@main
struct SprezzoApp: App {
    @StateObject private var sessionStore: AppSessionStore

    init() {
        #if DEBUG
        if let uiTestStore = DebugUITestSupport.makeSessionStoreIfUITesting() {
            _sessionStore = StateObject(wrappedValue: uiTestStore)
            return
        }
        #endif
        _sessionStore = StateObject(wrappedValue: AppSessionStore())
    }

    var body: some Scene {
        WindowGroup {
            ContentView(store: sessionStore)
        }
    }
}
