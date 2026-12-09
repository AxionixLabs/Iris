using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;

namespace DeskFlow.Native
{
    // 同一台设备上的多个 scrcpy 客户端会共享 /data/local/tmp/scrcpy-server.jar。
    // 当另一个客户端正在加载该 jar 时，上传与清理阶段绝不能并发重叠，否则会导致启动失败。
    internal static class ScrcpyProcessStarter
    {
        private static readonly object gate = new object();
        private static readonly Dictionary<string, object> deviceGates =
            new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);

        /// <summary>
        /// 按设备序列号串行启动外部 scrcpy 进程，并等待输出就绪标识（或进程提前退出/超时）后才释放设备级启动锁；
        /// 若启动过程异常或超时则立即强杀进程，避免残留损坏进程影响后续会话。
        /// </summary>
        internal static void Start(Process process, string serial, Action<Process> trackProcess)
        {
            object deviceGate;
            lock (gate)
            {
                if (!deviceGates.TryGetValue(serial ?? "", out deviceGate))
                    deviceGates[serial ?? ""] = deviceGate = new object();
            }
            lock (deviceGate)
            using (ManualResetEvent ready = new ManualResetEvent(false))
            {
                DataReceivedEventHandler observe = delegate(object sender, DataReceivedEventArgs args)
                {
                    string line = args.Data ?? "";
                    if (line.IndexOf("INFO: Texture", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        line.IndexOf("Recording started", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        try { ready.Set(); } catch (ObjectDisposedException) { }
                    }
                };
                process.OutputDataReceived += observe;
                process.ErrorDataReceived += observe;
                try
                {
                    if (!process.Start()) throw new InvalidOperationException("scrcpy 进程启动失败");
                    if (trackProcess != null) trackProcess(process);
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    Stopwatch timer = Stopwatch.StartNew();
                    while (!ready.WaitOne(50))
                    {
                        if (process.HasExited) return;
                        if (timer.ElapsedMilliseconds >= 10000)
                            throw new TimeoutException("scrcpy 视频启动超时");
                    }
                }
                catch
                {
                    try { if (!process.HasExited) { process.Kill(); process.WaitForExit(1500); } } catch { }
                    throw;
                }
                finally
                {
                    process.OutputDataReceived -= observe;
                    process.ErrorDataReceived -= observe;
                }
            }
        }
    }
}
