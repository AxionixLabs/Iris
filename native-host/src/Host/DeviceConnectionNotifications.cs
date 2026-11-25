using System;
using System.Collections.Generic;
using System.Linq;

namespace DeskFlow.Native
{
    // Called only on the host UI thread. Connection snapshots are independent
    // from slow device-detail queries and video finalization.
    internal sealed class DeviceConnectionNotifications
    {
        private sealed class DeviceState
        {
            internal string Serial;
            internal string Name;
            internal string State = "disconnected";
            internal string Message = "";
            internal long ConnectedRevision;
            internal DateTime DueAt = DateTime.MaxValue;
            internal string NotificationKey = "";
            internal string Presented = "";
        }

        private readonly IDesktopNotificationService notifications;
        private readonly Action showDetails;
        private readonly Func<DateTime> utcNow;
        private readonly Dictionary<string, DeviceState> states =
            new Dictionary<string, DeviceState>(StringComparer.OrdinalIgnoreCase);
        private long revision = -1;
        private long sequence;
        private string waitingKey = "";

        internal DeviceConnectionNotifications(IDesktopNotificationService notifications, Action showDetails,
            Func<DateTime> utcNow = null)
        {
            this.notifications = notifications;
            this.showDetails = showDetails;
            this.utcNow = utcNow ?? (() => DateTime.UtcNow);
        }

        internal void Update(AdbDeviceSnapshot snapshot)
        {
            if (snapshot == null || !snapshot.Initialized || snapshot.Revision < revision) return;
            revision = snapshot.Revision;
            Dictionary<string, Dictionary<string, object>> current = snapshot.Devices.ToDictionary(
                item => Text(item, "serial"), StringComparer.OrdinalIgnoreCase);
            if (current.Count > 0 && waitingKey.Length > 0)
            {
                notifications.Hide(waitingKey);
                waitingKey = "";
            }
            if (current.Count == 0 && states.Count == 0 && waitingKey.Length == 0)
            {
                waitingKey = NextKey("waiting");
                Show(waitingKey, "等待设备连接", "未连接设备");
            }
            foreach (string serial in states.Keys.Union(current.Keys, StringComparer.OrdinalIgnoreCase).ToArray())
            {
                DeviceState device;
                if (!states.TryGetValue(serial, out device))
                    states[serial] = device = new DeviceState { Serial = serial, Name = serial };
                Dictionary<string, object> info;
                string state = current.TryGetValue(serial, out info) ? Text(info, "state") : "disconnected";
                if (info != null)
                {
                    string name = (Text(info, "manufacturer") + " " + Text(info, "model").Replace('_', ' ')).Trim();
                    if (name.Length > 0 && (Text(info, "manufacturer").Length > 0 || device.Name == serial))
                        device.Name = name;
                    device.Message = Text(info, "state_message");
                }
                if (state == device.State) continue;
                string previous = device.State;
                device.State = state;
                device.DueAt = DateTime.MaxValue;
                if (state == "disconnected" && device.Presented == "disconnected") continue;
                Hide(device);
                if (state == "device")
                {
                    device.ConnectedRevision = snapshot.ConnectionRevisionOf(serial);
                    // Prefer one success toast after the recorder is ready. If
                    // capture cannot start, do not claim that it is recording.
                    device.DueAt = utcNow().AddSeconds(5);
                }
                else if (state == "disconnected" || (state == "offline" && previous == "device"))
                {
                    if (device.ConnectedRevision > 0)
                        Present(device, "disconnected", device.Name + " 已断开", "设备连接已断开，等待重新连接");
                }
                else if (state != "connecting")
                {
                    // Authorization and validation errors may be transient
                    // during USB enumeration. A newer state cancels this toast.
                    device.DueAt = utcNow().AddSeconds(2);
                }
            }
        }

        internal void RecordingStarted(string serial, string name, long connectionRevision)
        {
            DeviceState device;
            if (!states.TryGetValue(serial, out device) || device.State != "device" ||
                connectionRevision != device.ConnectedRevision) return;
            device.DueAt = DateTime.MaxValue;
            if (!String.IsNullOrWhiteSpace(name)) device.Name = name.Trim();
            Present(device, "recording", device.Name + " 已连接", "设备已连接，当前正在录制");
        }

        internal void ExternalScreenClosed(string serial, long connectionRevision, bool recording)
        {
            DeviceState device;
            if (!recording || !states.TryGetValue(serial, out device) || device.State != "device" ||
                connectionRevision != device.ConnectedRevision) return;
            Hide(device);
            device.DueAt = DateTime.MaxValue;
            device.NotificationKey = NextKey(serial);
            if (Show(device.NotificationKey, device.Name + " 投屏已关闭", "后台录屏仍在继续"))
                device.Presented = "recording";
        }

        internal void Tick()
        {
            foreach (DeviceState device in states.Values)
            {
                if (device.DueAt > utcNow()) continue;
                device.DueAt = DateTime.MaxValue;
                if (device.State == "device")
                    Present(device, "connected", device.Name + " 已连接", "设备已连接，正在准备录制");
                else if (device.State == "unauthorized")
                    Present(device, "unauthorized", device.Name + " 等待授权", "请在手机上确认 USB 调试授权");
                else if (device.State == "offline")
                    Present(device, "offline", device.Name + " 设备离线", "请检查 USB 连接或重新连接设备");
                else if (device.State == "error")
                    Present(device, "error", device.Name + " 设备连接异常", device.Message);
            }
        }

        private void Present(DeviceState device, string kind, string title, string message)
        {
            if (device.Presented == kind) return;
            Hide(device);
            device.NotificationKey = NextKey(device.Serial);
            if (Show(device.NotificationKey, title, message)) device.Presented = kind;
        }

        private bool Show(string key, string title, string message)
        {
            bool shown = notifications.ShowActions(key, title, message,
                new[] { new DesktopNotificationAction("查看详情 >", "device-details") },
                delegate(string argument) { if (showDetails != null) showDetails(); });
            NativeLog.Write("device notification revision=" + revision + " title=" + title + " message=" + message);
            return shown;
        }

        private void Hide(DeviceState device)
        {
            if (device.NotificationKey.Length > 0) notifications.Hide(device.NotificationKey);
            device.NotificationKey = "";
            device.Presented = "";
        }

        private string NextKey(string serial) { return "device-state-" + serial + "-" + (++sequence); }
        private static string Text(Dictionary<string, object> item, string key)
        {
            object value;
            return item.TryGetValue(key, out value) ? Convert.ToString(value) ?? "" : "";
        }
    }
}
