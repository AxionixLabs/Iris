using System;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

internal static class DeviceMeshViewportSmoke
{
    [DllImport("user32.dll")] private static extern int GetWindowRgn(IntPtr window, IntPtr region);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);
    [DllImport("gdi32.dll")] private static extern bool PtInRegion(IntPtr region, int x, int y);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr value);

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            var assembly = Assembly.LoadFrom(args[0]);
            var apply = assembly.GetType("DeskFlow.Native.MainForm").GetMethod(
                "ApplyDeviceMeshClip", BindingFlags.Static | BindingFlags.NonPublic);
            if (apply == null) throw new Exception("DeviceMesh clip adapter is missing");
            Application.EnableVisualStyles();
            using (var parent = new Form())
            using (var viewport = new WebView2())
            {
                parent.Controls.Add(viewport);
                IntPtr handle = viewport.Handle;
                foreach (var size in new[] { new Size(1088, 680), new Size(488, 796), new Size(12, 8) })
                foreach (int radius in new[] { 7, 10, 20 })
                {
                    viewport.Size = size;
                    apply.Invoke(null, new object[] { viewport, radius });
                    IntPtr clip = CreateRectRgn(0, 0, 0, 0);
                    try
                    {
                        Require(GetWindowRgn(handle, clip) > 0, "WebView HWND was not clipped");
                        Require(!PtInRegion(clip, 0, 0) && !PtInRegion(clip, size.Width - 1, 0) &&
                            !PtInRegion(clip, 0, size.Height - 1) && !PtInRegion(clip, size.Width - 1, size.Height - 1),
                            "A WebView corner still covers the main theme background");
                        Require(PtInRegion(clip, size.Width / 2, size.Height / 2), "Clip removed the content center");
                        Require(PtInRegion(clip, size.Width / 2, 1), "Clip removed the top edge center");
                        Require(PtInRegion(clip, size.Width - 2, size.Height / 2), "Clip removed the right edge center");
                    }
                    finally { DeleteObject(clip); }
                }
                apply.Invoke(null, new object[] { viewport, 0 });
                Require(viewport.Region == null, "Zero-radius themes retain a stale region");
            }
            Console.WriteLine("PASS DeviceMesh viewport: native HWND corners, edge content, resize, theme radii and region reset");
            return 0;
        }
        catch (Exception error) { Console.Error.WriteLine(error); return 1; }
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new Exception(message);
    }
}
