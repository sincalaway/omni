// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "OmniComputerUseMacOS",
    platforms: [
        // Keep equal to MACOS_DEPLOYMENT_TARGET, the helper's LSMinimumSystemVersion (#20418).
        .macOS("13.4")
    ],
    products: [
        .library(
            name: "OmniComputerUseMacOSCore",
            targets: ["OmniComputerUseMacOSCore"]
        ),
        .executable(
            name: "omni-computer-use-macos",
            targets: ["OmniComputerUseMacOS"]
        )
    ],
    targets: [
        .target(
            name: "OmniComputerUseMacOSCore",
            path: "Sources/OmniComputerUseMacOSCore"
        ),
        .executableTarget(
            name: "OmniComputerUseMacOS",
            dependencies: ["OmniComputerUseMacOSCore"],
            path: "Sources/OmniComputerUseMacOS"
        ),
        .testTarget(
            name: "OmniComputerUseMacOSTests",
            dependencies: ["OmniComputerUseMacOSCore"],
            path: "Tests/OmniComputerUseMacOSTests"
        )
    ]
)
