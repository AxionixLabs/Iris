using System;
using System.Linq;
using System.Net;
using System.Threading;
using System.Windows.Forms;

namespace Iris.Native
{
    /// <summary>
    /// 原生宿主程序入口：负责单实例互斥、重复启动时唤醒已有主窗口、DPI 感知及全局异常记录。
    /// </summary>
    internal static class Program
    {
        private const string SingleInstanceMutexName = "Local\\Iris.Native.SingleInstance";
        private const string ActivateMainWindowEventName = "Local\\Iris.Native.ActivateMainWindow";

        [STAThread]
        private static void Main(string[] args)
        {
            // 旧编译器引用的框架枚举没有 SystemDefault，数值 0 交由 Windows 选择 TLS 版本。
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)0;
            // .NET Framework 4 默认同主机仅允许 2 条并发 HTTP 连接，容易在下载测试包/上传日志时阻塞同一内网主机的其他请求。
            ServicePointManager.DefaultConnectionLimit = 32;
            IPlatformServices platform = new WindowsPlatformServices();
            NativeLog.Configure(platform.Paths.LocalDataDirectory);
            NativeLog.Write("process starting: " + String.Join(" ", args));
            Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs eventArgs)
            {
                NativeLog.Write("UI exception: " + eventArgs.Exception);
            };
            AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs eventArgs)
            {
                NativeLog.Write("Unhandled exception: " + eventArgs.ExceptionObject);
            };
            string dpiMode = DisplayScale.EnablePerMonitorDpiAwareness();
            NativeLog.Write("dpi awareness mode=" + dpiMode);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool selfTest = args.Any(value => String.Equals(value, "--self-test", StringComparison.OrdinalIgnoreCase));
            bool hidden = args.Any(value => String.Equals(value, "--hidden", StringComparison.OrdinalIgnoreCase));
            bool previewUpdate = !selfTest && ApplicationVersion.DebugVersionEditable &&
                args.Any(value => String.Equals(value, "--preview-update", StringComparison.OrdinalIgnoreCase));
            bool installed = IsPackagedInstall(platform.Paths);
            bool packaged = args.Any(value => String.Equals(value, "--packaged", StringComparison.OrdinalIgnoreCase)) ||
                installed;
            int probeIndex = Array.IndexOf(args, UpdateStartup.ProbeArgument);
            Guid probe;
            Func<bool> confirmUpdate = null;
            if (probeIndex >= 0)
            {
                if (!installed || probeIndex + 1 >= args.Length || !Guid.TryParseExact(args[probeIndex + 1], "N", out probe)) return;
                confirmUpdate = () => UpdateStartup.ReportReady(probe.ToString("N"));
            }
            else if (installed && !selfTest && !previewUpdate)
            {
                try
                {
                    if (UpdateStartup.TryLaunchPending(platform.Paths.ApplicationInstallDirectory,
                        AppDomain.CurrentDomain.BaseDirectory, args, SingleInstanceMutexName)) return;
                }
                catch (Exception exception) { NativeLog.Write("update.startup.failed " + exception); }
            }
            bool show = selfTest || !hidden;
            bool created;
            string previewSuffix = previewUpdate && confirmUpdate == null ? ".UpdatePreview" : "";
            using (Mutex instance = new Mutex(true, SingleInstanceMutexName + previewSuffix, out created))
            using (EventWaitHandle activation = new EventWaitHandle(
                false, EventResetMode.AutoReset, ActivateMainWindowEventName + previewSuffix))
            {
                if (!created)
                {
                    if (confirmUpdate != null) return;
                    NativeLog.Write("second instance requested main window activation");
                    activation.Set();
                    return;
                }

                using (ManualResetEvent shutdown = new ManualResetEvent(false))
                using (MainForm form = new MainForm(show, selfTest, packaged, platform, confirmUpdate, previewUpdate))
                {
                    IntPtr handle = form.Handle;
                    Thread activationThread = new Thread(delegate()
                    {
                        WaitHandle[] waits = { activation, shutdown };
                        while (WaitHandle.WaitAny(waits) == 0)
                        {
                            try
                            {
                                if (!form.IsDisposed)
                                    form.BeginInvoke(new Action(form.RequestMainWindowActivation));
                            }
                            catch (ObjectDisposedException) { }
                            catch (InvalidOperationException) { }
                        }
                    });
                    activationThread.IsBackground = true;
                    activationThread.Name = "Iris activation listener";
                    activationThread.Start();
                    try { Application.Run(form); }
                    finally
                    {
                        shutdown.Set();
                        activationThread.Join(1000);
                    }
                }
            }
        }

        private static bool IsPackagedInstall(IPlatformPaths paths)
        {
            string appRoot = System.IO.Path.GetFullPath(paths.PackagedApplicationDirectory)
                .TrimEnd(System.IO.Path.DirectorySeparatorChar) + System.IO.Path.DirectorySeparatorChar;
            string baseDirectory = System.IO.Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
            return baseDirectory.StartsWith(appRoot, StringComparison.OrdinalIgnoreCase);
        }
    }
}
