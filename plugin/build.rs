const COMMANDS: &[&str] = &["button_layout", "set_decorations", "remove_menu"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
