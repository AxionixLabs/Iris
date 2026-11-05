using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

internal static class WindowCaptureProbe
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        internal int Left;
        internal int Top;
        internal int Right;
        internal int Bottom;
    }

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    private static extern bool PrintWindow(IntPtr window, IntPtr deviceContext, uint flags);

    private static int Main(string[] args)
    {
        SetProcessDPIAware();
        if (args.Length < 2)
        {
            Console.Error.WriteLine("Usage: WindowCaptureProbe <process-name-or-id> <output.png> [--screen]");
            return 2;
        }

        int processId;
        Process process = Int32.TryParse(args[0], out processId)
            ? Process.GetProcessById(processId)
            : Process.GetProcessesByName(Path.GetFileNameWithoutExtension(args[0]))
                .FirstOrDefault(candidate => candidate.MainWindowHandle != IntPtr.Zero);
        if (process == null)
        {
            Console.Error.WriteLine("No visible window found for " + args[0]);
            return 1;
        }

        Rect rect;
        if (!GetWindowRect(process.MainWindowHandle, out rect))
        {
            Console.Error.WriteLine("GetWindowRect failed");
            return 1;
        }

        int width = rect.Right - rect.Left;
        int height = rect.Bottom - rect.Top;
        using (Bitmap bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        using (Graphics graphics = Graphics.FromImage(bitmap))
        {
            bool screenCapture = args.Length > 2 &&
                String.Equals(args[2], "--screen", StringComparison.OrdinalIgnoreCase);
            if (screenCapture)
            {
                graphics.CopyFromScreen(rect.Left, rect.Top, 0, 0, new Size(width, height));
            }
            else
            {
                IntPtr deviceContext = graphics.GetHdc();
                bool captured;
                try { captured = PrintWindow(process.MainWindowHandle, deviceContext, 2); }
                finally { graphics.ReleaseHdc(deviceContext); }
                if (!captured)
                {
                    Console.Error.WriteLine("PrintWindow failed");
                    return 1;
                }
            }
            bitmap.Save(Path.GetFullPath(args[1]), ImageFormat.Png);
        }

        Console.WriteLine("WINDOW_CAPTURE=" + width + "x" + height);
        return 0;
    }
}
