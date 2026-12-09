using System;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    /// <summary>
    /// Windows 全局快捷键服务：解析快捷键表达式（如 ctrl+shift+space）并通过 Win32 RegisterHotKey 注册/注销。
    /// </summary>
    internal sealed class WindowsGlobalHotkeyService : IGlobalHotkeyService
    {
        public bool Register(IntPtr windowHandle, int id, string expression)
        {
            uint modifiers;
            uint key;
            if (!TryParse(expression, out modifiers, out key)) return false;
            return NativeMethods.RegisterHotKey(windowHandle, id,
                modifiers | NativeMethods.MOD_NOREPEAT, key);
        }

        public void Unregister(IntPtr windowHandle, int id)
        {
            NativeMethods.UnregisterHotKey(windowHandle, id);
        }

        private static bool TryParse(string expression, out uint modifiers, out uint key)
        {
            modifiers = 0;
            key = 0;
            foreach (string raw in (expression ?? "").ToLowerInvariant().Split('+'))
            {
                string part = raw.Trim();
                if (part == "ctrl" || part == "control") modifiers |= NativeMethods.MOD_CONTROL;
                else if (part == "shift") modifiers |= NativeMethods.MOD_SHIFT;
                else if (part == "alt") modifiers |= NativeMethods.MOD_ALT;
                else if (part == "win" || part == "meta") modifiers |= NativeMethods.MOD_WIN;
                else if (part == "`" || part == "grave" || part == "backquote") key = (uint)Keys.Oem3;
                else if (part == "space") key = (uint)Keys.Space;
                else if (part.Length == 1 && Char.IsLetterOrDigit(part[0])) key = (uint)Char.ToUpperInvariant(part[0]);
                else
                {
                    Keys parsed;
                    if (Enum.TryParse<Keys>(part, true, out parsed)) key = (uint)parsed;
                }
            }
            return key != 0;
        }
    }
}
