using System;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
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
                IsPackagedInstall();
            bool show = selfTest || !hidden;
            bool created;
            using (Mutex instance = new Mutex(true, "Local\\DeskFlow.Native.SingleInstance", out created))
            {
                if (!created)
                {
                    NativeLog.Write("second instance ignored");
                    return;
                }
                Application.Run(new MainForm(show, selfTest, packaged));
            }
        }

        private static bool IsPackagedInstall()
        {
            string appRoot = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DeskFlow", "App") + System.IO.Path.DirectorySeparatorChar;
            string baseDirectory = System.IO.Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
            return baseDirectory.StartsWith(appRoot, StringComparison.OrdinalIgnoreCase);
        }
    }
}
