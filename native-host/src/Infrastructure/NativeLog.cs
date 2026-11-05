using System;
using System.IO;

namespace DeskFlow.Native
{
    internal static class NativeLog
    {
        private static readonly object Gate = new object();
        private static string directoryPath = new WindowsPlatformPaths().LocalDataDirectory;
        private static string logPath = Path.Combine(directoryPath, "native.log");

        internal static string PathName { get { return logPath; } }

        internal static void Configure(string localDataDirectory)
        {
            if (String.IsNullOrWhiteSpace(localDataDirectory)) return;
            lock (Gate)
            {
                directoryPath = Path.GetFullPath(localDataDirectory);
                logPath = Path.Combine(directoryPath, "native.log");
            }
        }

        internal static void Write(string message)
        {
            try
            {
                lock (Gate)
                {
                    Directory.CreateDirectory(directoryPath);
                    if (File.Exists(logPath) && new FileInfo(logPath).Length > 1024 * 1024)
                        File.WriteAllText(logPath, "");
                    File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine);
                }
            }
            catch { }
        }
    }
}
