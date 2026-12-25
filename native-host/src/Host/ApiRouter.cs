using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace Iris.Native
{
    /// <summary>
    /// 原生宿主 RPC 路由中心，负责将前端 bridge 调用分发到各原生服务与窗口操作，
    /// 并统一承担参数校验、配置归一化以及跨服务协作逻辑。
    /// </summary>
    internal sealed class ApiRouter
    {
        private const string DefaultAiPromptTemplateId = "default-mobile-bug";
        private const string DefaultAiPromptTemplateName = "Neewer Home";
        private const string LegacyDefaultAiPromptTemplateName = "通用移动端缺陷";
        private const string LegacyDefaultAiPrompt = "你是一名移动端软件缺陷分析助手。请结合日志、缺陷发生节点截图和录屏，识别最可能的故障现象与根因，并生成可直接提交到禅道的 Bug 信息，包括标题、复现步骤、实际结果、预期结果、影响范围和关键分析依据。不要编造附件中不存在的事实。";
        private const string DefaultAiPrompt = "项目上下文使用规则\r\n\r\n1. 当前测试项目为 Neewer Home AI 集成测试。\r\n2. 当前测试轮次为第一轮。\r\n3. Android 开发负责人为陈仕奇。\r\n4. iOS 开发负责人为陈仕奇。\r\n5. 上述信息用于辅助判断日志所属项目、平台及责任归属。\r\n6. 根据开发人员信息进行初步判定缺陷归属人。";
        private const int MaxMonitorFrameFiles = 20;
        private const long MaxMonitorFrameBytes = 20L * 1024L * 1024L;
        private static readonly HashSet<string> DingTalkContactUrls = new HashSet<string>(
            new[]
            {
                "dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=1k5-tu9u101jaj",
                "dingtalk://dingtalkclient/action/sendmsg?dingtalk_id=d7eqvo9"
            },
            StringComparer.OrdinalIgnoreCase);

        private static readonly HashSet<string> AllowedConfig = new HashSet<string>(new[]
        {
            "hotkey", "ai_submission_hotkey", "screenshot_hotkey", "clipboard_hotkey", "clipboard_history_limit",
            "clipboard_history_width", "screenshot_history_height", "window_width", "window_height",
            "window_opacity", "ui_scale", "theme", "scene_theme", "floating_ball_enabled", "floating_ball_side",
            "floating_ball_y_ratio", "floating_ball_screen", "visual_mode", "screenshot_output_dir", "dev_mode",
            "separate_screen_mode",
            "android_log_apps", "ai_prompt_templates", "ai_last_prompt_template_id", "analysis_endpoint_mode",
            "submitter_stats_endpoints",
            "submission_recording_radius_seconds", "submission_echo", "default_start_tab", "device_assets_enabled",
            "font_app_title_size", "font_app_title_bold", "font_feature_title_size",
            "font_feature_title_bold", "font_feature_body_size", "font_feature_body_bold",
            "font_description_size", "font_description_bold"
        });

        private readonly MainForm form;
        private readonly ConfigStore config;
        private readonly ClipboardService clipboard;
        private readonly ScreenshotService screenshot;
        private readonly LauncherService launcher;
        private readonly AndroidDeviceService devices;
        private readonly PcLogService pcLogs;
        private readonly PcEnvironmentService pcEnvironment;
        private readonly UpdateService updates;
        private readonly ReleaseArtifactService releases;
        private readonly ZentaoConfigService zentao;
        private readonly IDesktopIntegration desktop;
        private readonly object phoneMonitoringGate = new object();
        private bool phoneMonitoringEnabled;
        private bool sessionDebugMode;

        internal ApiRouter(MainForm owner, ConfigStore configStore, ClipboardService clipboardService,
            ScreenshotService screenshotService, LauncherService launcherService, AndroidDeviceService deviceService,
            UpdateService updateService, ReleaseArtifactService releaseService, IDesktopIntegration desktopIntegration,
            PcLogService pcLogService)
        {
            form = owner;
            config = configStore;
            clipboard = clipboardService;
            screenshot = screenshotService;
            launcher = launcherService;
            devices = deviceService;
            pcLogs = pcLogService;
            pcEnvironment = new PcEnvironmentService(new WindowsInstalledAppLocator());
            updates = updateService;
            releases = releaseService;
            desktop = desktopIntegration;
            zentao = new ZentaoConfigService(configStore.UserDirectory);
            // 调试解锁状态仅限当前会话有效，每次启动均清理旧持久化键并强制恢复标准视觉模式。
            sessionDebugMode = ApplicationVersion.DebugVersionEditable;
            config.RemoveKeys("debug_mode_unlocked");
            Dictionary<string, object> savedConfig = config.Get();
            if (JsonUtil.StringValue(savedConfig.ContainsKey("visual_mode") ? savedConfig["visual_mode"] : null, "normal") != "normal")
                config.Update(new Dictionary<string, object> { { "visual_mode", "normal" } });
            Dictionary<string, object> currentConfig = config.Get();
            object rawAssetMode;
            devices.SetAssetMode(currentConfig.TryGetValue("device_assets_enabled", out rawAssetMode) &&
                JsonUtil.BoolValue(rawAssetMode, false));
            object rawStartTab;
            // 默认启动页为 PC 桌面时延迟开启手机监听，避免未使用移动端功能时提前拉起 ADB/录屏监控。
            phoneMonitoringEnabled = !String.Equals(
                JsonUtil.StringValue(currentConfig.TryGetValue("default_start_tab", out rawStartTab) ? rawStartTab : null, "device"),
                "pc-desktop", StringComparison.OrdinalIgnoreCase);
            if (phoneMonitoringEnabled) ConfigureAutomaticMonitor(currentConfig);
        }

        // requestOwner 用于将文件选择器等模态框挂载到发起调用的独立子窗口上，避免被主窗口遮挡。
        internal object Invoke(string method, object[] args, Form requestOwner = null)
        {
            args = args ?? new object[0];
            switch (method)
            {
                case "get_config": return GetConfig();
                case "get_theme_packages": return form.GetThemePackages();
                case "get_online_themes": return form.GetOnlineThemes();
                case "install_online_theme": return form.InstallOnlineTheme(StringArg(args,0));
                case "import_theme_package": return form.ImportThemePackage(requestOwner,sessionDebugMode);
                case "export_theme_package": return form.ExportThemePackage(requestOwner,StringArg(args,0),sessionDebugMode);
                case "delete_theme_package": return form.DeleteThemePackage(StringArg(args,0));
                case "get_pc_app_status": return pcLogs.GetAppStatus(StringArg(args, 0));
                case "get_pc_app_details": return pcEnvironment.GetAppDetails(StringArg(args, 0));
                case "get_pc_log_files": return pcLogs.GetLogFiles(StringArg(args, 0));
                case "preview_pc_log_excerpt":
                    Dictionary<string, object> previewOptions = DictionaryArg(args, 0);
                    return pcLogs.Preview(JsonUtil.StringValue(previewOptions.ContainsKey("app_id") ? previewOptions["app_id"] : null, ""),
                        JsonUtil.StringValue(previewOptions.ContainsKey("file_id") ? previewOptions["file_id"] : null, ""),
                        JsonUtil.StringValue(previewOptions.ContainsKey("occurred_at") ? previewOptions["occurred_at"] : null, ""),
                        JsonUtil.IntValue(previewOptions.ContainsKey("before_seconds") ? previewOptions["before_seconds"] : null, 0),
                        JsonUtil.IntValue(previewOptions.ContainsKey("after_seconds") ? previewOptions["after_seconds"] : null, 0),
                        JsonUtil.StringValue(previewOptions.ContainsKey("keyword") ? previewOptions["keyword"] : null, ""));
                case "submit_pc_log_analysis":
                    Dictionary<string, object> submitOptions = DictionaryArg(args, 0);
                    Dictionary<string, object> pcConfig = config.Get();
                    return pcLogs.SubmitAnalysis(
                        JsonUtil.StringValue(submitOptions.ContainsKey("app_id") ? submitOptions["app_id"] : null, ""),
                        JsonUtil.StringValue(submitOptions.ContainsKey("file_id") ? submitOptions["file_id"] : null, ""),
                        JsonUtil.StringValue(submitOptions.ContainsKey("snapshot_id") ? submitOptions["snapshot_id"] : null, ""),
                        JsonUtil.StringValue(submitOptions.ContainsKey("project_name") ? submitOptions["project_name"] : null, ""),
                        JsonUtil.StringValue(submitOptions.ContainsKey("system_prompt") ? submitOptions["system_prompt"] : null, ""),
                        JsonUtil.StringValue(submitOptions.ContainsKey("additional_context") ? submitOptions["additional_context"] : null, ""),
                        DictionaryListArg(new[] { submitOptions.ContainsKey("supplemental_images") ? submitOptions["supplemental_images"] : null }, 0),
                        zentao.GetAccessToken(), form.AnalysisEndpoint, SubmissionEchoEnabled(pcConfig),
                        JsonUtil.StringValue(submitOptions.ContainsKey("template_name") ? submitOptions["template_name"] : null, ""),
                        zentao.GetSubmitterProfile(), SubmitterStatsEndpoints(pcConfig));
                case "get_pc_log_analysis": return pcLogs.GetAnalysisStatus(StringArg(args, 0), StringArg(args, 1));
                case "get_iris_projects": return zentao.GetIrisProjects(form.AnalysisEndpoint);
                case "get_pc_zentao_products": return zentao.GetProducts();
                case "get_pc_zentao_users": return zentao.GetUsers();
                case "reanalyze_pc_log_analysis":
                    string pcSubmissionId = StringArg(args, 0);
                    if (!Regex.IsMatch(pcSubmissionId, @"^iris-pc-[A-Za-z0-9._:-]{1,128}$"))
                        return Result(false, "PC 日志分析任务标识无效");
                    Dictionary<string, object> pcReanalysis = devices.ConfirmMonitorAnalysis(
                        pcSubmissionId, "reanalyze", StringArg(args, 1), IntArg(args, 2),
                        StringArg(args, 3), "", StringArg(args, 4));
                    pcReanalysis["submission_source"] = "pc_log";
                    pcReanalysis["submissionSource"] = "pc_log";
                    return pcReanalysis;
                case "confirm_pc_log_analysis": return ConfirmPcLogAnalysis(args);
                case "save_config": return SaveConfig(DictionaryArg(args, 0));
                case "get_zentao_config": return zentao.Get();
                case "validate_zentao_config": return zentao.Validate(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2));
                case "save_zentao_config": return zentao.Save(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2));
                case "check_zentao_session": return zentao.CheckSession();
                case "reconnect_zentao_session": return zentao.ReconnectSession();
                case "choose_screenshot_output_dir": return form.ChooseScreenshotOutputDirectory(requestOwner);
                case "choose_submission_images": return form.ChooseSubmissionImages(requestOwner);
                case "stage_submission_image": return form.StageSubmissionImage(
                    StringArg(args, 0), StringArg(args, 1));
                case "discard_staged_submission_image": return form.DiscardStagedSubmissionImage(StringArg(args, 0));
                case "open_webview_dialog": return form.OpenWebViewDialog(
                    StringArg(args, 0), DictionaryArg(args, 1));
                case "get_webview_dialog_context": return form.GetWebViewDialogContext(StringArg(args, 0));
                case "minimize_webview_dialog": return form.MinimizeWebViewDialog(StringArg(args, 0));
                case "publish_workflow_event": return form.PublishWorkflowEvent(DictionaryArg(args, 0));
                case "close_webview_dialog": return form.CloseWebViewDialog(
                    StringArg(args, 0), DictionaryArg(args, 1));
                case "hide_webview_dialog": return form.HideWebViewDialog(
                    StringArg(args, 0), DictionaryArg(args, 1));
                case "begin_webview_dialog_drag": return form.BeginWebViewDialogDrag(StringArg(args, 0));
                case "resize_webview_dialog": return form.ResizeWebViewDialog(
                    StringArg(args, 0), StringArg(args, 1));
                case "get_environment_status": return devices.GetEnvironmentStatus();
                case "install_environment_tool": return devices.InstallEnvironmentTool(StringArg(args, 0));
                case "uninstall_environment_tool": return devices.UninstallEnvironmentTool(StringArg(args, 0));
                case "get_ios_patch_status": return devices.GetIosPatchStatus(Arg(args, 0) == null || BoolArg(args, 0));
                case "install_ios_patch": return devices.InstallIosPatch();
                case "uninstall_ios_patch": return devices.UninstallIosPatch();
                case "get_ios_hotspot_status": return devices.GetIosHotspotStatus(StringArg(args, 0), BoolArg(args, 1));
                case "set_ios_log_only_mode": return devices.SetIosLogOnlyMode(StringArg(args, 0), Arg(args, 1) == null || BoolArg(args, 1));
                case "get_update_state": return updates.GetState();
                case "check_for_update": return updates.CheckForUpdate();
                case "download_update": return updates.StartDownload();
                case "schedule_update": return form.ScheduleUpdate();
                case "apply_update": return form.ApplyUpdate(BoolArg(args, 0));
                case "get_release_latest": return releases.GetLatest(StringArg(args, 0), StringArg(args, 1));
                case "get_release_token_settings": return ReleaseTokenSettings(false, null);
                case "save_release_token": return ReleaseTokenSettings(true, StringArg(args, 0));
                case "get_release_history": return releases.GetHistory(StringArg(args, 0), StringArg(args, 1), IntArg(args, 2));
                case "get_release_detail": return releases.GetDetail(StringArg(args, 0));
                case "get_release_download_state": return releases.GetDownloadState();
                case "download_release": return releases.StartDownload(StringArg(args, 0));
                case "install_release": return releases.StartInstall(StringArg(args, 0), StringArg(args, 1));
                case "open_release_download_dir":
                    Directory.CreateDirectory(releases.DownloadDirectory);
                    desktop.OpenTarget(releases.DownloadDirectory);
                    return Ok();
                case "set_debug_version": return SetDebugVersion(StringArg(args, 0));
                case "enable_debug_mode": return EnableDebugMode();
                case "disable_debug_mode": return DisableDebugMode();
                case "search_items": return launcher.Search(StringArg(args, 0));
                case "launch_item": return launcher.Launch(StringArg(args, 0));
                case "get_android_devices":
                    // 资产查询只启动设备发现，不提前开启手机工具的自动录屏和投屏。
                    if (BoolArg(args, 2)) return devices.GetDevices(StringArg(args, 0));
                    return GetAndroidDevices(StringArg(args, 0), BoolArg(args, 1));
                case "get_device_tool_state": return devices.GetState();
                case "get_window_visibility": return form.GetWindowVisibility();
                case "device_asset_request":
                    return DeviceAssetService.Execute(config, devices, zentao, StringArg(args, 0), IntArg(args, 1), DictionaryArg(args, 2));
                case "get_android_device_info": return devices.GetDeviceInfo(StringArg(args, 0), false);
                case "get_android_device_imeis": return devices.GetDeviceInfo(StringArg(args, 0), true);
                case "get_android_submission_precondition":
                    Dictionary<string, object> precondConfig = config.Get();
                    object rawPrecondApps;
                    IEnumerable<Dictionary<string, object>> precondApps =
                        precondConfig.TryGetValue("android_log_apps", out rawPrecondApps)
                            ? DictionaryListArg(new[] { rawPrecondApps }, 0)
                            : null;
                    return devices.GetSubmissionPrecondition(StringArg(args, 0), StringArg(args, 1), precondApps);
                case "copy_device_identifier": return clipboard.CopyDeviceIdentifier(StringArg(args, 0));
                case "get_android_log_apps": return GetAndroidLogApps(StringArg(args, 0));
                case "get_android_log_records": return devices.GetLogRecords(StringArg(args, 0));
                case "delete_android_log_records": return DeleteLogRecords(
                    StringArg(args, 0), StringListArg(args, 1));
                case "prepare_android_log_record_analysis": return devices.PrepareLogRecordAnalysis(
                    StringArg(args, 0), StringArg(args, 1));
                case "start_android_screen_mirror": return form.StartAndroidScreenMirror(StringArg(args, 0), IntArg(args, 1));
                case "stop_android_screen_mirror": return form.StopAndroidScreenMirror(StringArg(args, 0));
                case "start_external_scrcpy": return devices.StartExternalScrcpy(
                    StringArg(args, 0), StringArg(args, 1), IntArg(args, 2));
                case "get_external_scrcpy_state": return devices.GetExternalScrcpyState();
                case "stop_external_scrcpy": return devices.StopExternalScrcpy();
                case "toggle_android_screen_power": return devices.ToggleMirrorPower(StringArg(args, 0));
                case "start_android_log": return devices.StartLog(StringArg(args, 0), StringArg(args, 1));
                case "stop_android_log": return devices.StopLog();
                case "start_android_recording": return form.StartAndroidRecording(StringArg(args, 0));
                case "stop_android_recording": return form.StopAndroidRecording();
                case "start_android_monitor": return devices.StartMonitor(
                    StringArg(args, 0), StringArg(args, 1), StringListArg(args, 2), IntArg(args, 3));
                case "stop_android_monitor": return devices.StopMonitor(StringArg(args, 0), IntArg(args, 1));
                case "discard_android_monitor": return devices.DiscardMonitor(StringArg(args, 0));
                case "confirm_android_monitor_bug": return devices.ConfirmMonitorBug(StringArg(args, 0));
                case "keep_android_monitor": return devices.KeepMonitor(StringArg(args, 0));
                case "submit_android_monitor_ai_analysis":
                    Dictionary<string, object> monitorConfig = config.Get();
                    return devices.SubmitMonitorAiAnalysis(
                    StringArg(args, 0), DoubleArg(args, 1), IntArg(args, 2), StringArg(args, 3),
                    StringArg(args, 4), StringArg(args, 5), StringArg(args, 6),
                    DictionaryListArg(args, 7), StringArg(args, 8), zentao.GetAccessToken(),
                    SubmissionEchoEnabled(monitorConfig), Arg(args, 9) == null || BoolArg(args, 9),
                    StringArg(args, 10), StringArg(args, 11),
                    zentao.GetSubmitterProfile(), SubmitterStatsEndpoints(monitorConfig));
                case "get_android_monitor_analysis": return devices.GetMonitorAnalysis(
                    StringArg(args, 0), StringArg(args, 1));
                case "confirm_android_monitor_analysis": return devices.ConfirmMonitorAnalysis(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2), IntArg(args, 3),
                    StringArg(args, 4), zentao.GetAccessToken(), StringArg(args, 5),
                    NullableStringListArg(args, 6), NullableStringArg(args, 7), NullableStringArg(args, 8),
                    Arg(args, 9) == null ? null : DictionaryArg(args, 9));
                case "submit_android_log_record_ai_analysis":
                    Dictionary<string, object> logRecordConfig = config.Get();
                    return devices.SubmitLogRecordAiAnalysis(
                    StringArg(args, 0), StringArg(args, 1), DoubleArg(args, 2), IntArg(args, 3),
                    StringArg(args, 4), StringArg(args, 5), StringArg(args, 6), StringArg(args, 7),
                    DictionaryListArg(args, 8), StringArg(args, 9), zentao.GetAccessToken(),
                    SubmissionEchoEnabled(logRecordConfig), Arg(args, 10) == null || BoolArg(args, 10),
                    StringArg(args, 11), StringArg(args, 12),
                    zentao.GetSubmitterProfile(), SubmitterStatsEndpoints(logRecordConfig));
                case "submit_screenshot_ai_analysis":
                    Dictionary<string, object> screenshotConfig = config.Get();
                    return devices.SubmitScreenshotAiAnalysis(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2), StringArg(args, 3),
                    DictionaryListArg(args, 4), zentao.GetAccessToken(),
                    SubmissionEchoEnabled(screenshotConfig),
                    zentao.GetSubmitterProfile(), SubmitterStatsEndpoints(screenshotConfig));
                case "open_device_output_dir": return devices.OpenOutputDirectory();
                case "clear_device_cache": return devices.ClearDeviceToolCache();
                case "open_monitor_frame": return OpenMonitorFrame(StringArg(args, 0), DoubleArg(args, 1));
                case "open_submission_image": return OpenSubmissionImage(StringArg(args, 0));
                case "get_clipboard_history": return clipboard.Search(StringArg(args, 0));
                case "copy_clipboard_item": return clipboard.Copy(StringArg(args, 0));
                case "paste_clipboard_item": return form.PasteClipboardItem(StringArg(args, 0));
                case "delete_clipboard_item": return clipboard.Delete(StringArg(args, 0));
                case "hide_clipboard_popup": return form.HideClipboardPopup();
                case "clear_clipboard_history": return clipboard.Clear();
                case "take_screenshot": return form.CaptureScreenshot(true);
                case "get_pending_screenshot": return form.GetPendingScreenshotAsync();
                case "get_screenshot_history": return screenshot.GetHistory();
                case "get_screenshot_history_item": return screenshot.GetHistoryItem(StringArg(args, 0));
                case "delete_screenshot_history": return screenshot.DeleteHistory(StringArg(args, 0));
                case "get_screenshot_target_window": return form.GetScreenshotTargetWindow(
                    IntArg(args, 0), IntArg(args, 1));
                case "close_screenshot": return form.CloseScreenshot(BoolArg(args, 0));
                case "save_screenshot": return screenshot.SaveImageData(StringArg(args, 0));
                case "copy_screenshot": return CopyScreenshot(args);
                case "pin_screenshot":
                    try
                    {
                        PinnedScreenshotForm.ShowImage(StringArg(args, 0), form.GetScreenshotWindowBounds(),
                            DoubleArg(args, 1), DoubleArg(args, 2), DoubleArg(args, 3),
                            delegate { return form.ThemeWindowColor; });
                        return Result(true, "");
                    }
                    catch (Exception exception) { return Result(false, "无法钉到屏幕：" + exception.Message); }
                case "set_startup": return SetStartup(BoolArg(args, 0));
                case "open_url": return OpenUrl(StringArg(args, 0));
                case "notify_submission_feedback": return form.NotifySubmissionFeedback(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2), StringArg(args, 3), StringArg(args, 4));
                case "open_dingtalk_contact": return OpenDingTalkContact(StringArg(args, 0));
                case "minimize_window": form.MinimizeIris(); return Ok();
                case "set_separate_screen_mode": return form.SetSeparateScreenMode(BoolArg(args, 0),
                    IntArg(args, 1), IntArg(args, 2), IntArg(args, 3), IntArg(args, 4));
                case "toggle_fullscreen": return form.ToggleFullscreen(DictionaryArg(args, 0));
                case "complete_window_transition": return form.CompleteWindowTransitionAsync(StringArg(args, 0));
                case "close_window": form.HideIris(); return Ok();
                case "quit_app": form.QuitApplication(); return Ok();
                default: throw new MissingMethodException("Unknown API method: " + method);
            }
        }

        private object DeleteLogRecords(string serial, IEnumerable<string> ids)
        {
            Dictionary<string, object> result = devices.DeleteLogRecords(serial, ids);
            if (JsonUtil.BoolValue(result.ContainsKey("ok") ? result["ok"] : null, false))
                form.PublishWorkflowEvent(new Dictionary<string, object> {
                    { "kind", "device-log-records-changed" }, { "device_serial", serial }
                });
            return result;
        }

        internal Dictionary<string, object> GetDecoratedConfig()
        {
            return GetConfig();
        }

        private Dictionary<string, object> GetConfig()
        {
            Dictionary<string, object> value = config.Get();
            value.Remove("theme_accent");
            return DecorateConfig(value);
        }

        // 仅接受白名单内的配置键并做范围收敛与规范化，再按变更字段按需刷新宿主外观、快捷键或监控策略。
        private Dictionary<string, object> SaveConfig(Dictionary<string, object> patch)
        {
            Dictionary<string, object> safe = patch
                .Where(pair => AllowedConfig.Contains(pair.Key))
                .ToDictionary(pair => pair.Key, pair => pair.Value);

            foreach (string key in new[] { "font_app_title_size", "font_feature_title_size", "font_feature_body_size", "font_description_size" })
                if (safe.ContainsKey(key)) safe[key] = Clamp(JsonUtil.IntValue(safe[key], 12), 8, 48);
            foreach (string key in new[] { "clipboard_history_width", "screenshot_history_height" })
                if (safe.ContainsKey(key)) safe[key] = Clamp(JsonUtil.IntValue(safe[key], 100), 60, 100);
            if (safe.ContainsKey("submission_recording_radius_seconds"))
            {
                int radius = JsonUtil.IntValue(safe["submission_recording_radius_seconds"], 15);
                safe["submission_recording_radius_seconds"] = new[] { 5, 10, 15, 30 }.Contains(radius) ? radius : 15;
            }
            foreach (string key in new[] { "font_app_title_bold", "font_feature_title_bold", "font_feature_body_bold", "font_description_bold" })
                if (safe.ContainsKey(key)) safe[key] = JsonUtil.BoolValue(safe[key], false);
            if (safe.ContainsKey("separate_screen_mode"))
                safe["separate_screen_mode"] = JsonUtil.BoolValue(safe["separate_screen_mode"], true);
            if (safe.ContainsKey("device_assets_enabled"))
                safe["device_assets_enabled"] = JsonUtil.BoolValue(safe["device_assets_enabled"], false);
            if (safe.ContainsKey("submission_echo"))
                safe["submission_echo"] = JsonUtil.BoolValue(safe["submission_echo"], true);
            if (safe.ContainsKey("default_start_tab"))
            {
                string startTab = JsonUtil.StringValue(safe["default_start_tab"], "device").Trim().ToLowerInvariant();
                safe["default_start_tab"] = startTab == "pc-desktop" ? "pc-desktop" : "device";
            }

            if (safe.ContainsKey("theme"))
            {
                string theme = JsonUtil.StringValue(safe["theme"], "dark").ToLowerInvariant();
                if (theme != "dark" && theme != "light") safe.Remove("theme"); else safe["theme"] = theme;
            }
            if (safe.ContainsKey("visual_mode")) safe["visual_mode"] = "normal";
            if (safe.ContainsKey("scene_theme"))
            {
                string scene = JsonUtil.StringValue(safe["scene_theme"], "none");
                if (form.IsThemeAvailable(scene)) safe["scene_theme"] = form.NormalizeThemeSelection(scene);
                else safe.Remove("scene_theme");
            }
            if (safe.ContainsKey("window_opacity"))
                safe["window_opacity"] = form.SetWindowOpacity(safe["window_opacity"], false);
            if (safe.ContainsKey("ui_scale"))
                safe["ui_scale"] = DisplayScale.NormalizeUiScaleSetting(
                    JsonUtil.StringValue(safe["ui_scale"], DisplayScale.DefaultUiScale));
            if (safe.ContainsKey("floating_ball_enabled"))
                safe["floating_ball_enabled"] = JsonUtil.BoolValue(safe["floating_ball_enabled"], true);
            if (safe.ContainsKey("floating_ball_side"))
            {
                string side = JsonUtil.StringValue(safe["floating_ball_side"], "right").Trim().ToLowerInvariant();
                safe["floating_ball_side"] = side == "left" ? "left" : "right";
            }
            if (safe.ContainsKey("floating_ball_y_ratio"))
            {
                object rawRatio = safe["floating_ball_y_ratio"];
                double ratio = 0.46;
                if (rawRatio != null)
                {
                    double parsed;
                    if (Double.TryParse(Convert.ToString(rawRatio, CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out parsed))
                        ratio = parsed;
                }
                if (Double.IsNaN(ratio) || Double.IsInfinity(ratio)) ratio = 0.46;
                safe["floating_ball_y_ratio"] = Math.Round(Math.Max(0.08, Math.Min(0.88, ratio)), 4);
            }
            if (safe.ContainsKey("floating_ball_screen"))
            {
                string screenName = JsonUtil.StringValue(safe["floating_ball_screen"], "").Trim();
                if (screenName.Length > 128) screenName = screenName.Substring(0, 128);
                safe["floating_ball_screen"] = screenName;
            }
            if (safe.ContainsKey("screenshot_output_dir"))
            {
                safe["screenshot_output_dir"] = screenshot.SetOutputDirectory(JsonUtil.StringValue(safe["screenshot_output_dir"], ""));
                form.RefreshScreenshotVirtualHostMapping();
            }
            if (safe.ContainsKey("ai_prompt_templates"))
                safe["ai_prompt_templates"] = NormalizeAiPromptTemplates(safe["ai_prompt_templates"]).ToArray();
            if (safe.ContainsKey("ai_last_prompt_template_id"))
            {
                string templateId = JsonUtil.StringValue(safe["ai_last_prompt_template_id"], "").Trim();
                if (!Regex.IsMatch(templateId, "^[A-Za-z0-9._-]{1,64}$"))
                    safe.Remove("ai_last_prompt_template_id");
                else
                    safe["ai_last_prompt_template_id"] = templateId;
            }
            if (safe.ContainsKey("analysis_endpoint_mode"))
            {
                string mode = JsonUtil.StringValue(safe["analysis_endpoint_mode"], "auto")
                    .Trim().ToLowerInvariant();
                if (mode != "auto" && mode != "local" && mode != "online")
                    safe.Remove("analysis_endpoint_mode");
                else
                    safe["analysis_endpoint_mode"] = mode;
            }
            if (safe.ContainsKey("submitter_stats_endpoints"))
            {
                safe["submitter_stats_endpoints"] = SubmissionSubmitter.NormalizeEndpointList(safe["submitter_stats_endpoints"]);
            }

            Dictionary<string, object> next = config.Update(safe);
            if (safe.ContainsKey("device_assets_enabled"))
                devices.SetAssetMode(JsonUtil.BoolValue(next["device_assets_enabled"], false));
            if (safe.ContainsKey("android_log_apps") && phoneMonitoringEnabled) ConfigureAutomaticMonitor(next);
            if (safe.ContainsKey("visual_mode") || safe.ContainsKey("theme") || safe.ContainsKey("scene_theme"))
                form.ApplyCurrentBackdrop();
            if (safe.ContainsKey("hotkey") || safe.ContainsKey("ai_submission_hotkey") ||
                safe.ContainsKey("screenshot_hotkey") || safe.ContainsKey("clipboard_hotkey"))
                form.ReloadHotkeys();
            if (safe.ContainsKey("analysis_endpoint_mode")) form.ReloadAnalysisEndpoint();
            if (safe.ContainsKey("ui_scale")) form.ReloadUiScale();
            if (safe.ContainsKey("floating_ball_enabled") || safe.ContainsKey("floating_ball_side") ||
                safe.ContainsKey("floating_ball_y_ratio") || safe.ContainsKey("floating_ball_screen"))
                form.ApplyFloatingCapsuleConfig();
            return DecorateConfig(next);
        }

        private Dictionary<string, object> DecorateConfig(Dictionary<string, object> value)
        {
            value.Remove("theme_accent");
            value["visual_mode"] = "normal"; // 兼容旧版配置字段。
            value["scene_theme"] = form.NormalizeThemeSelection(JsonUtil.StringValue(value.ContainsKey("scene_theme") ? value["scene_theme"] : null, "none"));
            value["submission_echo"] = SubmissionEchoEnabled(value);
            object rawTemplates;
            List<Dictionary<string, object>> templates = NormalizeAiPromptTemplates(
                value.TryGetValue("ai_prompt_templates", out rawTemplates) ? rawTemplates : null).ToList();
            value["ai_prompt_templates"] = templates.ToArray();
            object rawLastTemplate;
            string lastTemplateId = value.TryGetValue("ai_last_prompt_template_id", out rawLastTemplate)
                ? JsonUtil.StringValue(rawLastTemplate, "").Trim() : "";
            if (!templates.Any(template => String.Equals(
                JsonUtil.StringValue(template["id"], ""), lastTemplateId, StringComparison.Ordinal)))
                lastTemplateId = JsonUtil.StringValue(templates[0]["id"], DefaultAiPromptTemplateId);
            value["ai_last_prompt_template_id"] = lastTemplateId;
            value.Remove("update_endpoint");
            value.Remove("update_manifest_url");
            value.Remove("auto_check_updates");
            value["startup_enabled"] = desktop.IsStartupEnabled();
            object rawStartTab;
            string startTab = value.TryGetValue("default_start_tab", out rawStartTab)
                ? JsonUtil.StringValue(rawStartTab, "device").Trim().ToLowerInvariant() : "device";
            value["default_start_tab"] = startTab == "pc-desktop" ? "pc-desktop" : "device";
            value["screenshot_output_dir"] = screenshot.OutputDirectory;
            value["analysis_endpoint_mode"] = form.AnalysisEndpointSelection;
            value["analysis_endpoint_effective_mode"] = form.AnalysisEndpointEffectiveMode;
            value["analysis_endpoint"] = form.AnalysisEndpoint;
            string[] submitterEndpoints = SubmitterStatsEndpoints(value);
            value["submitter_stats_endpoints"] = submitterEndpoints;
            value["submitter_stats_enabled"] = SubmissionSubmitter.ShouldReportForEndpoint(form.AnalysisEndpoint, submitterEndpoints);
            value["packaged_application"] = form.PackagedApplication;
            value["current_version"] = ApplicationVersion.Current;
            value["ui_scale"] = form.UiScaleSetting;
            value["effective_ui_scale"] = Math.Round(form.EffectiveUiScale, 2);
            value["floating_ball_enabled"] = value.ContainsKey("floating_ball_enabled")
                ? JsonUtil.BoolValue(value["floating_ball_enabled"], true) : true;
            string ballSide = value.ContainsKey("floating_ball_side")
                ? JsonUtil.StringValue(value["floating_ball_side"], "right").Trim().ToLowerInvariant() : "right";
            value["floating_ball_side"] = ballSide == "left" ? "left" : "right";
            double ballRatio = 0.46;
            if (value.ContainsKey("floating_ball_y_ratio") && value["floating_ball_y_ratio"] != null)
            {
                double parsedRatio;
                if (Double.TryParse(Convert.ToString(value["floating_ball_y_ratio"], CultureInfo.InvariantCulture),
                    NumberStyles.Float, CultureInfo.InvariantCulture, out parsedRatio) &&
                    !Double.IsNaN(parsedRatio) && !Double.IsInfinity(parsedRatio))
                {
                    ballRatio = Math.Max(0.08, Math.Min(0.88, parsedRatio));
                }
            }
            value["floating_ball_y_ratio"] = Math.Round(ballRatio, 4);
            value["floating_ball_screen"] = value.ContainsKey("floating_ball_screen")
                ? JsonUtil.StringValue(value["floating_ball_screen"], "").Trim() : "";
            value.Remove("debug_mode_unlocked");
            value["debug_version_editable"] = sessionDebugMode;
            object rawSeparateScreen;
            value["separate_screen_mode"] = value.TryGetValue("separate_screen_mode", out rawSeparateScreen) &&
                JsonUtil.BoolValue(rawSeparateScreen, true);
            return value;
        }

        private static bool SubmissionEchoEnabled(Dictionary<string, object> value)
        {
            object raw;
            return !value.TryGetValue("submission_echo", out raw) || raw == null || JsonUtil.BoolValue(raw, true);
        }

        private static readonly string[] DefaultSubmitterStatsEndpoints = new[]
        {
            "*"
        };

        private static string[] SubmitterStatsEndpoints(Dictionary<string, object> value)
        {
            object raw;
            if (value != null && value.TryGetValue("submitter_stats_endpoints", out raw) && raw != null)
            {
                string[] configured = SubmissionSubmitter.NormalizeEndpointList(raw);
                // 兼容老版本 config.json 中遗留的空数组 []，自动回退为全量开启（紧急关闭请使用环境变量 IRIS_SUBMITTER_STATS_ENDPOINTS=off）。
                if (configured.Length > 0) return configured;
            }
            return DefaultSubmitterStatsEndpoints;
        }

        private Dictionary<string, object> SetDebugVersion(string version)
        {
            string next = ApplicationVersion.SetDebugVersion(version, sessionDebugMode);
            return new Dictionary<string, object>
            {
                { "ok", true }, { "current_version", next }
            };
        }

        private Dictionary<string, object> EnableDebugMode()
        {
            sessionDebugMode = true;
            Dictionary<string, object> result = DecorateConfig(config.Get());
            result["ok"] = true;
            result["message"] = "调试模式已开启";
            return result;
        }

        private Dictionary<string, object> DisableDebugMode()
        {
            sessionDebugMode = false;
            Dictionary<string, object> result = DecorateConfig(config.Get());
            result["ok"] = true;
            result["message"] = "调试模式已关闭";
            return result;
        }

        private Dictionary<string, object> ReleaseTokenSettings(bool save, string token)
        {
            if (!sessionDebugMode) return new Dictionary<string, object> {
                { "ok", false }, { "message", "仅调试模式可查看或修改测试包令牌配置" }
            };
            return save ? releases.SaveToken(token) : releases.GetTokenSettings();
        }

        private void ConfigureAutomaticMonitor(Dictionary<string, object> settings)
        {
            object raw;
            settings.TryGetValue("android_log_apps", out raw);
            devices.ConfigureAutomaticMonitor(NormalizeLogApps(raw)
                .Select(item => JsonUtil.StringValue(item["package"], "")));
        }

        // 若启动时因默认停留在 PC 页而未启用手机监听，则在首次查询设备时懒启动跟踪与监控工具。
        private object GetAndroidDevices(string serial, bool forceDetails)
        {
            lock (phoneMonitoringGate)
            {
                if (!phoneMonitoringEnabled)
                {
                    phoneMonitoringEnabled = true;
                    devices.StartDeviceTracking();
                    ConfigureAutomaticMonitor(config.Get());
                    form.ActivatePhoneTools();
                }
            }
            return devices.GetDevices(serial, forceDetails);
        }

        // 优先保留用户已配置的应用显示名，同时将设备新解析出的应用名回写缓存以减少重复识别。
        private Dictionary<string, object> GetAndroidLogApps(string serial)
        {
            Dictionary<string, object> current = config.Get();
            object raw;
            List<Dictionary<string, object>> configured = current.TryGetValue("android_log_apps", out raw)
                ? NormalizeLogApps(raw)
                : new List<Dictionary<string, object>>();
            Dictionary<string, string> configuredNames = configured.ToDictionary(
                item => JsonUtil.StringValue(item["package"], ""),
                item => JsonUtil.StringValue(item["name"], ""),
                StringComparer.OrdinalIgnoreCase);
            Dictionary<string, object> detected = devices.GetLogApplications(serial, configuredNames);
            object succeeded;
            if (!detected.TryGetValue("ok", out succeeded) || !JsonUtil.BoolValue(succeeded, false))
                return detected;

            object detectedApps;
            List<Dictionary<string, object>> applications = detected.TryGetValue("apps", out detectedApps)
                ? NormalizeLogApps(detectedApps)
                : new List<Dictionary<string, object>>();
            bool namesChanged = false;
            foreach (Dictionary<string, object> application in applications)
            {
                string packageName = JsonUtil.StringValue(application["package"], "");
                string detectedName = JsonUtil.StringValue(application["name"], packageName);
                string configuredName;
                if (configuredNames.TryGetValue(packageName, out configuredName) &&
                    !String.IsNullOrWhiteSpace(configuredName))
                    application["name"] = configuredName;
                else if (!String.Equals(detectedName, packageName, StringComparison.OrdinalIgnoreCase))
                {
                    configuredNames[packageName] = detectedName;
                    namesChanged = true;
                }
            }
            if (namesChanged)
            {
                Dictionary<string, object>[] cached = configuredNames
                    .OrderBy(item => item.Value, StringComparer.OrdinalIgnoreCase)
                    .Select(item => new Dictionary<string, object>
                    {
                        { "name", item.Value }, { "package", item.Key }
                    })
                    .ToArray();
                config.Update(new Dictionary<string, object> { { "android_log_apps", cached } });
            }
            detected["apps"] = applications.ToArray();
            detected["source"] = "device";
            devices.ConfigureAutomaticMonitor(applications.Select(item => JsonUtil.StringValue(item["package"], "")));
            return detected;
        }

        private static List<Dictionary<string, object>> NormalizeLogApps(object raw)
        {
            List<Dictionary<string, object>> applications = new List<Dictionary<string, object>>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            IEnumerable items = raw as IEnumerable;
            if (items == null || raw is string) return applications;
            foreach (object item in items)
            {
                Dictionary<string, object> value = item as Dictionary<string, object>;
                if (value == null) continue;
                object packageRaw;
                if (!value.TryGetValue("package", out packageRaw)) continue;
                string packageName = JsonUtil.StringValue(packageRaw, "").Trim();
                if (!Regex.IsMatch(packageName, @"^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$") || !seen.Add(packageName)) continue;
                object nameRaw;
                string name = value.TryGetValue("name", out nameRaw)
                    ? JsonUtil.StringValue(nameRaw, packageName).Trim()
                    : packageName;
                applications.Add(new Dictionary<string, object>
                {
                    { "name", name.Length > 0 ? name : packageName },
                    { "package", packageName }
                });
            }
            return applications;
        }

        // 校验并裁剪自定义提示词模板，同时将仍保留旧版默认文案的模板平滑升级为新版默认配置。
        private static List<Dictionary<string, object>> NormalizeAiPromptTemplates(object raw)
        {
            List<Dictionary<string, object>> templates = new List<Dictionary<string, object>>();
            HashSet<string> ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            IEnumerable items = raw as IEnumerable;
            if (items != null && !(raw is string))
            {
                foreach (object item in items)
                {
                    Dictionary<string, object> value = item as Dictionary<string, object>;
                    if (value == null) continue;
                    object idRaw;
                    object nameRaw;
                    object promptRaw;
                    string id = value.TryGetValue("id", out idRaw)
                        ? JsonUtil.StringValue(idRaw, "").Trim() : "";
                    string name = value.TryGetValue("name", out nameRaw)
                        ? JsonUtil.StringValue(nameRaw, "").Trim() : "";
                    string prompt = value.TryGetValue("prompt", out promptRaw)
                        ? JsonUtil.StringValue(promptRaw, "").Trim() : "";
                    if (!Regex.IsMatch(id, @"^[A-Za-z0-9._-]{1,64}$") || !ids.Add(id) ||
                        name.Length == 0 || prompt.Length == 0) continue;
                    if (String.Equals(id, DefaultAiPromptTemplateId, StringComparison.OrdinalIgnoreCase) &&
                        String.Equals(name, LegacyDefaultAiPromptTemplateName, StringComparison.Ordinal) &&
                        String.Equals(prompt, LegacyDefaultAiPrompt, StringComparison.Ordinal))
                    {
                        name = DefaultAiPromptTemplateName;
                        prompt = DefaultAiPrompt;
                    }
                    if (name.Length > 80) name = name.Substring(0, 80);
                    if (prompt.Length > 12000) prompt = prompt.Substring(0, 12000);
                    Dictionary<string, object> normalizedTemplate = new Dictionary<string, object>
                    {
                        { "id", id }, { "name", name }, { "prompt", prompt }
                    };
                    object projectNameRaw;
                    if (value.TryGetValue("project_name", out projectNameRaw) && projectNameRaw != null)
                    {
                        string projectName = JsonUtil.StringValue(projectNameRaw, "").Trim();
                        if (projectName.Length > 80) projectName = projectName.Substring(0, 80);
                        normalizedTemplate["project_name"] = projectName;
                    }
                    templates.Add(normalizedTemplate);
                    if (templates.Count >= 20) break;
                }
            }
            if (templates.Count == 0)
            {
                templates.Add(new Dictionary<string, object>
                {
                    { "id", DefaultAiPromptTemplateId },
                    { "name", DefaultAiPromptTemplateName },
                    { "prompt", DefaultAiPrompt }
                });
            }
            return templates;
        }

        private Dictionary<string, object> CopyScreenshot(object[] args)
        {
            return screenshot.CopyImage(form.MainWindowHandle, form.CurrentScreenshot, StringArg(args, 4), StringArg(args, 0),
                StringArg(args, 1), Arg(args, 2), Arg(args, 3));
        }

        private Dictionary<string, object> SetStartup(bool enabled)
        {
            try
            {
                desktop.SetStartupEnabled(enabled);
                config.Update(new Dictionary<string, object> { { "startup_enabled", enabled } });
                return new Dictionary<string, object> { { "ok", true }, { "enabled", enabled } };
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        private Dictionary<string, object> OpenUrl(string url)
        {
            if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                return Result(false, "只允许打开 http/https 链接");
            try
            {
                desktop.OpenTarget(url);
                return Ok();
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        private Dictionary<string, object> OpenDingTalkContact(string url)
        {
            if (!DingTalkContactUrls.Contains(url))
                return Result(false, "不支持的钉钉联系人");
            try
            {
                desktop.OpenCustomUri(url);
                return Ok();
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        private Dictionary<string, object> OpenSubmissionImage(string requestedPath)
        {
            try
            {
                string path = Path.GetFullPath((requestedPath ?? "").Trim());
                string extension = Path.GetExtension(path).ToLowerInvariant();
                if (extension != ".png" && extension != ".jpg" && extension != ".jpeg")
                    throw new InvalidOperationException("图片格式不受支持");
                FileInfo file = new FileInfo(path);
                if (!file.Exists) throw new FileNotFoundException("图片不存在", path);
                if (file.Length == 0 || file.Length > 10L * 1024L * 1024L)
                    throw new InvalidOperationException("图片大小异常");
                using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (Image ignored = Image.FromStream(input, true, true)) { }
                desktop.OpenTarget(path);
                return new Dictionary<string, object> { { "ok", true }, { "path", path } };
            }
            catch (Exception exception)
            {
                return Result(false, "无法用系统图片查看器打开图片：" + exception.Message);
            }
        }

        private Dictionary<string, object> OpenMonitorFrame(string dataUrl, double second)
        {
            string path = "";
            try
            {
                dataUrl = (dataUrl ?? "").Trim();
                int separator = dataUrl.IndexOf(',');
                if (separator <= 0 || separator > 128 ||
                    !dataUrl.Substring(0, separator).StartsWith("data:image/", StringComparison.OrdinalIgnoreCase) ||
                    dataUrl.Substring(0, separator).IndexOf(";base64", StringComparison.OrdinalIgnoreCase) < 0)
                    throw new InvalidOperationException("没有可展示的当前帧图片");
                byte[] encoded = Convert.FromBase64String(dataUrl.Substring(separator + 1));
                if (encoded.Length == 0 || encoded.Length > MaxMonitorFrameBytes)
                    throw new InvalidOperationException("当前帧图片大小异常");

                string directory = MonitorFrameDirectory();
                Directory.CreateDirectory(directory);
                path = Path.Combine(directory, "defect_frame_" +
                    DateTime.Now.ToString("yyyyMMdd_HHmmss", CultureInfo.InvariantCulture) + "_" +
                    Math.Round(Math.Max(0, second), 1).ToString("0.0", CultureInfo.InvariantCulture) +
                    "s.png");
                File.WriteAllBytes(path, encoded);
                PruneMonitorFrames(directory);
                desktop.OpenTarget(path);
                return new Dictionary<string, object> { { "ok", true }, { "path", path } };
            }
            catch (Exception exception)
            {
                if (path.Length > 0) try { File.Delete(path); } catch { }
                return Result(false, "无法用系统图片查看器打开当前帧：" + exception.Message);
            }
        }

        // 系统图片查看器需要打开磁盘上的真实文件，因此只保留最近几张快照避免目录膨胀。
        private static void PruneMonitorFrames(string directory)
        {
            try
            {
                FileInfo[] files = new DirectoryInfo(directory).GetFiles("defect_frame_*.png");
                if (files.Length <= MaxMonitorFrameFiles) return;
                foreach (FileInfo file in files.OrderByDescending(item => item.LastWriteTimeUtc)
                    .Skip(MaxMonitorFrameFiles))
                {
                    try { file.Delete(); } catch { }
                }
            }
            catch { }
        }

        // 提交前重新向服务端校验任务状态、修订号与禅道用户列表，防止前端缓存过期导致误提单。
        private Dictionary<string, object> ConfirmPcLogAnalysis(object[] args)
        {
            string submissionId = StringArg(args, 0);
            string requestId = StringArg(args, 1);
            int revision = IntArg(args, 2);
            string endpoint = StringArg(args, 3);
            int productId = IntArg(args, 7);
            string account = StringArg(args, 8);
            if (!Regex.IsMatch(submissionId, @"^iris-pc-[A-Za-z0-9._:-]{1,128}$") ||
                !SubmissionEchoEnabled(config.Get()))
                return Result(false, "PC 提单任务无效或提单回显已关闭");
            Dictionary<string, object> task = pcLogs.GetAnalysisStatus(submissionId, endpoint);
            if (!JsonUtil.BoolValue(task.ContainsKey("ok") ? task["ok"] : null, false)) return task;
            Dictionary<string, object> directory = zentao.GetUsers();
            if (!JsonUtil.BoolValue(directory.ContainsKey("ok") ? directory["ok"] : null, false)) return directory;
            object[] rawUsers = directory["users"] as object[] ?? new object[0];
            string error = PcLogService.ValidateConfirmation(task, rawUsers.Select(JsonUtil.AsDictionary),
                productId, account, revision);
            if (error.Length > 0) return Result(false, error);
            Dictionary<string, object> result = devices.ConfirmMonitorAnalysis(
                submissionId, "create_bug", requestId, revision, "", zentao.GetAccessToken(), endpoint,
                NullableStringListArg(args, 4), NullableStringArg(args, 5), NullableStringArg(args, 6));
            result["submission_source"] = "pc_log";
            result["submissionSource"] = "pc_log";
            return result;
        }

        private string MonitorFrameDirectory()
        {
            return Path.Combine(config.UserDirectory, "monitor_frames");
        }

        // 帧快照仅用于让系统图片查看器展示当前帧，提单确认完成后即可清理。
        internal void ClearMonitorFrames()
        {
            try
            {
                string directory = MonitorFrameDirectory();
                if (!Directory.Exists(directory)) return;
                foreach (string file in Directory.GetFiles(directory, "defect_frame_*.png"))
                {
                    try { File.Delete(file); } catch { }
                }
            }
            catch { }
        }

        private static object Arg(object[] args, int index) { return index < args.Length ? args[index] : null; }
        private static string StringArg(object[] args, int index) { return JsonUtil.StringValue(Arg(args, index), ""); }
        private static string NullableStringArg(object[] args, int index)
        {
            return index < args.Length && args[index] != null ? JsonUtil.StringValue(args[index], "") : null;
        }
        private static double DoubleArg(object[] args, int index) { return JsonUtil.DoubleValue(Arg(args, index), 0); }
        private static int IntArg(object[] args, int index) { return JsonUtil.IntValue(Arg(args, index), 0); }
        private static bool BoolArg(object[] args, int index) { return JsonUtil.BoolValue(Arg(args, index), false); }
        private static Dictionary<string, object> DictionaryArg(object[] args, int index) { return JsonUtil.AsDictionary(Arg(args, index)); }
        private static IEnumerable<string> StringListArg(object[] args, int index)
        {
            IEnumerable values = Arg(args, index) as IEnumerable;
            if (values == null || Arg(args, index) is string) return new string[0];
            return values.Cast<object>().Select(value => JsonUtil.StringValue(value, "")).Where(value => value.Length > 0).ToArray();
        }
        private static IEnumerable<string> NullableStringListArg(object[] args, int index)
        {
            return index < args.Length && args[index] != null ? StringListArg(args, index) : null;
        }
        private static IEnumerable<Dictionary<string, object>> DictionaryListArg(object[] args, int index)
        {
            IEnumerable values = Arg(args, index) as IEnumerable;
            if (values == null || Arg(args, index) is string)
                return new Dictionary<string, object>[0];
            return values.Cast<object>()
                .Select(JsonUtil.AsDictionary)
                .Where(value => value.Count > 0)
                .ToArray();
        }
        private static int Clamp(int value, int minimum, int maximum) { return Math.Max(minimum, Math.Min(maximum, value)); }
        private static Dictionary<string, object> Ok() { return new Dictionary<string, object> { { "ok", true } }; }
        private static Dictionary<string, object> Result(bool ok, string message) { return new Dictionary<string, object> { { "ok", ok }, { "message", message } }; }
    }
}
