using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Iris.Native
{
    internal sealed partial class AndroidDeviceService
    {
        private sealed class CachedAppVersion
        {
            internal string Version;
            internal DateTime Expires;
        }

        // 前台应用与 IMEI 分别由后台 RPC 读取，避免互相等待。
        internal Dictionary<string, object> GetDeviceInfo(string serial, bool readImeis)
        {
            if (IsIosDevice(serial)) return iosDeviceManager.GetDeviceInfo(serial, readImeis);
            string adb;
            var failure = ValidateDevice(serial, out adb);
            if (failure != null) return failure;
            long revision = deviceManager.Current.ConnectionRevisionOf(serial);
            var details = DetailsForConnection(serial, revision);
            if (details == null) return Result(false, "设备已断开");
            Func<string, string> shell = command =>
            {
                if (deviceManager.Current.ConnectionRevisionOf(serial) != revision) return null;
                var result = Run(adb, DeviceArgs(serial, "shell " + command), 4000);
                return result.ExitCode == 0 && !result.TimedOut ? result.Output : null;
            };
            var info = Result(true, "");
            if (readImeis)
                info["imeis"] = ReadImeis(details, shell);
            else
            {
                string package = ForegroundPackage(shell("dumpsys window windows"));
                if (package == "") package = ForegroundPackage(shell("dumpsys activity activities"));
                if (package != "")
                    info["foreground_app"] = IsTestPackage(package)
                        ? new { package, version = ReadAppVersion(details, package, shell) } : null;
            }
            if (revision != deviceManager.Current.ConnectionRevisionOf(serial))
                return Result(false, "设备连接已变化，请重新打开");
            return info;
        }

        internal Dictionary<string, object> GetSubmissionPrecondition(string serial, string templateName,
            IEnumerable<Dictionary<string, object>> configuredApps = null)
        {
            if (IsIosDevice(serial)) return iosDeviceManager.GetSubmissionPrecondition(serial, templateName, configuredApps);
            string normalizedTemplate = (templateName ?? "").Trim();
            if (String.IsNullOrEmpty(serial) || normalizedTemplate.Length == 0)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            string adb;
            var failure = ValidateDevice(serial, out adb);
            if (failure != null)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            long revision = deviceManager.Current.ConnectionRevisionOf(serial);
            var details = DetailsForConnection(serial, revision);
            if (details == null)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            Func<string, string> shell = command =>
            {
                if (deviceManager.Current.ConnectionRevisionOf(serial) != revision) return null;
                var result = Run(adb, DeviceArgs(serial, "shell " + command), 4000);
                return result.ExitCode == 0 && !result.TimedOut ? result.Output : null;
            };

            List<Dictionary<string, object>> appList = configuredApps != null
                ? configuredApps.Where(item => item != null).ToList()
                : new List<Dictionary<string, object>>();

            string osVersion = FormatSubmissionOsVersion(details, shell);
            if (osVersion.Length == 0)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            string[] installedPackages = ReadInstalledNeewerPackages(details, shell, appList);
            string matchedPackage = MatchTemplatePackage(normalizedTemplate, installedPackages, appList);
            if (matchedPackage.Length == 0)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            string testVersion = ReadAppVersion(details, matchedPackage, shell);
            if (testVersion.Length > 64) testVersion = testVersion.Substring(0, 64).Trim();
            if (revision != deviceManager.Current.ConnectionRevisionOf(serial))
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };
            if (testVersion.Length == 0 || osVersion.Length == 0)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "matched", true },
                { "packageName", matchedPackage },
                { "testVersion", testVersion },
                { "osVersion", osVersion }
            };
        }

        private string[] ReadInstalledNeewerPackages(DeviceDetails details, Func<string, string> shell,
            List<Dictionary<string, object>> configuredApps)
        {
            HashSet<string> extraPackages = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (Dictionary<string, object> app in configuredApps)
            {
                string pkg = Value(app, "package").Trim();
                if (pkg.Length > 0) extraPackages.Add(pkg);
            }

            lock (gate)
            {
                if (details.InstalledNeewerPackages != null && details.InstalledPackagesExpires > DateTime.UtcNow)
                    return details.InstalledNeewerPackages;
            }

            string output = shell("pm list packages");
            if (String.IsNullOrEmpty(output)) return new string[0];

            var list = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (Match match in Regex.Matches(output, @"(?m)^[ \t]*package:([A-Za-z0-9._-]+)"))
            {
                string pkg = match.Groups[1].Value.Trim();
                if (pkg.Length == 0 || !seen.Add(pkg)) continue;
                if (IsTestPackage(pkg) || extraPackages.Contains(pkg))
                    list.Add(pkg);
            }
            string[] result = list.ToArray();
            lock (gate)
            {
                details.InstalledNeewerPackages = result;
                details.InstalledPackagesExpires = DateTime.UtcNow.AddSeconds(60);
            }
            return result;
        }

        private static string MatchTemplatePackage(string templateName, string[] installedPackages,
            List<Dictionary<string, object>> configuredApps)
        {
            if (installedPackages == null || installedPackages.Length == 0) return "";
            HashSet<string> installedSet = new HashSet<string>(installedPackages, StringComparer.OrdinalIgnoreCase);

            // 1. 优先命中用户在 android_log_apps 中配置且名称完全匹配的已安装应用。
            foreach (Dictionary<string, object> app in configuredApps)
            {
                string name = Value(app, "name").Trim();
                string pkg = Value(app, "package").Trim();
                if (name.Length > 0 && pkg.Length > 0 &&
                    String.Equals(name, templateName, StringComparison.OrdinalIgnoreCase) &&
                    installedSet.Contains(pkg))
                {
                    return pkg;
                }
            }

            // 2. 提取模板名中的核心关键词（去除通用品牌词 neewer）。
            var keywords = new List<string>();
            foreach (Match token in Regex.Matches(templateName.ToLowerInvariant(), @"[a-z0-9]+"))
            {
                string word = token.Value;
                if (word.Length > 0 && word != "neewer") keywords.Add(word);
            }
            if (keywords.Count == 0) return "";
            string joinedKeywords = String.Concat(keywords.ToArray());

            string[] neewerPackages = installedPackages.Where(IsTestPackage).ToArray();
            if (neewerPackages.Length == 0) return "";

            // 3. 精确核心词匹配（可区分 Neewer Studio 与 Neewer Studio Tablet）。
            var exactMatches = new List<string>();
            foreach (string pkg in neewerPackages)
            {
                string core = ExtractPackageCoreKey(pkg);
                if (String.Equals(core, joinedKeywords, StringComparison.Ordinal))
                    exactMatches.Add(pkg);
            }
            if (exactMatches.Count == 1) return exactMatches[0];
            if (exactMatches.Count > 1) return "";

            // 4. 兜底关键词全包含匹配，仅在唯一命中 1 个包时采纳。
            var subsetMatches = new List<string>();
            foreach (string pkg in neewerPackages)
            {
                string lower = pkg.ToLowerInvariant();
                bool allFound = true;
                foreach (string keyword in keywords)
                {
                    if (lower.IndexOf(keyword, StringComparison.Ordinal) < 0)
                    {
                        allFound = false;
                        break;
                    }
                }
                if (allFound) subsetMatches.Add(pkg);
            }
            return subsetMatches.Count == 1 ? subsetMatches[0] : "";
        }

        private static string ExtractPackageCoreKey(string packageName)
        {
            var parts = new List<string>();
            foreach (string raw in (packageName ?? "").ToLowerInvariant().Split(new[] { '.', '_', '-' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (raw == "com" || raw == "cn" || raw == "org" || raw == "net" ||
                    raw == "app" || raw == "android" || raw == "neewer")
                {
                    continue;
                }
                string segment = raw.StartsWith("neewer", StringComparison.Ordinal) && raw.Length > 6
                    ? raw.Substring(6)
                    : raw;
                if (segment.Length > 0) parts.Add(segment);
            }
            return String.Concat(parts.ToArray());
        }

        private string FormatSubmissionOsVersion(DeviceDetails details, Func<string, string> shell)
        {
            string androidVersion;
            string manufacturer;
            string brand;
            string model;
            lock (gate)
            {
                androidVersion = (details.AndroidVersion ?? "").Trim();
                manufacturer = (details.Manufacturer ?? "").Trim();
                brand = (details.Brand ?? "").Trim();
                model = (details.Model ?? "").Replace('_', ' ').Trim();
            }
            if (androidVersion.Length == 0)
            {
                string raw = shell("getprop ro.build.version.release");
                androidVersion = (raw ?? "").Trim();
            }
            androidVersion = androidVersion.Replace("\r", "").Replace("\n", "").Replace("\0", "").Trim();
            if (androidVersion.Length == 0) return "";

            string osLabel = androidVersion.StartsWith("Android", StringComparison.OrdinalIgnoreCase)
                ? androidVersion
                : "Android " + androidVersion;

            string vendor = manufacturer.Length > 0 ? manufacturer : brand;
            string deviceName = model;
            if (vendor.Length > 0 && model.Length > 0 &&
                !model.StartsWith(vendor, StringComparison.OrdinalIgnoreCase))
            {
                deviceName = vendor + " " + model;
            }
            else if (deviceName.Length == 0)
            {
                deviceName = vendor;
            }
            deviceName = (deviceName ?? "").Replace("\r", "").Replace("\n", "").Replace("\0", "").Trim();

            string combined = deviceName.Length > 0 ? deviceName + " / " + osLabel : osLabel;
            if (combined.Length > 64) combined = osLabel;
            if (combined.Length > 64) combined = combined.Substring(0, 64).Trim();
            return combined;
        }

        private string ReadAppVersion(DeviceDetails details, string package, Func<string, string> shell)
        {
            Dictionary<string, CachedAppVersion> versions;
            lock (gate) versions = details.Versions;
            // 安装成功会更换缓存实例，安装前发出的慢查询无法写回新缓存。
            lock (versions)
            {
                CachedAppVersion cached;
                if (versions.TryGetValue(package, out cached) && cached.Expires > DateTime.UtcNow)
                    return cached.Version;
                string version = MatchValue(shell("dumpsys package " + package), @"(?m)^[ \t]*versionName=([^\r\n]+)").Trim();
                if (version != "")
                    versions[package] = new CachedAppVersion { Version = version, Expires = DateTime.UtcNow.AddSeconds(60) };
                return version;
            }
        }

        // 仅持有本次连接的独立锁，连续开关浮层共用一次查询。失败短暂退避后允许重试。
        private static string[] ReadImeis(DeviceDetails details, Func<string, string> shell)
        {
            lock (details.ImeiGate)
            {
                if (details.Imeis != null && (details.Imeis.Length > 0 || details.RetryImeiAt > DateTime.UtcNow))
                    return details.Imeis;
                var imeis = new List<string>();
                for (int phone = 0; phone < 2; phone++)
                {
                    string value = DecodeImei(shell("service call iphonesubinfo 4 i32 " + phone + " s16 com.android.shell"));
                    if (value != "" && !imeis.Contains(value)) imeis.Add(value);
                }
                if (imeis.Count == 0)
                {
                    string value = DecodeImei(shell("service call iphonesubinfo 1 s16 com.android.shell"));
                    if (value != "") imeis.Add(value);
                }
                details.Imeis = imeis.ToArray();
                details.RetryImeiAt = DateTime.UtcNow.AddSeconds(30);
                return details.Imeis;
            }
        }

        private static bool IsTestPackage(string package)
        {
            return package.IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        // 先确定焦点所属应用，再判断是否为测试包，避免命中后台或分屏中的其他应用。
        private static string ForegroundPackage(string dump)
        {
            foreach (string key in new[] { "mCurrentFocus", "topResumedActivity", "mResumedActivity", "ResumedActivity" })
            {
                string package = MatchValue(dump, @"(?m)^[ \t]*" + key +
                    @"[ \t]*[=:][^\r\n]*?[ \t{]([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)/");
                if (package != "") return package;
            }
            return "";
        }

        // 仅接受无异常、长度为 15 的 UTF-16 Parcel 字符串，过滤权限错误和其他标识符。
        private static string DecodeImei(string output)
        {
            var bytes = new List<byte>();
            foreach (Match line in Regex.Matches(output ?? "",
                @"(?im)^\s*0x([0-9a-f]{8}):[ \t]+((?:[0-9a-f]{8}\b[ \t]*){1,4})"))
            {
                if (Convert.ToUInt32(line.Groups[1].Value, 16) != bytes.Count) return "";
                foreach (Match word in Regex.Matches(line.Groups[2].Value, @"[0-9a-fA-F]{8}"))
                    bytes.AddRange(BitConverter.GetBytes(Convert.ToUInt32(word.Value, 16)));
                if (bytes.Count > 40) return "";
            }
            byte[] data = bytes.ToArray();
            if (data.Length != 40 || BitConverter.ToInt32(data, 0) != 0 || BitConverter.ToInt32(data, 4) != 15 ||
                BitConverter.ToUInt16(data, 38) != 0) return "";
            string value = Encoding.Unicode.GetString(data, 8, 30);
            if (!Regex.IsMatch(value, @"^[0-9]{15}$") || value.All(c => c == '0')) return "";
            int sum = 0;
            for (int i = 0; i < value.Length; i++)
            {
                int digit = (value[i] - '0') * (1 + i % 2);
                sum += digit > 9 ? digit - 9 : digit;
            }
            return sum % 10 == 0 ? value : "";
        }
    }
}
