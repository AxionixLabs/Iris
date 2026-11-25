using System;
using System.Runtime.InteropServices;

namespace DeskFlow.Native
{
    internal static class WindowsAcrylicBackdrop
    {
        internal static bool Apply(IntPtr window, bool rounded)
        {
            NativeMethods.Margins margins = new NativeMethods.Margins
            {
                Left = -1, Right = -1, Top = -1, Bottom = -1
            };
            int dark = 1;
            int corner = rounded ? 2 : 1;
            int noBackdrop = 1;
            int redirectionAlpha = 0;
            int frameResult = NativeMethods.DwmExtendFrameIntoClientArea(window, ref margins);
            int darkResult = NativeMethods.DwmSetWindowAttribute(window, 20, ref dark, sizeof(int));
            int cornerResult = NativeMethods.DwmSetWindowAttribute(window, 33, ref corner, sizeof(int));
            int alphaResult = NativeMethods.DwmSetWindowAttribute(window, 39, ref redirectionAlpha, sizeof(int));
            // Keep AccentPolicy Acrylic and DWMWA_SYSTEMBACKDROP_TYPE separate.
            // Combining them can leave an opaque surface on Windows 11/LTSC.
            SetAccent(window, NativeMethods.AccentState.Disabled, 0);
            NativeMethods.DwmSetWindowAttribute(window, 38, ref noBackdrop, sizeof(int));
            int accentResult = SetAccent(window, NativeMethods.AccentState.Acrylic, 0x664A4642u);
            int backdropResult = -1;
            if (accentResult == 0)
            {
                int transientBackdrop = 3;
                backdropResult = NativeMethods.DwmSetWindowAttribute(window, 38, ref transientBackdrop, sizeof(int));
            }
            int flushResult = NativeMethods.DwmFlush();
            NativeLog.Write("backdrop theme=neutral window=" + window +
                " frame=" + frameResult + " dark=" + darkResult + " corner=" + cornerResult +
                " alpha=" + alphaResult + " accent=" + accentResult + " fallback=" + backdropResult +
                " flush=" + flushResult);
            return accentResult != 0 || backdropResult == 0;
        }

        internal static void Disable(IntPtr window)
        {
            NativeMethods.Margins margins = new NativeMethods.Margins();
            NativeMethods.DwmExtendFrameIntoClientArea(window, ref margins);
            int noBackdrop = 1;
            NativeMethods.DwmSetWindowAttribute(window, 38, ref noBackdrop, sizeof(int));
            SetAccent(window, NativeMethods.AccentState.Disabled, 0);
        }

        private static int SetAccent(IntPtr window, NativeMethods.AccentState state, uint tint)
        {
            NativeMethods.AccentPolicy policy = new NativeMethods.AccentPolicy
            {
                State = state, Flags = 2, GradientColor = tint
            };
            int size = Marshal.SizeOf(policy);
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(policy, pointer, false);
                NativeMethods.WindowCompositionAttributeData data = new NativeMethods.WindowCompositionAttributeData
                {
                    Attribute = NativeMethods.WindowCompositionAttribute.AccentPolicy,
                    Data = pointer, SizeOfData = size
                };
                return NativeMethods.SetWindowCompositionAttribute(window, ref data);
            }
            finally { Marshal.FreeHGlobal(pointer); }
        }
    }
}
