mod commands;
mod dkmh;
mod error;
mod ics;
mod qr;
mod services;
mod store;
mod update;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            app.manage(commands::AppState::build(&app.handle())?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_status,
            commands::audio_output,
            commands::login,
            commands::logout,
            commands::set_auto_relogin,
            commands::fetch_tkb,
            commands::fetch_grades,
            commands::fetch_exams,
            commands::fetch_registration,
            commands::export_ics,
            commands::clear_cache,
            commands::hub_get,
            commands::hub_set,
            commands::save_qr_png,
            commands::update_check,
            commands::restart_app,
            commands::register_section,
            commands::survey_forms,
            commands::survey_questions,
            commands::survey_submit,
            commands::drl_status,
            commands::drl_login,
            commands::drl_logout,
            commands::drl_class_list,
            commands::drl_class_grades,
            commands::drl_student_detail,
            commands::drl_save_student,
            commands::nls_fetch,
            commands::open_external,
            commands::open_nls_window,
            commands::student_dashboard,
            commands::notices,
            commands::tuition_summary,
            commands::tuition_detail,
            commands::curriculum,
            commands::prerequisites,
            commands::address_info,
            commands::feedback_list,
            commands::feedback_categories,
            commands::feedback_create
        ])
        .run(tauri::generate_context!())
        .expect("Không chạy được ứng dụng NLU Hub");
}
