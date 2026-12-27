mod commands;
mod dkmh;
mod error;
mod ics;
mod store;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            app.manage(commands::AppState::build(&app.handle())?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_status,
            commands::login,
            commands::logout,
            commands::set_auto_relogin,
            commands::fetch_tkb,
            commands::fetch_grades,
            commands::fetch_exams,
            commands::fetch_registration,
            commands::export_ics,
            commands::clear_cache
        ])
        .run(tauri::generate_context!())
        .expect("Không chạy được ứng dụng NLU Hub");
}
