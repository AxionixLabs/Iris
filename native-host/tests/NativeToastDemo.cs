using System;
using System.IO;
using System.Reflection;
using System.Security;
using System.Threading;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;

namespace DeskFlow.Native
{
    // Manual demo for the Windows native Toast shape. It deliberately uses the
    // same AppUserModelId and shortcut registration as the production service.
    internal static class NativeToastDemo
    {
        private const string AppId = "DeskFlow.Native.Feedback";

        private static int Main(string[] args)
        {
            string executable = System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName;
            WindowsDesktopNotificationService registration =
                new WindowsDesktopNotificationService(executable);
            MethodInfo registerShortcut = typeof(WindowsDesktopNotificationService).GetMethod(
                "RegisterShortcut", BindingFlags.Instance | BindingFlags.NonPublic);
            if (registerShortcut == null) throw new InvalidOperationException("Toast shortcut registration is unavailable");
            registerShortcut.Invoke(registration, null);

            ToastNotifier notifier = ToastNotificationManager.CreateToastNotifier(AppId);
            XmlDocument content = new XmlDocument();
            string logoPath = Path.GetFullPath(Path.Combine(
                AppDomain.CurrentDomain.BaseDirectory, "..", "..", "frontend", "public", "DeskFlow.ico"));
            string logoUri = new Uri(logoPath).AbsoluteUri;
            content.LoadXml(
                "<toast launch=\"native-toast-demo\">" +
                "<visual><binding template=\"ToastGeneric\">" +
                "<image placement=\"appLogoOverride\" src=\"" + SecurityElement.Escape(logoUri) +
                "\" hint-crop=\"circle\"/>" +
                "<text>等待设备连接</text>" +
                "<text>未连接设备</text>" +
                "</binding></visual>" +
                "<actions>" +
                "<action content=\"查看详情 &gt;\" arguments=\"action=details\"/>" +
                "</actions></toast>");

            ToastNotification notification = new ToastNotification(content);
            notification.Tag = "native-toast-demo";
            notification.Group = "demo";
            notification.ExpirationTime = DateTimeOffset.Now.AddMinutes(5);
            notification.Activated += delegate { Console.WriteLine("Toast action activated"); };
            notification.Failed += delegate(ToastNotification sender, ToastFailedEventArgs error)
            {
                Console.Error.WriteLine("Toast failed: " + error.ErrorCode);
            };
            notifier.Show(notification);
            Console.WriteLine("Native Toast shown. It remains available for 30 seconds.");
            Thread.Sleep(30000);
            return 0;
        }
    }
}
