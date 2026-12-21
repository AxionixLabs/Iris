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
