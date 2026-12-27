// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "SprezzoIOS",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "SprezzoIOS", targets: ["SprezzoIOS"])
    ],
    targets: [
        .target(
            name: "SprezzoIOS",
            path: "Sprezzo",
            exclude: ["SprezzoApp.swift", "Info.plist", "Sprezzo.entitlements"]
        )
    ]
)
