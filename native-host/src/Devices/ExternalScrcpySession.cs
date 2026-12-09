using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;

namespace DeskFlow.Native
{
    /// <summary>
    /// 管理独立弹出的外部 scrcpy 桌面窗口会话（分离画面模式），负责进程启动、状态查询、退出通知与资源清理。
    /// </summary>
    internal sealed class ExternalScrcpySession : IDisposable
    {
        private readonly object gate = new object();
        private readonly string executable;
        private readonly string serial;
        private readonly string title;
        private readonly Action<Process> trackProcess;
        private readonly Action<ExternalScrcpySession, int> exitedHandler;
        private Process process;
        private string error = "";
        private bool disposed;

        internal ExternalScrcpySession(string executablePath, string deviceSerial, string windowTitle,
            Action<Process> processTracker, Action<ExternalScrcpySession, int> processExited)
        {
            executable = executablePath;
            serial = deviceSerial;
            title = String.IsNullOrWhiteSpace(windowTitle) ? "Android Device" : windowTitle.Trim();
            trackProcess = processTracker;
            exitedHandler = processExited;
        }

        internal string Serial { get { return serial; } }

        internal bool Active
        {
            get
            {
                lock (gate) return process != null && !HasExited(process);
            }
        }

        internal Dictionary<string, object> Start()
        {
            lock (gate)
            {
                if (disposed) return State(false, "分离画面会话已关闭");
                if (process != null && !HasExited(process)) return State(true, "分离画面已打开");
                try
                {
                    ProcessStartInfo info = new ProcessStartInfo(executable,
                        "--serial=" + Quote(serial) + " --no-audio --window-title=" + Quote("DeskFlow - " + title))
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    };
                    Process started = new Process { StartInfo = info, EnableRaisingEvents = true };
                    started.OutputDataReceived += LogOutput;
                    started.ErrorDataReceived += LogOutput;
                    started.Exited += OnExited;
                    process = started;
                    error = "";
                    // 通过统一启动器串行化同设备的 scrcpy 初始化过程，防止共享 jar 冲突。
                    ScrcpyProcessStarter.Start(started, serial, trackProcess);
                    if (HasExited(started)) throw new InvalidOperationException("scrcpy 服务连接失败");
                    NativeLog.Write("external scrcpy started serial=" + serial + " pid=" + started.Id);
                    return State(true, "分离画面已打开");
                }
                catch (Exception exception)
                {
                    error = exception.Message;
                    Process failed = process;
                    process = null;
                    try { if (failed != null) failed.Dispose(); } catch { }
                    NativeLog.Write("external scrcpy start failed serial=" + serial + " error=" + error);
                    return State(false, "无法打开分离画面：" + error);
                }
            }
        }

        internal Dictionary<string, object> GetState()
        {
            lock (gate)
            {
                bool active = process != null && !HasExited(process);
                return State(active, active ? "分离画面运行中" :
                    (error.Length > 0 ? "分离画面已退出：" + error : "分离画面未启动"));
            }
        }

        private Dictionary<string, object> State(bool active, string message)
        {
            int processId = 0;
            try { if (process != null && !process.HasExited) processId = process.Id; } catch { }
            return new Dictionary<string, object>
            {
                { "ok", active || error.Length == 0 },
                { "active", active },
                { "serial", serial },
                { "pid", processId },
                { "message", message },
                { "error", active ? "" : error }
            };
        }

        private void OnExited(object sender, EventArgs args)
        {
            Process exited = sender as Process;
            int exitCode = -1;
            try { exitCode = exited == null ? -1 : exited.ExitCode; } catch { }
            // Process 在其内部完成同步上下文中触发 Exited 事件。
            // 不可在此回调线程中直接等待 Start 持有的会话锁或释放进程，以免发生死锁，故投递到线程池异步处理。
            ThreadPool.QueueUserWorkItem(delegate
            {
                bool notify;
                lock (gate)
                {
                    notify = !disposed;
                    if (!disposed && exitCode != 0 && error.Length == 0)
                        error = "scrcpy 已退出（" + exitCode + "）";
                }
                NativeLog.Write("external scrcpy exited serial=" + serial + " code=" + exitCode);
                if (notify && exitedHandler != null)
                {
                    try { exitedHandler(this, exitCode); }
                    catch (Exception exception)
                    {
                        NativeLog.Write("external scrcpy exit handler failed serial=" + serial + " error=" + exception.Message);
                    }
                }
            });
        }

        private void LogOutput(object sender, DataReceivedEventArgs args)
        {
            if (!String.IsNullOrWhiteSpace(args.Data))
                NativeLog.Write("external scrcpy [" + serial + "]: " + args.Data);
        }

        /// <summary>
        /// 关闭外部 scrcpy 会话：先在锁内摘除进程引用，再于锁外终止进程并释放资源，避免等待退出时阻塞状态读取。
        /// </summary>
        public void Dispose()
        {
            Process current;
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                current = process;
                process = null;
            }
            if (current == null) return;
            try
            {
                if (!current.HasExited)
                {
                    current.Kill();
                    current.WaitForExit(1500);
                }
            }
            catch { try { if (!current.HasExited) current.Kill(); } catch { } }
            finally { try { current.Dispose(); } catch { } }
            NativeLog.Write("external scrcpy stopped serial=" + serial);
        }

        private static bool HasExited(Process value)
        {
            try { return value == null || value.HasExited; } catch { return true; }
        }

        private static string Quote(string value)
        {
            return "\"" + (value ?? "").Replace("\"", "\\\"") + "\"";
        }
    }
}
