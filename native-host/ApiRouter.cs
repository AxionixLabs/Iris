using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace DeskFlow.Native
{
    internal sealed class ApiRouter
    {
        private static readonly HashSet<string> AllowedConfig = new HashSet<string>(new[]
        {
            "hotkey", "screenshot_hotkey", "clipboard_hotkey", "clipboard_history_limit",
            "clipboard_history_width", "screenshot_history_height", "window_width", "window_height",
            "window_opacity", "theme", "screenshot_output_dir", "dev_mode",
            "android_log_apps",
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
        private readonly ZentaoConfigService zentao;

        internal ApiRouter(MainForm owner, ConfigStore configStore, ClipboardService clipboardService,
            ScreenshotService screenshotService, LauncherService launcherService, AndroidDeviceService deviceService)
        {
            form = owner;
            config = configStore;
            clipboard = clipboardService;
            screenshot = screenshotService;
            launcher = launcherService;
            devices = deviceService;
            zentao = new ZentaoConfigService(configStore.UserDirectory);
        }

        internal object Invoke(string method, object[] args)
        {
            args = args ?? new object[0];
            switch (method)
            {
                case "get_config": return GetConfig();
                case "save_config": return SaveConfig(DictionaryArg(args, 0));
                case "get_zentao_config": return zentao.Get();
                case "validate_zentao_config": return zentao.Validate(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2));
                case "save_zentao_config": return zentao.Save(
                    StringArg(args, 0), StringArg(args, 1), StringArg(args, 2));
                case "check_zentao_session": return zentao.CheckSession();
                case "reconnect_zentao_session": return zentao.ReconnectSession();
                case "get_zentao_catalog": return zentao.GetCatalog();
                case "sync_zentao_catalog": return zentao.SyncCatalog();
                case "set_window_opacity": return SetOpacity(Arg(args, 0));
                case "choose_screenshot_output_dir": return form.ChooseScreenshotOutputDirectory();
                case "search_items": return launcher.Search(StringArg(args, 0));
                case "launch_item": return launcher.Launch(StringArg(args, 0));
                case "get_android_devices": return devices.GetDevices();
                case "get_device_tool_state": return devices.GetState();
                case "get_android_log_apps": return GetAndroidLogApps(StringArg(args, 0));
                case "get_android_log_records": return devices.GetLogRecords(StringArg(args, 0));
                case "delete_android_log_records": return devices.DeleteLogRecords(
                    StringArg(args, 0), StringListArg(args, 1));
                case "prepare_android_log_record_analysis": return devices.PrepareLogRecordAnalysis(
                    StringArg(args, 0), StringArg(args, 1));
                case "start_android_screen_mirror": return form.StartAndroidScreenMirror(
                    StringArg(args, 0), DoubleArg(args, 1), DoubleArg(args, 2), DoubleArg(args, 3), DoubleArg(args, 4),
                    DoubleArg(args, 5), DoubleArg(args, 6));
                case "get_android_screen_mirror_state": return form.GetAndroidScreenMirrorState(StringArg(args, 0));
                case "stop_android_screen_mirror": return form.StopAndroidScreenMirror(StringArg(args, 0));
                case "start_android_log": return devices.StartLog(StringArg(args, 0), StringArg(args, 1));
                case "stop_android_log": return devices.StopLog();
                case "start_android_recording": return form.StartAndroidRecording(StringArg(args, 0));
                case "stop_android_recording": return form.StopAndroidRecording();
                case "start_android_monitor": return devices.StartMonitor(
                    StringArg(args, 0), StringArg(args, 1), StringListArg(args, 2));
                case "stop_android_monitor": return devices.StopMonitor();
                case "discard_android_monitor": return devices.DiscardMonitor(StringArg(args, 0));
                case "keep_android_monitor": return devices.KeepMonitor(StringArg(args, 0));
                case "submit_android_monitor_analysis": return devices.SubmitMonitorAnalysis(
                    StringArg(args, 0), DoubleArg(args, 1), StringArg(args, 2), StringArg(args, 3),
                    StringArg(args, 4), StringArg(args, 5), StringArg(args, 6), StringArg(args, 7), StringArg(args, 8),
                    BoolArg(args, 9), IntArg(args, 10), StringArg(args, 11), zentao.GetAccessToken());
                case "get_android_monitor_analysis": return devices.GetMonitorAnalysis(StringArg(args, 0));
                case "submit_android_log_record_analysis": return devices.SubmitLogRecordAnalysis(
                    StringArg(args, 0), StringArg(args, 1), DoubleArg(args, 2), StringArg(args, 3),
                    StringArg(args, 4), StringArg(args, 5), StringArg(args, 6), StringArg(args, 7),
                    StringArg(args, 8), StringArg(args, 9), BoolArg(args, 10), IntArg(args, 11),
                    StringArg(args, 12), zentao.GetAccessToken());
                case "open_device_output_dir": return devices.OpenOutputDirectory();
                case "get_clipboard_history": return clipboard.Search(StringArg(args, 0));
                case "copy_clipboard_item": return clipboard.Copy(StringArg(args, 0));
                case "clear_clipboard_history": return clipboard.Clear();
                case "take_screenshot": return form.CaptureScreenshot(true);
                case "get_pending_screenshot": return form.GetPendingScreenshot();
                case "get_screenshot_history": return screenshot.GetHistory();
                case "get_screenshot_history_item": return screenshot.GetHistoryItem(StringArg(args, 0));
                case "delete_screenshot_history": return screenshot.DeleteHistory(StringArg(args, 0));
                case "close_screenshot": return form.CloseScreenshot(BoolArg(args, 0));
                case "save_screenshot": return screenshot.SaveImageData(StringArg(args, 0));
                case "copy_screenshot": return CopyScreenshot(args);
                case "set_startup": return SetStartup(BoolArg(args, 0));
                case "open_url": return OpenUrl(StringArg(args, 0));
                case "minimize_window": form.MinimizeDeskFlow(); return Ok();
                case "close_window": form.HideDeskFlow(); return Ok();
                case "quit_app": form.QuitApplication(); return Ok();
                default: throw new MissingMethodException("Unknown API method: " + method);
            }
        }

        private Dictionary<string, object> GetConfig()
        {
            Dictionary<string, object> value = config.Get();
            value["startup_enabled"] = StartupEnabled();
            value["screenshot_output_dir"] = screenshot.OutputDirectory;
            return value;
        }

        private Dictionary<string, object> SaveConfig(Dictionary<string, object> patch)
        {
            Dictionary<string, object> safe = patch
                .Where(pair => AllowedConfig.Contains(pair.Key))
                .ToDictionary(pair => pair.Key, pair => pair.Value);

            foreach (string key in new[] { "font_app_title_size", "font_feature_title_size", "font_feature_body_size", "font_description_size" })
                if (safe.ContainsKey(key)) safe[key] = Clamp(JsonUtil.IntValue(safe[key], 12), 8, 48);
            foreach (string key in new[] { "clipboard_history_width", "screenshot_history_height" })
                if (safe.ContainsKey(key)) safe[key] = Clamp(JsonUtil.IntValue(safe[key], 100), 60, 100);
            foreach (string key in new[] { "font_app_title_bold", "font_feature_title_bold", "font_feature_body_bold", "font_description_bold" })
                if (safe.ContainsKey(key)) safe[key] = JsonUtil.BoolValue(safe[key], false);

            if (safe.ContainsKey("theme"))
            {
                string theme = JsonUtil.StringValue(safe["theme"], "dark").ToLowerInvariant();
                if (theme != "dark" && theme != "light") safe.Remove("theme"); else safe["theme"] = theme;
            }
            if (safe.ContainsKey("window_opacity"))
                safe["window_opacity"] = form.SetWindowOpacity(safe["window_opacity"], false);
            if (safe.ContainsKey("screenshot_output_dir"))
                safe["screenshot_output_dir"] = screenshot.SetOutputDirectory(JsonUtil.StringValue(safe["screenshot_output_dir"], ""));

            Dictionary<string, object> next = config.Update(safe);
            if (safe.ContainsKey("hotkey") || safe.ContainsKey("screenshot_hotkey") || safe.ContainsKey("clipboard_hotkey"))
                form.ReloadHotkeys();
            if (safe.ContainsKey("theme")) form.ApplyCurrentBackdrop();
            return next;
        }

        private Dictionary<string, object> SetOpacity(object raw)
        {
            double value = form.SetWindowOpacity(raw, true);
            return new Dictionary<string, object> { { "ok", true }, { "window_opacity", value } };
        }

        private Dictionary<string, object> GetAndroidLogApps(string serial)
        {
            Dictionary<string, object> current = config.Get();
            object raw;
            List<Dictionary<string, object>> configured = current.TryGetValue("android_log_apps", out raw)
                ? NormalizeLogApps(raw)
                : new List<Dictionary<string, object>>();
            Dictionary<string, object> detected = devices.GetLogApplications(serial);
            object succeeded;
            if (!detected.TryGetValue("ok", out succeeded) || !JsonUtil.BoolValue(succeeded, false))
                return detected;

            object detectedApps;
            List<Dictionary<string, object>> applications = detected.TryGetValue("apps", out detectedApps)
                ? NormalizeLogApps(detectedApps)
                : new List<Dictionary<string, object>>();
            Dictionary<string, string> configuredNames = configured.ToDictionary(
                item => JsonUtil.StringValue(item["package"], ""),
                item => JsonUtil.StringValue(item["name"], ""),
                StringComparer.OrdinalIgnoreCase);
            foreach (Dictionary<string, object> application in applications)
            {
                string packageName = JsonUtil.StringValue(application["package"], "");
                string configuredName;
                if (configuredNames.TryGetValue(packageName, out configuredName) &&
                    !String.IsNullOrWhiteSpace(configuredName))
                    application["name"] = configuredName;
            }
            detected["apps"] = applications.ToArray();
            detected["source"] = "device";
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

        private Dictionary<string, object> CopyScreenshot(object[] args)
        {
            string source = StringArg(args, 0);
            string historyId = StringArg(args, 1);
            Dictionary<string, object> result = screenshot.CopyImage(source);
            object succeeded;
            if (!result.TryGetValue("ok", out succeeded) || !JsonUtil.BoolValue(succeeded, false)) return result;

            if (String.IsNullOrWhiteSpace(historyId))
            {
                Dictionary<string, object> pending = form.GetPendingScreenshot();
                object original;
                if (pending != null && pending.TryGetValue("data", out original))
                    historyId = screenshot.EnsureHistory(null, JsonUtil.StringValue(original, ""));
            }
            if (!String.IsNullOrWhiteSpace(historyId))
            {
                screenshot.MarkCopied(historyId, source, Arg(args, 2), Arg(args, 3));
                result["history_id"] = historyId;
            }
            return result;
        }

        private Dictionary<string, object> SetStartup(bool enabled)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey("Software\\Microsoft\\Windows\\CurrentVersion\\Run", true))
                {
                    if (key == null) throw new InvalidOperationException("无法打开开机启动注册表项");
                    if (enabled) key.SetValue("DeskFlow", "\"" + System.Windows.Forms.Application.ExecutablePath + "\"");
                    else key.DeleteValue("DeskFlow", false);
                }
                config.Update(new Dictionary<string, object> { { "startup_enabled", enabled } });
                return new Dictionary<string, object> { { "ok", true }, { "enabled", enabled } };
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        private static bool StartupEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey("Software\\Microsoft\\Windows\\CurrentVersion\\Run"))
                    return key != null && key.GetValue("DeskFlow") != null;
            }
            catch { return false; }
        }

        private static Dictionary<string, object> OpenUrl(string url)
        {
            if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                return Result(false, "只允许打开 http/https 链接");
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return Ok();
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        private static object Arg(object[] args, int index) { return index < args.Length ? args[index] : null; }
        private static string StringArg(object[] args, int index) { return JsonUtil.StringValue(Arg(args, index), ""); }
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
        private static int Clamp(int value, int minimum, int maximum) { return Math.Max(minimum, Math.Min(maximum, value)); }
        private static Dictionary<string, object> Ok() { return new Dictionary<string, object> { { "ok", true } }; }
        private static Dictionary<string, object> Result(bool ok, string message) { return new Dictionary<string, object> { { "ok", ok }, { "message", message } }; }
    }
}
