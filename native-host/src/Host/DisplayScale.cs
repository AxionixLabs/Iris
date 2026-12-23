using System;
using System.Drawing;
using System.Windows.Forms;

namespace Iris.Native
{
    /// <summary>
    /// 进程 Per-Monitor DPI 感知初始化、屏幕 DPI 查询与 WebView2 界面缩放档位解析工具。
    /// </summary>
    internal static class DisplayScale
    {
        internal const string DefaultUiScale = "auto";
        private const int AccessDeniedHResult = unchecked((int)0x80070005);

        internal static string EnablePerMonitorDpiAwareness()
        {
            try
            {
                if (NativeMethods.SetProcessDpiAwarenessContext(NativeMethods.DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))
                    return "per-monitor-v2";
            }
            catch (EntryPointNotFoundException) { }
            catch (DllNotFoundException) { }
            catch { }

            try
            {
                int hr = NativeMethods.SetProcessDpiAwareness(NativeMethods.PROCESS_PER_MONITOR_DPI_AWARE);
                if (hr == 0 || hr == AccessDeniedHResult) return "per-monitor-v1";
            }
            catch (EntryPointNotFoundException) { }
            catch (DllNotFoundException) { }
            catch { }

            try
            {
                if (NativeMethods.SetProcessDPIAware()) return "system";
            }
            catch { }

            return "default";
        }

        internal static double GetPrimaryDpiScale()
        {
            IntPtr hdc = IntPtr.Zero;
            try
            {
                hdc = NativeMethods.GetDC(IntPtr.Zero);
                if (hdc != IntPtr.Zero)
                {
                    int dpiX = NativeMethods.GetDeviceCaps(hdc, NativeMethods.LOGPIXELSX);
                    int dpiY = NativeMethods.GetDeviceCaps(hdc, NativeMethods.LOGPIXELSY);
                    int dpi = Math.Max(dpiX, dpiY);
                    if (dpi > 0) return Math.Max(1.0, dpi / 96.0);
                }
            }
            catch { }
            finally
            {
                if (hdc != IntPtr.Zero)
                {
                    try { NativeMethods.ReleaseDC(IntPtr.Zero, hdc); } catch { }
                }
            }
            return 1.0;
        }

        internal static double GetDpiScaleForWindow(IntPtr hwnd)
        {
            if (hwnd != IntPtr.Zero)
            {
                try
                {
                    uint dpi = NativeMethods.GetDpiForWindow(hwnd);
                    if (dpi > 0) return Math.Max(1.0, dpi / 96.0);
                }
                catch (EntryPointNotFoundException) { }
                catch (DllNotFoundException) { }
                catch { }

                try
                {
                    IntPtr monitor = NativeMethods.MonitorFromWindow(hwnd, NativeMethods.MONITOR_DEFAULTTONEAREST);
                    double scale;
                    if (TryGetMonitorDpiScale(monitor, out scale)) return scale;
                }
                catch { }
            }
            return GetPrimaryDpiScale();
        }

        internal static double GetDpiScaleForScreen(Screen screen)
        {
            if (screen == null) return GetPrimaryDpiScale();
            try
            {
                Rectangle bounds = screen.Bounds;
                NativeMethods.NativePoint center = new NativeMethods.NativePoint
                {
                    X = bounds.Left + bounds.Width / 2,
                    Y = bounds.Top + bounds.Height / 2
                };
                IntPtr monitor = NativeMethods.MonitorFromPoint(center, NativeMethods.MONITOR_DEFAULTTONEAREST);
                double scale;
                if (TryGetMonitorDpiScale(monitor, out scale)) return scale;
            }
            catch { }
            return GetPrimaryDpiScale();
        }

        internal static double GetDpiScaleForRect(Rectangle rect)
        {
            return GetDpiScaleForScreen(Screen.FromRectangle(rect));
        }

        private static bool TryGetMonitorDpiScale(IntPtr monitor, out double scale)
        {
            scale = 1.0;
            if (monitor == IntPtr.Zero) return false;
            try
            {
                uint dpiX;
                uint dpiY;
                int hr = NativeMethods.GetDpiForMonitor(monitor, NativeMethods.MDT_EFFECTIVE_DPI, out dpiX, out dpiY);
                if (hr == 0)
                {
                    uint dpi = Math.Max(dpiX, dpiY);
                    if (dpi > 0)
                    {
                        scale = Math.Max(1.0, dpi / 96.0);
                        return true;
                    }
                }
            }
            catch (EntryPointNotFoundException) { }
            catch (DllNotFoundException) { }
            catch { }
            return false;
        }

        internal static string NormalizeUiScaleSetting(string raw)
        {
            string value = (raw ?? "").Trim().ToLowerInvariant();
            if (value.Length == 0 || value == "auto") return DefaultUiScale;
            if (value == "0.9" || value == "0.90" || value == "90" || value == "90%") return "0.9";
            if (value == "1" || value == "1.0" || value == "1.00" || value == "100" || value == "100%") return "1";
            if (value == "1.1" || value == "1.10" || value == "110" || value == "110%") return "1.1";
            if (value == "1.25" || value == "125" || value == "125%") return "1.25";
            return DefaultUiScale;
        }

        internal static double ResolveZoomFactor(string uiScaleSetting, Rectangle workArea, double dpiScale)
        {
            string normalized = NormalizeUiScaleSetting(uiScaleSetting);
            if (normalized == "0.9") return 0.9;
            if (normalized == "1") return 1.0;
            if (normalized == "1.1") return 1.1;
            if (normalized == "1.25") return 1.25;

            double safeDpi = Math.Max(1.0, dpiScale);
            double logicalWidth = workArea.Width / safeDpi;
            double logicalHeight = workArea.Height / safeDpi;
            double effectiveLogicalWidth = Math.Min(logicalWidth, logicalHeight * 16.0 / 9.0);
            if (effectiveLogicalWidth >= 3200.0) return 1.25;
            if (effectiveLogicalWidth >= 2800.0) return 1.20;
            if (effectiveLogicalWidth >= 2300.0) return 1.12;
            return 1.0;
        }

        internal static double TotalScale(double dpiScale, double zoomFactor)
        {
            return Math.Max(0.5, Math.Max(1.0, dpiScale) * Math.Max(0.5, zoomFactor));
        }

        internal static Size ScaleLogicalSize(Size logical, double scale)
        {
            double safeScale = Math.Max(0.5, scale);
            return new Size(
                Math.Max(1, (int)Math.Round(logical.Width * safeScale)),
                Math.Max(1, (int)Math.Round(logical.Height * safeScale)));
        }
    }
}
