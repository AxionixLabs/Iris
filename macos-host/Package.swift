// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "DeskFlowMacHost",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "DeskFlowMacHost", targets: ["DeskFlowMacHost"]),
    ],
    targets: [
        .executableTarget(
            name: "DeskFlowMacHost",
            path: "Sources/DeskFlowMacHost"
        ),
        .testTarget(name: "DeskFlowMacHostTests", dependencies: ["DeskFlowMacHost"]),
    ]
)
