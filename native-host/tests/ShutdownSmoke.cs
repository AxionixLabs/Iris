using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;

namespace DeskFlow.Native
{
    internal static class ShutdownSmoke
    {
        private static int Main(string[] args)
        {
            if (args.Length < 3)
            {
                Console.Error.WriteLine("Usage: ShutdownSmoke <adb> <scrcpy> <serial>");
                return 2;
            }

            string output = Path.Combine(Path.GetTempPath(), "DeskFlowShutdownSmoke",
                Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(output);
            List<Process> children = new List<Process>();
            PhoneMonitorService service = new PhoneMonitorService(
                delegate { return args[0]; }, delegate { return args[1]; }, output,
                delegate(Process process) { lock (children) children.Add(process); });
            try
            {
                Dictionary<string, object> started = service.Start(args[2], "shutdown-smoke",
                    new string[0]);
                if (!Convert.ToBoolean(started["ok"]))
                    throw new InvalidOperationException(Convert.ToString(started["message"]));
                Thread.Sleep(2500);

                Stopwatch watch = Stopwatch.StartNew();
                service.Dispose();
                watch.Stop();
                Thread.Sleep(250);
                Process[] running;
                lock (children) running = children.Where(process => !HasExited(process)).ToArray();
                foreach (Process process in running)
                {
                    try { process.Kill(); } catch { }
                }
                if (running.Length > 0)
                    throw new InvalidOperationException("Shutdown left child processes running: " + running.Length);
                if (watch.ElapsedMilliseconds > 2500)
                    throw new InvalidOperationException("Shutdown exceeded 2500 ms: " + watch.ElapsedMilliseconds);
                Console.WriteLine("ShutdownSmoke: PASS elapsed_ms=" + watch.ElapsedMilliseconds);
                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine("ShutdownSmoke: FAIL - " + exception.Message);
                return 1;
            }
            finally
            {
                service.Dispose();
                foreach (Process process in children)
                {
                    try { process.Dispose(); } catch { }
                }
                try { if (Directory.Exists(output)) Directory.Delete(output, true); } catch { }
            }
        }

        private static bool HasExited(Process process)
        {
            try { return process == null || process.HasExited; }
            catch { return true; }
        }
    }
}
