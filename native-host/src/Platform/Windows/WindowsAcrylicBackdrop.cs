using System;
using System.Runtime.InteropServices;

namespace DeskFlow.Native
{
    /// <summary>
    /// Windows Acrylic / DWM 背景材质与圆角、深色标题栏属性控制器。
    /// </summary>
    internal sealed class WindowsAcrylicBackdrop
    {
        internal static readonly int WindowsBuild = GetWindowsBuild();
        private readonly int windowsBuild;
        private IntPtr appliedWindow;
        private bool initialized;
        private bool active;
        private bool rounded;
        private bool moving;
        private uint tint;
        private bool darkMode;

        internal WindowsAcrylicBackdrop() : this(WindowsBuild) { }
        internal WindowsAcrylicBackdrop(int build) { windowsBuild = build; }

        internal bool Apply(IntPtr window, bool useRoundedCorners, uint themeTint, bool themeDarkMode)
        {
            if (window == IntPtr.Zero) return false;
            if (initialized && appliedWindow == window)
            {
                if (rounded != useRoundedCorners) ApplyCorners(window, useRoundedCorners);
                if(tint!=themeTint && windowsBuild>=17134)SetAccent(window,moving?NativeMethods.AccentState.Gradient:NativeMethods.AccentState.Acrylic,themeTint);
                if(darkMode!=themeDarkMode && windowsBuild>=22000){int value=themeDarkMode?1:0;NativeMethods.DwmSetWindowAttribute(window,20,ref value,sizeof(int));}
                tint=themeTint;darkMode=themeDarkMode;
                return active;
            }
            appliedWindow = window;
            initialized = true;
            rounded = useRoundedCorners;
            NativeMethods.Margins margins = new NativeMethods.Margins
            {
                Left = -1, Right = -1, Top = -1, Bottom = -1
            };
            tint=themeTint;darkMode=themeDarkMode;
            int dark = themeDarkMode?1:0;
            int noBackdrop = 1;
            int redirectionAlpha = 0;
            int frameResult = NativeMethods.DwmExtendFrameIntoClientArea(window, ref margins);
            int darkResult = windowsBuild >= 22000
                ? NativeMethods.DwmSetWindowAttribute(window, 20, ref dark, sizeof(int)) : -1;
            int cornerResult = ApplyCorners(window, useRoundedCorners);
            int alphaResult = windowsBuild >= 26100
                ? NativeMethods.DwmSetWindowAttribute(window, 39, ref redirectionAlpha, sizeof(int)) : -1;
            // 将 AccentPolicy Acrylic 与 DWMWA_SYSTEMBACKDROP_TYPE 分开设置，避免 Windows 11/LTSC 下两者叠加导致表面变不透明；
            // 新句柄仅配置一次，重新显示窗口或切换前端 CSS 主题时不销毁现有 Acrylic 表面。
            if (windowsBuild >= 22621)
                NativeMethods.DwmSetWindowAttribute(window, 38, ref noBackdrop, sizeof(int));
            int accentResult = windowsBuild >= 17134
                ? SetAccent(window, NativeMethods.AccentState.Acrylic, tint) : 0;
            int backdropResult = -1;
            if (accentResult == 0 && windowsBuild >= 22621)
            {
                int transientBackdrop = 3;
                backdropResult = NativeMethods.DwmSetWindowAttribute(window, 38, ref transientBackdrop, sizeof(int));
            }
            active = accentResult != 0 || backdropResult == 0;
            if (!active)
            {
                margins = new NativeMethods.Margins();
                NativeMethods.DwmExtendFrameIntoClientArea(window, ref margins);
            }
            NativeLog.Write("backdrop initialized theme=neutral window=" + window + " build=" + windowsBuild +
                " frame=" + frameResult + " dark=" + darkResult + " corner=" + cornerResult +
                " alpha=" + alphaResult + " accent=" + accentResult + " fallback=" + backdropResult);
            return active;
        }

        internal void Disable(IntPtr window)
        {
            if (appliedWindow != window || !initialized) return;
            NativeMethods.Margins margins = new NativeMethods.Margins();
            NativeMethods.DwmExtendFrameIntoClientArea(window, ref margins);
            int noBackdrop = 1;
            if (windowsBuild >= 22621)
                NativeMethods.DwmSetWindowAttribute(window, 38, ref noBackdrop, sizeof(int));
            if (windowsBuild >= 17134) SetAccent(window, NativeMethods.AccentState.Disabled, 0);
            Reset();
        }

        // Windows 10 的 Accent Acrylic 会在拖动循环的每个位置重新计算模糊区域，拖动期间改用轻量纯色渐变，避免 DWM 队列堆积；Windows 11 保持原有合成路径。
        internal void SetMoving(IntPtr window, bool isMoving)
        {
            if (!initialized || !active || appliedWindow != window || windowsBuild >= 22000 ||
                moving == isMoving) return;
            int result = SetAccent(window,
                isMoving ? NativeMethods.AccentState.Gradient : NativeMethods.AccentState.Acrylic,
                tint);
            if (result != 0) moving = isMoving;
        }

        internal void Reset()
        {
            appliedWindow = IntPtr.Zero;
            initialized = false;
            active = false;
            moving = false;
        }

        private int ApplyCorners(IntPtr window, bool useRoundedCorners)
        {
            rounded = useRoundedCorners;
            int corner = rounded ? 2 : 1;
            return windowsBuild >= 22000
                ? NativeMethods.DwmSetWindowAttribute(window, 33, ref corner, sizeof(int)) : -1;
        }

        // 未声明 Windows 10 清单时 Environment.OSVersion 可能返回兼容版本号，此处直接查询真实系统构建号用于 DWM 版本门控。
        private static int GetWindowsBuild()
        {
            try
            {
                OsVersion version = new OsVersion();
                version.Size = Marshal.SizeOf(version);
                if (RtlGetVersion(ref version) == 0) return version.Build;
            }
            catch { }
            return Environment.OSVersion.Version.Build;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct OsVersion
        {
            internal int Size, Major, Minor, Build, Platform;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            internal string ServicePack;
        }

        [DllImport("ntdll.dll", CharSet = CharSet.Unicode)]
        private static extern int RtlGetVersion(ref OsVersion version);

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
