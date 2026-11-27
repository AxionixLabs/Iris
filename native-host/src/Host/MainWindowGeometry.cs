using System;
using System.Drawing;

namespace DeskFlow.Native
{
    // Only the main window follows 8:5. Dialogs and full-screen surfaces keep
    // their own geometry. Width is the source of truth; height is derived.
    internal static class MainWindowGeometry
    {
        internal const int MinimumWidth = 832;
        internal const int DefaultWidth = 1325;

        internal static int HeightForWidth(int width)
        {
            return Math.Max(1, (int)Math.Round(width * 5.0 / 8.0));
        }

        internal static Size FitSize(int width, Rectangle workArea)
        {
            int maximum = Math.Max(1, Math.Min(workArea.Width, (int)Math.Floor(workArea.Height * 8.0 / 5.0)));
            int fitted = Math.Min(maximum, Math.Max(MinimumWidth, width));
            return new Size(fitted, HeightForWidth(fitted));
        }

        internal static Size MinimumFor(Rectangle workArea)
        {
            return FitSize(MinimumWidth, workArea);
        }

        internal static Rectangle FitBounds(Rectangle source, Rectangle workArea)
        {
            Size size = FitSize(source.Width, workArea);
            int left = Math.Max(workArea.Left, Math.Min(source.Left, workArea.Right - size.Width));
            int top = Math.Max(workArea.Top, Math.Min(source.Top, workArea.Bottom - size.Height));
            return new Rectangle(left, top, size.Width, size.Height);
        }

        internal static Rectangle Resize(Rectangle proposed, int edge, Rectangle workArea)
        {
            bool vertical = edge == 3 || edge == 6; // WMSZ_TOP / WMSZ_BOTTOM
            int width = vertical ? (int)Math.Round(proposed.Height * 8.0 / 5.0) : proposed.Width;
            Size size = FitSize(width, workArea);
            bool left = edge == 1 || edge == 4 || edge == 7;
            bool top = edge == 3 || edge == 4 || edge == 5;
            Rectangle result = new Rectangle(left ? proposed.Right - size.Width : proposed.Left,
                top ? proposed.Bottom - size.Height : proposed.Top, size.Width, size.Height);
            return FitBounds(result, workArea);
        }

        internal static Rectangle Drag(Rectangle start, int edge, int deltaX, int deltaY)
        {
            bool left = edge == 1 || edge == 4 || edge == 7;
            bool right = edge == 2 || edge == 5 || edge == 8;
            bool top = edge == 3 || edge == 4 || edge == 5;
            bool bottom = edge == 6 || edge == 7 || edge == 8;
            // Keep an invertible rectangle when the pointer crosses the
            // opposite edge; Resize applies the actual minimum dimensions.
            int x = left ? Math.Min(start.Right - 1, start.Left + deltaX) : start.Left;
            int y = top ? Math.Min(start.Bottom - 1, start.Top + deltaY) : start.Top;
            int endX = right ? Math.Max(start.Left + 1, start.Right + deltaX) : start.Right;
            int endY = bottom ? Math.Max(start.Top + 1, start.Bottom + deltaY) : start.Bottom;
            return Rectangle.FromLTRB(x, y, endX, endY);
        }
    }
}
