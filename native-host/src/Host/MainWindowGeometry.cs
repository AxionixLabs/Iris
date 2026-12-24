using System;
using System.Drawing;

namespace Iris.Native
{
    // 仅主窗口严格遵守 8:5 比例（以宽度为基准推导高度）；弹窗与全屏窗口保留各自独立几何尺寸。
    internal static class MainWindowGeometry
    {
        internal const int MinimumWidth = 832;
        internal const int DefaultWidth = 1325;
        internal const double MinProportionalZoom = 0.55;
        internal const double MaxProportionalZoom = 2.60;

        /// <summary>
        /// 依据当前 8:5 主窗口物理宽度与屏幕 DPI 计算等比 WebView2 ZoomFactor，
        /// 使 CSS 逻辑视口恒定维持在基准宽度（1325px），缩放时不触发排版重排与失真。
        /// </summary>
        internal static double ResolveProportionalZoom(int physicalWidth, double dpiScale)
        {
            double safeDpi = Math.Max(1.0, dpiScale);
            double raw = physicalWidth / (DefaultWidth * safeDpi);
            if (double.IsNaN(raw) || double.IsInfinity(raw)) return 1.0;
            double clamped = Math.Max(MinProportionalZoom, Math.Min(MaxProportionalZoom, raw));
            return Math.Round(clamped, 4);
        }

        internal static int HeightForWidth(int width)
        {
            return Math.Max(1, (int)Math.Round(width * 5.0 / 8.0));
        }

        internal static int ScaleWidth(int logicalWidth, double scale)
        {
            return Math.Max(1, (int)Math.Round(logicalWidth * Math.Max(0.5, scale)));
        }

        internal static int UnscaleWidth(int physicalWidth, double scale)
        {
            return Math.Max(1, (int)Math.Round(physicalWidth / Math.Max(0.5, scale)));
        }

        internal static Size FitSize(int width, Rectangle workArea)
        {
            return FitPhysicalSize(width, workArea, 1.0);
        }

        internal static Size FitPhysicalSize(int physicalWidth, Rectangle workArea, double totalScale)
        {
            int minPhysicalWidth = ScaleWidth(MinimumWidth, totalScale);
            int maximum = Math.Max(1, Math.Min(workArea.Width, (int)Math.Floor(workArea.Height * 8.0 / 5.0)));
            int fitted = Math.Min(maximum, Math.Max(minPhysicalWidth, physicalWidth));
            return new Size(fitted, HeightForWidth(fitted));
        }

        internal static Size FitLogicalSize(int logicalWidth, Rectangle workArea, double totalScale)
        {
            return FitPhysicalSize(ScaleWidth(logicalWidth, totalScale), workArea, totalScale);
        }

        internal static Size MinimumFor(Rectangle workArea)
        {
            return MinimumFor(workArea, 1.0);
        }

        internal static Size MinimumFor(Rectangle workArea, double totalScale)
        {
            return FitLogicalSize(MinimumWidth, workArea, totalScale);
        }

        internal static Rectangle FitBounds(Rectangle source, Rectangle workArea)
        {
            return FitBounds(source, workArea, 1.0);
        }

        internal static Rectangle FitBounds(Rectangle source, Rectangle workArea, double totalScale)
        {
            Size size = FitPhysicalSize(source.Width, workArea, totalScale);
            int left = Math.Max(workArea.Left, Math.Min(source.Left, workArea.Right - size.Width));
            int top = Math.Max(workArea.Top, Math.Min(source.Top, workArea.Bottom - size.Height));
            return new Rectangle(left, top, size.Width, size.Height);
        }

        internal static Rectangle Resize(Rectangle proposed, int edge, Rectangle workArea)
        {
            return Resize(proposed, edge, workArea, 1.0);
        }

        internal static Rectangle Resize(Rectangle proposed, int edge, Rectangle workArea, double totalScale)
        {
            bool vertical = edge == 3 || edge == 6; // 对应 Win32 缩放方向常量 WMSZ_TOP / WMSZ_BOTTOM
            int width = vertical ? (int)Math.Round(proposed.Height * 8.0 / 5.0) : proposed.Width;
            Size size = FitPhysicalSize(width, workArea, totalScale);
            bool left = edge == 1 || edge == 4 || edge == 7;
            bool top = edge == 3 || edge == 4 || edge == 5;
            Rectangle result = new Rectangle(left ? proposed.Right - size.Width : proposed.Left,
                top ? proposed.Bottom - size.Height : proposed.Top, size.Width, size.Height);
            return FitBounds(result, workArea, totalScale);
        }

        internal static Rectangle Drag(Rectangle start, int edge, int deltaX, int deltaY)
        {
            bool left = edge == 1 || edge == 4 || edge == 7;
            bool right = edge == 2 || edge == 5 || edge == 8;
            bool top = edge == 3 || edge == 4 || edge == 5;
            bool bottom = edge == 6 || edge == 7 || edge == 8;
            // 指针越过对边时仍维持可反向恢复的矩形边界，随后由 Resize 统一钳位到最小尺寸。
            int x = left ? Math.Min(start.Right - 1, start.Left + deltaX) : start.Left;
            int y = top ? Math.Min(start.Bottom - 1, start.Top + deltaY) : start.Top;
            int endX = right ? Math.Max(start.Left + 1, start.Right + deltaX) : start.Right;
            int endY = bottom ? Math.Max(start.Top + 1, start.Bottom + deltaY) : start.Bottom;
            return Rectangle.FromLTRB(x, y, endX, endY);
        }
    }
}
