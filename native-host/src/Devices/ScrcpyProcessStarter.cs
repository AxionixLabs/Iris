using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;

namespace DeskFlow.Native
{
    // scrcpy clients share /data/local/tmp/scrcpy-server.jar. Their upload and
    // cleanup phases must not overlap while another client is loading that jar.
    internal static class ScrcpyProcessStarter
    {
        private static readonly object gate = new object();
        private static readonly Dictionary<string, object> deviceGates =
            new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);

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
