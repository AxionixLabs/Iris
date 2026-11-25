using System;
using System.Collections.Generic;
using System.Linq;

namespace DeskFlow.Native
{
    internal static class DeviceConnectionNotificationSmoke
    {
        internal static void Run()
        {
            DateTime now = new DateTime(2026, 11, 25, 0, 0, 0, DateTimeKind.Utc);
            FakeNotifications notifications = new FakeNotifications();
            DeviceConnectionNotifications state = new DeviceConnectionNotifications(notifications, null, () => now);
            state.Update(Snapshot(1, ""));
            Require(notifications.Shown.Count == 1 && notifications.Shown[0].Title == "等待设备连接", "Startup waiting notification missing");
            state.Update(Snapshot(2, "alpha\tdevice model:V1938T\n"));
            Require(notifications.Active.Count == 0, "Connected device retained its old waiting toast");
            Require(notifications.Shown.Count == 1, "Connection was declared recording before startup completed");
            state.RecordingStarted("alpha", "vivo V1938T", 2);
            Require(notifications.Shown.Last().Title == "vivo V1938T 已连接" &&
                notifications.Shown.Last().Message.Contains("当前正在录制"), "Recording-ready success notification missing");
            state.RecordingStarted("alpha", "vivo V1938T", 2);
            Require(notifications.Shown.Count == 2, "Recording segments repeated the connection toast");
            state.Update(Snapshot(2, "alpha\tdevice model:V1938T\n"));

            state.Update(Snapshot(3, "alpha\toffline\n"));
            Require(notifications.Shown.Last().Title == "vivo V1938T 已断开", "Disconnect was deferred until capture cleanup");
            state.Update(Snapshot(4, ""));
            Require(notifications.Shown.Count == 3 && notifications.Active.Count == 1,
                "Device removal repeated or removed the offline disconnect notification");

            state.Update(Snapshot(5, "alpha\tconnecting model:V1938T\n"));
            state.Update(Snapshot(6, "alpha\tunauthorized model:V1938T\n"));
            now = now.AddMilliseconds(500);
            state.Update(Snapshot(7, "alpha\terror model:V1938T\n"));
            now = now.AddMilliseconds(500);
            state.Update(Snapshot(8, "alpha\tdevice model:V1938T\n"));
            now = now.AddSeconds(3);
            state.Tick();
            Require(notifications.Shown.Count == 3, "Transient reconnect state emitted an error after recovery");
            state.Update(Snapshot(3, "alpha\toffline\n"));
            state.RecordingStarted("alpha", "vivo V1938T", 2);
            Require(notifications.Shown.Count == 3, "A stale state/recorder from the previous connection emitted a toast");
            state.RecordingStarted("alpha", "vivo V1938T", 8);
            Require(notifications.Shown.Last().Title == "vivo V1938T 已连接" && notifications.Active.Count == 1,
                "Reconnect did not replace the old notification with recording success");

            state.Update(Snapshot(9, ""));
            state.Update(Snapshot(10, "alpha\tdevice model:V1938T\n"));
            now = now.AddSeconds(6);
            state.Tick();
            Require(notifications.Shown.Last().Message == "设备已连接，正在准备录制", "Recorder startup timeout claimed recording success");
            state.RecordingStarted("alpha", "vivo V1938T", 10);
            Require(notifications.Active.Count == 1 && notifications.Shown.Last().Message.Contains("当前正在录制"),
                "Actual recorder startup did not replace the preparation notification");

            state.Update(Snapshot(11, "alpha\tunauthorized model:V1938T\n"));
            int beforeAuthorization = notifications.Shown.Count;
            state.Tick();
            Require(notifications.Shown.Count == beforeAuthorization, "Authorization transient was not debounced");
            now = now.AddSeconds(3);
            state.Tick();
            Require(notifications.Shown.Last().Title.Contains("等待授权"), "Persistent authorization did not show the proper action");
            state.Update(Snapshot(12, "alpha\tdevice model:V1938T\nbeta\tdevice model:Pixel\n"));
            state.RecordingStarted("alpha", "vivo V1938T", 12);
            state.RecordingStarted("beta", "Pixel", 12);
            state.Update(Snapshot(13, "beta\tdevice model:Pixel\n"));
            Require(notifications.Shown.Last().Title == "vivo V1938T 已断开" && notifications.Active.Count == 2,
                "Another online device swallowed the selected device's disconnect notification");
            TestExternalScreenClosed();
        }

        private static void TestExternalScreenClosed()
        {
            FakeNotifications notifications = new FakeNotifications();
            int detailsOpened = 0;
            DeviceConnectionNotifications state = new DeviceConnectionNotifications(notifications, () => detailsOpened++);
            state.Update(Snapshot(2, "alpha\tdevice model:Phone\n"));
            state.RecordingStarted("alpha", "Phone", 2);
            int before = notifications.Shown.Count;
            state.ExternalScreenClosed("alpha", 2, false);
            state.ExternalScreenClosed("beta", 2, true);
            state.ExternalScreenClosed("alpha", 1, true);
            Require(notifications.Shown.Count == before, "Stopped, other-device or stale recording emitted continuing feedback");
            state.ExternalScreenClosed("alpha", 2, true);
            Require(notifications.Shown.Last().Title == "Phone 投屏已关闭" &&
                notifications.Shown.Last().Message == "后台录屏仍在继续" && notifications.Active.Count == 1,
                "Closing the projection did not replace the connection toast with recording feedback");
            Require(detailsOpened == 0, "Recording feedback activated the main window automatically");
            notifications.Shown.Last().Activated("device-details");
            Require(detailsOpened == 1, "Recording feedback details action did not open the main window");
            before = notifications.Shown.Count;
            state.RecordingStarted("alpha", "Phone", 2);
            Require(notifications.Shown.Count == before, "A later recording segment replaced the projection-close feedback");
            state.Update(Snapshot(3, ""));
            state.ExternalScreenClosed("alpha", 2, true);
            Require(notifications.Shown.Last().Title == "Phone 已断开" && notifications.Active.Count == 1,
                "Disconnect retained or emitted obsolete recording feedback");
            state.Update(Snapshot(4, "alpha\tdevice model:Phone\n"));
            before = notifications.Shown.Count;
            state.ExternalScreenClosed("alpha", 2, true);
            Require(notifications.Shown.Count == before, "An old close event claimed recording after reconnect");
        }

        private static AdbDeviceSnapshot Snapshot(long revision, string devices)
        {
            return new AdbDeviceSnapshot(revision, true, true, true, "fake-adb", "", "",
                AdbDeviceManager.ParseDevices(devices), new Dictionary<string, object>[0]);
        }

        private static void Require(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }

        private sealed class Notification
        {
            internal string Key;
            internal string Title;
            internal string Message;
            internal Action<string> Activated;
        }

        private sealed class FakeNotifications : IDesktopNotificationService
        {
            internal readonly List<Notification> Shown = new List<Notification>();
            internal readonly HashSet<string> Active = new HashSet<string>();
            public bool Show(string key, string title, string message, Action activated)
            {
                return ShowActions(key, title, message, null, null);
            }
            public bool ShowActions(string key, string title, string message,
                IEnumerable<DesktopNotificationAction> actions, Action<string> activated)
            {
                Shown.Add(new Notification { Key = key, Title = title, Message = message, Activated = activated });
                Active.Add(key);
                return true;
            }
            public void Hide(string key) { Active.Remove(key); }
            public void Dispose() { }
        }
    }
}
