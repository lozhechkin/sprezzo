import SwiftUI

@main
struct SprezzoApp: App {
    @StateObject private var sessionStore = AppSessionStore()

    var body: some Scene {
        WindowGroup {
            ContentView(store: sessionStore)
        }
    }
}
