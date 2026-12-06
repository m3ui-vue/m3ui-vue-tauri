const COMMANDS: &[&str] = &["button_layout", "set_decorations", "remove_menu", "splash_progress", "splash_done", "splash_colors"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
