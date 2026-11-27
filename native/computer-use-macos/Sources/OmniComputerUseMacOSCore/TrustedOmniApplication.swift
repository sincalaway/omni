/// Bundle ids of the apps whose computer-use sidecar may drive this helper.
public enum TrustedOmniApplication {
    public static func isTrusted(bundleId: String) -> Bool {
        // Why: `pnpm dev` launches as `com.stablyai.omni.dev` and per-worktree wrapper apps use
        // `com.stablyai.omni.dev.<name>`; the sidecar peer check must authorize both (#26498).
        bundleId == "com.stablyai.omni" ||
            bundleId == "com.stablyai.omni.dev" ||
            bundleId.hasPrefix("com.stablyai.omni.dev.") ||
            bundleId == "com.github.Electron"
    }
}
