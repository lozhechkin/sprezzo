import SwiftUI

/// LDS v1 `warm-utility` design tokens (flat materials, 1px borders, single brass accent, >=44pt targets).
enum SprezzoTheme {
    static let paperBackground = Color(red: 0.969, green: 0.953, blue: 0.918) // #F7F3EA
    static let surface = Color.white
    static let ink = Color(red: 0.110, green: 0.102, blue: 0.090)             // #1C1A17
    static let inkMuted = Color(red: 0.420, green: 0.396, blue: 0.361)        // #6B655C
    static let rule = Color(red: 0.878, green: 0.855, blue: 0.808)            // #E0DACE
    static let brass = Color(red: 0.545, green: 0.420, blue: 0.180)           // #8B6B2E

    static let cornerRadius: CGFloat = 8
    static let minTouchTarget: CGFloat = 44
}
