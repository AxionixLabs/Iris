using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    /// <summary>
    /// 管理应用当前版本号的读取，以及调试模式下的本地版本覆盖。
    /// </summary>
    internal static class ApplicationVersion
    {
        private const string FallbackVersion = "0.0.0";

        /// <summary>
        /// 获取当前运行目录 version.json 中记录的版本号；若文件缺失或解析失败则回退到默认版本。
        /// </summary>
        internal static string Current
        {
            get
            {
                Dictionary<string, object> value = Read();
                object raw;
                string version = value.TryGetValue("version", out raw) && raw != null
                    ? Convert.ToString(raw).Trim() : "";
                return String.IsNullOrWhiteSpace(version) ? FallbackVersion : version;
            }
        }

        /// <summary>
        /// 判断当前程序集是否包含允许调试修改版本号的元数据标记。
        /// </summary>
        internal static bool DebugVersionEditable
        {
            get
            {
                return typeof(ApplicationVersion).Assembly
                    .GetCustomAttributes(typeof(AssemblyMetadataAttribute), false)
                    .Cast<AssemblyMetadataAttribute>()
                    .Any(attribute => String.Equals(attribute.Key, "DeskFlowDebugVersionEditable", StringComparison.Ordinal) &&
                        String.Equals(attribute.Value, "true", StringComparison.OrdinalIgnoreCase));
            }
        }

        /// <summary>
        /// 在调试模式下设置版本号（默认需程序集开启调试可编辑标记）。
        /// </summary>
        internal static string SetDebugVersion(string requestedVersion)
        {
            return SetDebugVersion(requestedVersion, false);
        }

        /// <summary>
        /// 在程序集标记允许或用户显式解锁调试模式时，校验并覆盖写入本地版本号。
        /// </summary>
        internal static string SetDebugVersion(string requestedVersion, bool userUnlocked)
        {
            Dictionary<string, object> value = Read();
            if (!DebugVersionEditable && !userUnlocked)
                throw new InvalidOperationException("调试模式未开启，不能修改版本号");
            string version = Normalize(requestedVersion);
            value["version"] = version;
            Write(value);
            return version;
        }

        /// <summary>
        /// 校验版本号长度、字符集与语义核心段格式，防止写入非法版本导致更新比对异常。
        /// </summary>
        private static string Normalize(string value)
        {
            string version = (value ?? "").Trim();
            if (version.Length == 0 || version.Length > 32 || version.Any(character =>
                !Char.IsLetterOrDigit(character) && character != '.' && character != '-' && character != '_' && character != '+'))
                throw new ArgumentException("版本号格式无效");
            string core = version.Split('-')[0].Split('+')[0];
            int dots = core.Count(character => character == '.');
            string normalizedCore = dots == 0 ? core + ".0.0" : (dots == 1 ? core + ".0" : core);
            Version parsed;
            if (!Version.TryParse(normalizedCore, out parsed)) throw new ArgumentException("版本号格式无效");
            return version;
        }

        private static string VersionPath
        {
            get { return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "version.json"); }
        }

        private static Dictionary<string, object> Read()
        {
            try
            {
                if (!File.Exists(VersionPath)) return new Dictionary<string, object>();
                return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(VersionPath))
                    ?? new Dictionary<string, object>();
            }
            catch { return new Dictionary<string, object>(); }
        }

        /// <summary>
        /// 通过先写临时文件再替换的方式原子更新 version.json，避免写入中断损坏版本文件。
        /// </summary>
        private static void Write(Dictionary<string, object> value)
        {
            string content = new JavaScriptSerializer().Serialize(value);
            string temporary = VersionPath + ".new-" + Guid.NewGuid().ToString("N");
            File.WriteAllText(temporary, content);
            try
            {
                if (File.Exists(VersionPath))
                {
                    string backup = VersionPath + ".bak";
                    File.Replace(temporary, VersionPath, backup, true);
                    try { File.Delete(backup); } catch { }
                }
                else File.Move(temporary, VersionPath);
            }
            finally { if (File.Exists(temporary)) try { File.Delete(temporary); } catch { } }
        }
    }
}
