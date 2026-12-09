using System;
using System.IO;

namespace DeskFlow.Native
{
    /// <summary>
    /// 原生宿主进程级诊断日志入口：统一串行化写入本地数据目录下的 native.log。
    /// </summary>
    internal static class NativeLog
    {
        private static readonly object Gate = new object();
        private static string directoryPath = new WindowsPlatformPaths().LocalDataDirectory;
        private static string logPath = Path.Combine(directoryPath, "native.log");

        /// <summary>
        /// 获取当前日志文件的完整路径。
        /// </summary>
        internal static string PathName { get { return logPath; } }

        /// <summary>
        /// 重新指定本地日志目录，用于在平台路径初始化后切换至最终数据目录。
        /// </summary>
        internal static void Configure(string localDataDirectory)
        {
            if (String.IsNullOrWhiteSpace(localDataDirectory)) return;
            lock (Gate)
            {
                directoryPath = Path.GetFullPath(localDataDirectory);
                logPath = Path.Combine(directoryPath, "native.log");
            }
        }

        /// <summary>
        /// 在进程内锁保护下向 native.log 写入一条文本日志。
        /// </summary>
        internal static void Write(string message)
        {
            lock (Gate) DiagnosticLog.Write(logPath, message);
        }

        /// <summary>
        /// 记录结构化事件，自动对详情对象进行脱敏并序列化为 JSON。
        /// </summary>
        internal static void Event(string name, object details)
        {
            Write(name + " " + LogRedactor.Serialize(details));
        }
    }
}
