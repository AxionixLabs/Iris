using System;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    /// <summary>
    /// 原生宿主程序入口：负责单实例互斥、重复启动时唤醒已有主窗口、DPI 感知及全局异常记录。
    /// </summary>
    internal static class Program
    {
        private const string SingleInstanceMutexName = "Local\\DeskFlow.Native.SingleInstance";
        private const string ActivateMainWindowEventName = "Local\\DeskFlow.Native.ActivateMainWindow";

        [STAThread]
        private static void Main(string[] args)
        {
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
            try { NativeMethods.SetProcessDPIAware(); }
            catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool selfTest = args.Any(value => String.Equals(value, "--self-test", StringComparison.OrdinalIgnoreCase));
            bool hidden = args.Any(value => String.Equals(value, "--hidden", StringComparison.OrdinalIgnoreCase));
            bool packaged = args.Any(value => String.Equals(value, "--packaged", StringComparison.OrdinalIgnoreCase)) ||
                IsPackagedInstall(platform.Paths);
            bool show = selfTest || !hidden;
            bool created;
            using (Mutex instance = new Mutex(true, SingleInstanceMutexName, out created))
            using (EventWaitHandle activation = new EventWaitHandle(
                false, EventResetMode.AutoReset, ActivateMainWindowEventName))
            {
                if (!created)
                {
                    NativeLog.Write("second instance requested main window activation");
                    activation.Set();
                    return;
                }

                using (ManualResetEvent shutdown = new ManualResetEvent(false))
                using (MainForm form = new MainForm(show, selfTest, packaged, platform))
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
                    activationThread.Name = "DeskFlow activation listener";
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
