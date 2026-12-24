using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace Iris.Native
{
    // 同一个环境中的主窗口和弹窗共享 GPU 进程。所有回调和采样都在宿主 UI 线程进行。
    internal sealed class WebViewDiagnostics : IDisposable
    {
        private readonly CoreWebView2Environment environment;
        private readonly Func<object> windowState;
        private readonly Timer timer = new Timer { Interval = 5000 };
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly Queue<object> history = new Queue<object>();
        private readonly int hostPid = Process.GetCurrentProcess().Id;
        private int gpuPid, lastGpuPid, browserPid;
        private int[] rendererPids = new int[0];
        private long gpuChangedAt, failedAt;
        private int lastReplacedPid;
        private string incident;
        private int failedPid;
        private bool waiting, disposed;
        private readonly HashSet<string> notified = new HashSet<string>();

        internal WebViewDiagnostics(CoreWebView2Environment environment, Func<object> windowState)
        {
            this.environment = environment;
            this.windowState = windowState;
            try
            {
                environment.ProcessInfosChanged += ProcessesChanged;
                RefreshProcesses();
                NativeLog.Event("webview.runtime", new {
                    version = environment.BrowserVersionString, browserPid, gpuPid,
                    displayDrivers = DisplayDrivers(), remoteSession = SystemInformation.TerminalServerSession
                });
            }
            catch (Exception e) { NativeLog.Write("webview.diagnostics.start " + e.GetType().Name); }
            timer.Tick += Sample;
            Sample(null, EventArgs.Empty);
            timer.Start();
        }

        private static string[] DisplayDrivers()
        {
            var names = new HashSet<string>();
            try
            {
                using (var root = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"))
                {
                    if (root != null) foreach (string key in root.GetSubKeyNames())
                    {
                        if (key.Length != 4 || !key.All(Char.IsDigit)) continue;
                        using (var device = root.OpenSubKey(key))
                            if (device != null && device.GetValue("DriverDesc") != null)
                                names.Add(device.GetValue("DriverDesc") + " " + device.GetValue("DriverVersion"));
                    }
                }
            }
            catch { }
            return names.ToArray();
        }

        private void ProcessesChanged(object sender, object args)
        {
            if (disposed) return;
            try { RefreshProcesses(); }
            catch (Exception e) { NativeLog.Write("webview.diagnostics.processes " + e.GetType().Name); }
        }

        private void RefreshProcesses()
        {
            var processes = environment.GetProcessInfos();
            rendererPids = processes.Where(p => p.Kind == CoreWebView2ProcessKind.Renderer).Select(p => p.ProcessId).ToArray();
            browserPid = processes.Where(p => p.Kind == CoreWebView2ProcessKind.Browser).Select(p => p.ProcessId).FirstOrDefault();
            int next = processes.Where(p => p.Kind == CoreWebView2ProcessKind.Gpu).Select(p => p.ProcessId).FirstOrDefault();
            if (next != gpuPid)
            {
                if (gpuPid != 0) lastGpuPid = gpuPid;
                gpuPid = next;
                gpuChangedAt = clock.ElapsedMilliseconds;
                NativeLog.Event("webview.gpu.changed", new { lastGpuPid, gpuPid, browserPid, rendererPids, atMs = gpuChangedAt });
            }
            if (!waiting) return;
            if (gpuPid != 0 && gpuPid != failedPid)
            {
                waiting = false;
                lastReplacedPid = failedPid;
                // 进程列表可能先于 ProcessFailed 更新。这里只记录进程出现，不能推断首帧已恢复。
                NativeLog.Event("webview.gpu.replaced", new { incident, failedPid, gpuPid, rendererPids,
                    observedAfterMs = gpuChangedAt - failedAt, memory = MemorySample() });
            }
            else if (clock.ElapsedMilliseconds - failedAt >= 30000)
            {
                waiting = false;
                NativeLog.Event("webview.gpu.unconfirmed", new { incident, failedPid, gpuPid });
            }
        }

        private void Sample(object sender, EventArgs args)
        {
            if (disposed) return;
            try
            {
                if (waiting) RefreshProcesses();
                if (history.Count >= 12) history.Dequeue();
                history.Enqueue(MemorySample());
            }
            catch (Exception e) { NativeLog.Write("webview.diagnostics.sample " + e.GetType().Name); }
        }

        internal void Failed(string source, CoreWebView2ProcessFailedEventArgs args)
        {
            if (disposed) return;
            try
            {
                long now = clock.ElapsedMilliseconds;
                bool gpu = args.ProcessFailedKind == CoreWebView2ProcessFailedKind.GpuProcessExited;
                bool duplicate = gpu && incident != null && now - failedAt < 2000 && !notified.Contains(source);
                string id = duplicate ? incident : Guid.NewGuid().ToString("N");
                if (gpu && !duplicate)
                {
                    incident = id;
                    failedAt = now;
                    bool justChanged = now - gpuChangedAt < 2000 && lastGpuPid != lastReplacedPid;
                    failedPid = lastGpuPid != 0 && (gpuPid == 0 || justChanged) ? lastGpuPid : gpuPid;
                    waiting = true;
                    notified.Clear();
                }
                if (gpu) notified.Add(source);
                string module = null;
                try { module = Path.GetFileName(args.FailureSourceModulePath); } catch { }
                NativeLog.Event("webview.failure", new { incident = id, source, atMs = now,
                    kind = args.ProcessFailedKind.ToString(), reason = args.Reason.ToString(), exitCode = args.ExitCode,
                    module, browserPid, gpuPid, rendererPids, duplicate });
                if (duplicate) return;
                NativeLog.Event("webview.context", new { incident = id, window = windowState(),
                    memory = MemorySample(), before = history.ToArray() });
                if (gpu) RefreshProcesses();
            }
            catch (Exception e) { NativeLog.Write("webview.diagnostics.failure " + e.GetType().Name); }
        }

        private object MemorySample()
        {
            var memory = new MemoryStatus { length = (uint)Marshal.SizeOf(typeof(MemoryStatus)) };
            bool available = GlobalMemoryStatusEx(ref memory);
            return new { atMs = clock.ElapsedMilliseconds, gpuPid,
                freeRamMb = available ? (long)(memory.availablePhysical >> 20) : -1,
                freeCommitMb = available ? (long)(memory.availablePageFile >> 20) : -1,
                loadPercent = available ? (int)memory.load : -1,
                hostPrivateMb = PrivateMb(hostPid), gpuPrivateMb = PrivateMb(gpuPid),
                renderers = rendererPids.Select(pid => new { pid, privateMb = PrivateMb(pid) }).ToArray() };
        }

        // 只打开已知进程的查询句柄，避免周期性枚举系统进程。-1 表示无法采样。
        private static long PrivateMb(int pid)
        {
            if (pid <= 0) return -1;
            IntPtr process = OpenProcess(0x1000, false, pid);
            if (process == IntPtr.Zero) return -1;
            try
            {
                ProcessMemory info;
                return K32GetProcessMemoryInfo(process, out info, (uint)Marshal.SizeOf(typeof(ProcessMemory)))
                    ? (long)(info.privateUsage.ToUInt64() >> 20) : -1;
            }
            finally { CloseHandle(process); }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MemoryStatus
        {
            public uint length, load;
            public ulong totalPhysical, availablePhysical, totalPageFile, availablePageFile,
                totalVirtual, availableVirtual, availableExtendedVirtual;
        }
        [StructLayout(LayoutKind.Sequential)]
        private struct ProcessMemory
        {
            public uint size, faults;
            public UIntPtr peakWorkingSet, workingSet, peakPaged, paged, peakNonPaged, nonPaged,
                pageFile, peakPageFile, privateUsage;
        }
        [DllImport("kernel32.dll")] private static extern bool GlobalMemoryStatusEx(ref MemoryStatus memory);
        [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
        [DllImport("kernel32.dll")] private static extern bool K32GetProcessMemoryInfo(IntPtr process, out ProcessMemory info, uint size);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);

        public void Dispose()
        {
            disposed = true;
            timer.Dispose();
            try { environment.ProcessInfosChanged -= ProcessesChanged; } catch { }
        }
    }
}
