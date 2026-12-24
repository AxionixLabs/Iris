using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Iris.Native
{
    // 仅诊断版开启。Chromium 的文件包含整个浏览器的错误，不能直接合并进 native.log。
    internal sealed class ChromiumGpuLog : IDisposable
    {
        private const int MaxBytes = 128 * 1024;
        private readonly object gate = new object();
        private readonly string path;
        private readonly Timer timer;
        private bool disposed, reportedError, observed;
        private static readonly Regex Restart = new Regex(
            @"Restarting GPU process due to unrecoverable error|GPU process exited unexpectedly|context (?:is )?lost|DXGI_ERROR_",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(50));
        private static readonly Regex Entry = new Regex(
            @"^\[(\d+):\d+:(\d{4}/\d{6}\.\d+):(?:ERROR|FATAL):([^\]]{1,220})\]\s*(.+)$",
            RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(50));
        private static readonly Regex Graphics = new Regex(
            @"(?:^|[\\/])(?:gpu|gl|viz|angle|d3d11|d3d12|dxgi|direct_composition|skia|shared_image|swap_chain|dawn|vulkan)(?:[\\/_.]|$)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(50));

        private ChromiumGpuLog(string path)
        {
            this.path = path;
            timer = new Timer(Read, null, 2000, 5000);
        }

        internal static ChromiumGpuLog Configure(string userData, List<string> arguments)
        {
            if (!File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "iris-gpu-diagnostics.flag"))) return null;
            try
            {
                string path = Path.Combine(userData, "iris-chromium-errors.tmp");
                using (File.Create(path)) { }
                var log = new ChromiumGpuLog(path);
                arguments.Add("--enable-logging");
                arguments.Add("--log-level=2");
                arguments.Add("--log-file=\"" + path + "\"");
                bool softwareCanvas = arguments.Contains("--disable-accelerated-2d-canvas");
                NativeLog.Event("webview.chromium.options", new { softwareCanvas });
                NativeLog.Write("webview.chromium.enabled");
                return log;
            }
            catch (Exception e)
            {
                NativeLog.Write("webview.chromium.unavailable " + e.GetType().Name);
                return null;
            }
        }

        internal void OnFailure()
        {
            // 给浏览器进程留出转写 GPU 子进程错误的时间，不阻塞窗口线程。
            try { timer.Change(350, 5000); } catch (ObjectDisposedException) { }
        }

        internal static string Filter(string line)
        {
            if (line.Length > 4096) return null;
            Match m = Entry.Match(line);
            if (!m.Success) return null;
            string source = m.Groups[3].Value;
            string message = m.Groups[4].Value;
            if (!Graphics.IsMatch(source) && !Restart.IsMatch(message))
                return null;
            if (message.IndexOf("://", StringComparison.Ordinal) >= 0 || message.Contains(":\\") ||
                message.IndexOf("data:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                message.IndexOf("file:", StringComparison.OrdinalIgnoreCase) >= 0 ||
                source.IndexOf("CONSOLE", StringComparison.OrdinalIgnoreCase) >= 0 ||
                source.Contains(":\\") || source.Contains("://")) return null;
            if (message.Length > 600) message = message.Substring(0, 600);
            return m.Groups[1].Value + " " + m.Groups[2].Value + " " + source + " " + LogRedactor.Redact(message);
        }

        private void Read(object state)
        {
            lock (gate)
            {
                if (disposed) return;
                try
                {
                    string text;
                    using (var file = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete))
                    {
                        long length = file.Length;
                        if (length == 0) return;
                        file.Position = Math.Max(0, length - MaxBytes);
                        using (var reader = new BinaryReader(file, Encoding.UTF8, true))
                            text = Encoding.UTF8.GetString(reader.ReadBytes((int)(length - file.Position)));
                        // 保留正在写入的尾行，等下一轮读完。
                        if (file.Length != length || !text.EndsWith("\n", StringComparison.Ordinal)) return;
                        file.SetLength(0);
                    }
                    if (!observed) { NativeLog.Write("webview.chromium.receiving"); observed = true; }
                    var entries = new Queue<string>();
                    string important = null;
                    using (var reader = new StringReader(text))
                    {
                        string line;
                        while ((line = reader.ReadLine()) != null)
                        {
                            string entry = Filter(line);
                            if (entry == null) continue;
                            if (entry.IndexOf("Restarting GPU process due to unrecoverable error", StringComparison.Ordinal) >= 0)
                                important = entry;
                            if (entries.Count >= 32) entries.Dequeue();
                            entries.Enqueue(entry);
                        }
                    }
                    if (important != null && !entries.Contains(important)) entries.Enqueue(important);
                    if (entries.Count > 0) NativeLog.Event("webview.chromium.gpu", entries);
                    reportedError = false;
                }
                catch (Exception e)
                {
                    if (!reportedError) NativeLog.Write("webview.chromium.read_failed " + e.GetType().Name);
                    reportedError = true;
                }
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                timer.Dispose();
                Read(null);
                disposed = true;
                try { File.Delete(path); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
        }
    }
}
