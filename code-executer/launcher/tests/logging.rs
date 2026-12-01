use std::process::Command;

#[test]
fn warning_threshold_hides_startup_info_and_preserves_startup_errors() {
    for (level, expect_info) in [("2", false), ("3", true)] {
        // Stop before libkrun or KVM is entered, using synthetic oversized input.
        let output = Command::new(env!("CARGO_BIN_EXE_sandbox-launcher"))
            .env_clear()
            .env("LAUNCHER_LOG_LEVEL", level)
            .env("SANDBOX_EXECUTION_MANIFEST_PUBLIC_KEY", "x".repeat(3000))
            .output()
            .expect("launcher should run");
        assert!(!output.status.success());
        let stderr = String::from_utf8(output.stderr).expect("UTF-8 diagnostics");
        assert!(stderr.contains("[launcher] ERROR:"));
        assert_eq!(stderr.contains("[launcher] Booting microVM:"), expect_info);
        assert_eq!(stderr.contains("[launcher] Guest entrypoint:"), expect_info);
        assert!(!stderr.contains(&"x".repeat(3000)));
    }
}
