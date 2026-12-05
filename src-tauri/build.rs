fn main() {
    // The client is embedded into the binary at build time. Without this, a
    // frontend edit (CSS included) leaves a stale UI in an already-built
    // binary until something else in the crate changes.
    println!("cargo:rerun-if-changed=../client");
    tauri_build::build()
}
