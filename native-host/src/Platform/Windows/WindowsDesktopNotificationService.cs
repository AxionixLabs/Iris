using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security;
using System.Text;
using System.Reflection;
using Microsoft.Win32;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;

namespace DeskFlow.Native
{
    // Each toast owns its activation callback, so clicking an older notification
    // cannot accidentally open the most recently completed submission.
    internal sealed class WindowsDesktopNotificationService : IDesktopNotificationService
    {
        private const string AppId = "DeskFlow.Native.Feedback";
        private readonly string executablePath;
        private readonly Dictionary<string, ToastNotification> notifications =
            new Dictionary<string, ToastNotification>(StringComparer.Ordinal);
        private readonly Queue<string> order = new Queue<string>();
        private ToastNotifier notifier;

        internal WindowsDesktopNotificationService(string executable)
        {
            executablePath = executable;
        }

        public bool Show(string key, string title, string message, Action activated)
        {
            return ShowCore(key, title, message, null, true, delegate(string argument)
            {
                if (activated != null) activated();
            });
        }

        public bool ShowActions(string key, string title, string message,
            IEnumerable<DesktopNotificationAction> actions, Action<string> activated)
        {
            return ShowCore(key, title, message, actions, false, activated);
        }

        private bool ShowCore(string key, string title, string message,
            IEnumerable<DesktopNotificationAction> actions, bool includeAttribution,
            Action<string> activated)
        {
            if (notifications.ContainsKey(key)) return true;
            try
            {
                if (notifier == null)
                {
                    RegisterShortcut();
                    notifier = ToastNotificationManager.CreateToastNotifier(AppId);
                }
                XmlDocument content = new XmlDocument();
                StringBuilder xml = new StringBuilder();
                xml.Append("<toast><visual><binding template=\"ToastGeneric\"><text>");
                xml.Append(SecurityElement.Escape(title));
                xml.Append("</text><text>");
                xml.Append(SecurityElement.Escape(message));
                xml.Append("</text>");
                if (includeAttribution)
                    xml.Append("<text placement=\"attribution\">点击查看禅道回显</text>");
                xml.Append("</binding></visual>");
                DesktopNotificationAction[] notificationActions = actions == null
                    ? new DesktopNotificationAction[0] : actions.ToArray();
                if (notificationActions.Length > 0)
                {
                    xml.Append("<actions>");
                    foreach (DesktopNotificationAction action in notificationActions)
                    {
                        if (action == null || String.IsNullOrWhiteSpace(action.Content)) continue;
                        xml.Append("<action content=\"");
                        xml.Append(SecurityElement.Escape(action.Content));
                        xml.Append("\" arguments=\"");
                        xml.Append(SecurityElement.Escape(action.Argument));
                        xml.Append("\"/>");
                    }
                    xml.Append("</actions>");
                }
                xml.Append("</toast>");
                content.LoadXml(xml.ToString());
                ToastNotification notification = new ToastNotification(content);
                notification.Tag = Guid.NewGuid().ToString("N").Substring(0, 16);
                notification.Group = "submissions";
                notification.ExpirationTime = DateTimeOffset.Now.AddDays(1);
                notification.Activated += delegate(ToastNotification sender, object args)
                {
                    if (activated == null) return;
                    string argument = "";
                    try
                    {
                        PropertyInfo property = args == null ? null : args.GetType().GetProperty("Arguments");
                        if (property != null) argument = Convert.ToString(property.GetValue(args, null));
                    }
                    catch { }
                    try { activated(argument ?? ""); }
                    catch (Exception exception) { NativeLog.Write("notification action failed: " + exception.Message); }
                };
                notification.Failed += delegate(ToastNotification sender, ToastFailedEventArgs args)
                {
                    NativeLog.Write("feedback notification failed: " + args.ErrorCode);
                };
                notifier.Show(notification);
                notifications.Add(key, notification);
                order.Enqueue(key);
                while (order.Count > 64)
                {
                    string oldest = order.Dequeue();
                    Hide(oldest);
                }
                NativeLog.Write("feedback notification shown");
                return true;
            }
            catch (Exception exception)
            {
                NativeLog.Write("feedback notification unavailable: " + exception);
                return false;
            }
        }

        public void Hide(string key)
        {
            ToastNotification notification;
            if (!notifications.TryGetValue(key, out notification)) return;
            try
            {
                if (notifier != null) notifier.Hide(notification);
                ToastNotificationManager.History.Remove(notification.Tag, notification.Group, AppId);
            }
            catch (Exception exception) { NativeLog.Write("notification hide failed: " + exception.Message); }
            notifications.Remove(key);
        }

        public void Dispose()
        {
            // These callbacks belong to the running host, not a COM background
            // activator. Remove outstanding toasts when that host exits.
            if (notifier != null)
            {
                foreach (ToastNotification notification in notifications.Values)
                    try { notifier.Hide(notification); } catch { }
                try { ToastNotificationManager.History.Clear(AppId); } catch { }
            }
            notifications.Clear();
            order.Clear();
        }

        private void RegisterShortcut()
        {
            // Explicit identity also makes a portable Win32 host visible in
            // Windows notification settings before Explorer indexes its shortcut.
            using (RegistryKey registration = Registry.CurrentUser.CreateSubKey(
                @"Software\Classes\AppUserModelId\" + AppId))
            {
                registration.SetValue("DisplayName", "DeskFlow");
                registration.SetValue("IconUri", executablePath);
                registration.SetValue("ShowInSettings", 1, RegistryValueKind.DWord);
            }
            string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "DeskFlow");
            Directory.CreateDirectory(directory);
            object link = new ShellLink();
            try
            {
                IShellLinkW shortcut = (IShellLinkW)link;
                shortcut.SetPath(executablePath);
                shortcut.SetWorkingDirectory(Path.GetDirectoryName(executablePath));
                shortcut.SetDescription("DeskFlow 桌面效率工具箱");
                shortcut.SetIconLocation(executablePath, 0);
                IPropertyStore properties = (IPropertyStore)link;
                PropertyKey key = new PropertyKey
                {
                    FormatId = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = 5
                };
                PropVariant value = new PropVariant { Type = 31, Pointer = Marshal.StringToCoTaskMemUni(AppId) };
                try
                {
                    properties.SetValue(ref key, ref value);
                    properties.Commit();
                }
                finally { Marshal.FreeCoTaskMem(value.Pointer); }
                ((IPersistFile)link).Save(Path.Combine(directory, "DeskFlow.lnk"), true);
            }
            finally { Marshal.ReleaseComObject(link); }
        }

        [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
        private class ShellLink { }

        [StructLayout(LayoutKind.Sequential, Pack = 4)]
        private struct PropertyKey { public Guid FormatId; public uint Id; }

        [StructLayout(LayoutKind.Explicit, Size = 24)]
        private struct PropVariant
        {
            [FieldOffset(0)] public ushort Type;
            [FieldOffset(8)] public IntPtr Pointer;
        }

        [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IPropertyStore
        {
            void GetCount(out uint count);
            void GetAt(uint index, out PropertyKey key);
            void GetValue(ref PropertyKey key, out PropVariant value);
            void SetValue(ref PropertyKey key, ref PropVariant value);
            void Commit();
        }

        [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellLinkW
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, IntPtr data, uint flags);
            void GetIDList(out IntPtr idList);
            void SetIDList(IntPtr idList);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder description, int size);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string description);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string path);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder arguments, int size);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string arguments);
            void GetHotkey(out short hotkey);
            void SetHotkey(short hotkey);
            void GetShowCmd(out int command);
            void SetShowCmd(int command);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
            void Resolve(IntPtr window, uint flags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
        }
    }
}
