using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Iris.Native
{
    /// <summary>
    /// 统一管理通过 Apple Mobile Device Service (usbmuxd) 连接的 iOS 设备发现、信息缓存、前置条件匹配与 syslog 实时采集。
    /// </summary>
    internal sealed class IosDeviceManager : IDisposable
    {
        private sealed class IosDeviceEntry
        {
            internal int DeviceId;
            internal string Udid = "";
            internal string State = "unauthorized";
            internal string StateMessage = "";
            internal long ConnectionRevision;
            internal string Model = "";
            internal string ProductType = "";
            internal string DeviceName = "";
            internal string WifiAddress = "";
            internal string ProductVersion = "";
            internal string BuildVersion = "";
            internal string HardwareSerial = "";
            internal string Battery = "-";
            internal string Storage = "-";
            internal string[] Imeis = new string[0];
            internal List<IosInstalledApp> UserApps = new List<IosInstalledApp>();
            internal DateTime AppsExpiresAt = DateTime.MinValue;
            internal DateTime TelemetryExpiresAt = DateTime.MinValue;
        }

        private readonly object gate = new object();
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly AutoResetEvent rescanRequested = new AutoResetEvent(false);
        private readonly Dictionary<string, IosDeviceEntry> entries =
            new Dictionary<string, IosDeviceEntry>(StringComparer.OrdinalIgnoreCase);
        private Thread listenThread;
        private Thread pollThread;
        private bool started;
        private bool disposed;
        private bool serviceAvailable;
        private string serviceDetail = "";
        private string serviceError = "";
        private long revisionSequence;

        internal event Action Changed;

        internal bool ServiceAvailable { get { lock (gate) return serviceAvailable; } }
        internal string ServiceDetail { get { lock (gate) return serviceDetail; } }
        internal string ServiceError { get { lock (gate) return serviceError; } }

        internal void Start()
        {
            lock (gate)
            {
                if (started || disposed) return;
                stopEvent.Reset();
                started = true;
                listenThread = new Thread(ListenLoop)
                {
                    IsBackground = true,
                    Name = "Iris iOS usbmux listener"
                };
                pollThread = new Thread(PollLoop)
                {
                    IsBackground = true,
                    Name = "Iris iOS device monitor"
                };
                listenThread.Start();
                pollThread.Start();
            }
        }

        internal void Stop()
        {
            Thread oldListen;
            Thread oldPoll;
            lock (gate)
            {
                if (!started || disposed)
                {
                    bool hadEntries = entries.Count > 0;
                    entries.Clear();
                    if (hadEntries) RaiseChanged();
                    return;
                }
                started = false;
                oldListen = listenThread;
                oldPoll = pollThread;
                listenThread = null;
                pollThread = null;
                serviceAvailable = false;
                serviceDetail = "";
                serviceError = "";
            }
            stopEvent.Set();
            rescanRequested.Set();
            try { if (oldListen != null && oldListen != Thread.CurrentThread) oldListen.Join(2000); } catch { }
            try { if (oldPoll != null && oldPoll != Thread.CurrentThread) oldPoll.Join(2000); } catch { }
            ClearDevices();
        }

        internal void RefreshNow()
        {
            lock (gate)
            {
                if (!started || disposed) return;
            }
            string detail;
            string error;
            bool available = IosUsbmuxClient.IsServiceAvailable(out detail, out error);
            lock (gate)
            {
                serviceAvailable = available;
                serviceDetail = detail;
                serviceError = error;
            }
            if (available) ScanDevices(true);
            else ClearDevices();
            rescanRequested.Set();
        }

        internal bool HasDevice(string serial)
        {
            if (String.IsNullOrWhiteSpace(serial)) return false;
            lock (gate) return entries.ContainsKey(serial.Trim());
        }

        internal bool IsOnline(string serial)
        {
            if (String.IsNullOrWhiteSpace(serial)) return false;
            lock (gate)
            {
                IosDeviceEntry entry;
                return entries.TryGetValue(serial.Trim(), out entry) && entry.State == "device";
            }
        }

        internal bool GetDeviceNetworkIdentity(string serial, out string wifiAddress, out string deviceName)
        {
            wifiAddress = "";
            deviceName = "";
            if (String.IsNullOrWhiteSpace(serial)) return false;
            lock (gate)
            {
                IosDeviceEntry entry;
                if (!entries.TryGetValue(serial.Trim(), out entry)) return false;
                wifiAddress = entry.WifiAddress ?? "";
                deviceName = entry.DeviceName ?? "";
                return true;
            }
        }

        internal long ConnectionRevisionOf(string serial)
        {
            if (String.IsNullOrWhiteSpace(serial)) return 0;
            lock (gate)
            {
                IosDeviceEntry entry;
                if (!entries.TryGetValue(serial.Trim(), out entry) || entry.State != "device") return 0;
                return entry.ConnectionRevision;
            }
        }

        internal Dictionary<string, object>[] GetDevices()
        {
            lock (gate)
            {
                return entries.Values
                    .OrderBy(item => item.Model, StringComparer.OrdinalIgnoreCase)
                    .Select(ToDictionary)
                    .ToArray();
            }
        }

        private static Dictionary<string, object> ToDictionary(IosDeviceEntry entry)
        {
            return new Dictionary<string, object>
            {
                { "platform", "ios" },
                { "serial", entry.Udid },
                { "state", entry.State },
                { "adb_state", entry.State },
                { "state_message", entry.StateMessage },
                { "manufacturer", "Apple" },
                { "brand", "Apple" },
                { "model", entry.Model.Length > 0 ? entry.Model : "iPhone" },
                { "product", entry.ProductType },
                { "device", entry.ProductType },
                { "android_version", entry.ProductVersion },
                { "system_version", entry.BuildVersion },
                { "hardware_serial", entry.HardwareSerial },
                { "sdk", "" },
                { "resolution", "-" },
                { "battery", entry.Battery },
                { "storage", entry.Storage },
                { "connection", "USB" },
                { "connection_revision", entry.ConnectionRevision }
            };
        }

        private void ListenLoop()
        {
            while (!stopEvent.WaitOne(0))
            {
                string detail;
                string error;
                bool available = IosUsbmuxClient.IsServiceAvailable(out detail, out error);
                lock (gate)
                {
                    serviceAvailable = available;
                    serviceDetail = detail;
                    serviceError = error;
                }
                if (!available)
                {
                    ClearDevices();
                    stopEvent.WaitOne(5000);
                    continue;
                }
                try
                {
                    ScanDevices(false);
                    IosUsbmuxClient.RunListenLoop(stopEvent, delegate { rescanRequested.Set(); });
                }
                catch (Exception exception)
                {
                    if (stopEvent.WaitOne(0)) break;
                    NativeLog.Write("ios usbmux listen interrupted: " + exception.Message);
                    stopEvent.WaitOne(2000);
                }
            }
        }

        private void PollLoop()
        {
            while (!stopEvent.WaitOne(0))
            {
                int index = WaitHandle.WaitAny(new WaitHandle[] { stopEvent, rescanRequested }, 5000);
                if (index == 0) break;
                string detail;
                string error;
                bool available = IosUsbmuxClient.IsServiceAvailable(out detail, out error);
                bool changedState = false;
                lock (gate)
                {
                    if (serviceAvailable != available || serviceError != error)
                    {
                        serviceAvailable = available;
                        serviceDetail = detail;
                        serviceError = error;
                        changedState = true;
                    }
                }
                if (available)
                {
                    if (ScanDevices(false) || changedState) RaiseChanged();
                }
                else
                {
                    bool cleared = ClearDevices();
                    if (cleared || changedState) RaiseChanged();
                }
            }
        }

        private bool ClearDevices()
        {
            bool changed;
            lock (gate)
            {
                changed = entries.Count > 0;
                entries.Clear();
            }
            if (changed) RaiseChanged();
            return changed;
        }

        private bool ScanDevices(bool forceRefresh)
        {
            List<IosUsbmuxDevice> attached;
            try
            {
                attached = IosUsbmuxClient.ListDevices();
            }
            catch (Exception exception)
            {
                NativeLog.Write("ios list devices failed: " + exception.Message);
                return false;
            }

            bool changed = false;
            HashSet<string> activeUdids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (IosUsbmuxDevice dev in attached)
            {
                activeUdids.Add(dev.Udid);
                IosDeviceEntry existing;
                bool isNew;
                lock (gate)
                {
                    isNew = !entries.TryGetValue(dev.Udid, out existing);
                    if (isNew)
                    {
                        existing = new IosDeviceEntry
                        {
                            DeviceId = dev.DeviceId,
                            Udid = dev.Udid,
                            Model = "iPhone",
                            State = "connecting",
                            StateMessage = "正在读取设备信息"
                        };
                        entries[dev.Udid] = existing;
                        changed = true;
                    }
                    else
                    {
                        existing.DeviceId = dev.DeviceId;
                    }
                }

                if (isNew || forceRefresh || existing.State != "device" || existing.TelemetryExpiresAt <= DateTime.UtcNow)
                {
                    if (RefreshEntryDetails(dev, existing)) changed = true;
                }
            }

            lock (gate)
            {
                string[] removed = entries.Keys.Where(key => !activeUdids.Contains(key)).ToArray();
                foreach (string udid in removed)
                {
                    entries.Remove(udid);
                    changed = true;
                }
            }

            if (changed) RaiseChanged();
            return changed;
        }

        private bool RefreshEntryDetails(IosUsbmuxDevice dev, IosDeviceEntry target)
        {
            bool paired;
            string pairError;
            try
            {
                using (IosLockdownClient lockdown = IosLockdownClient.Connect(dev.DeviceId, dev.Udid, out paired, out pairError))
                {
                    Dictionary<string, object> allValues = IosPlistCodec.Dict(lockdown.GetValue(null, null)["Value"])
                        ?? new Dictionary<string, object>();
                    string productType = IosPlistCodec.Str(allValues, "ProductType");
                    string deviceName = IosPlistCodec.Str(allValues, "DeviceName");
                    string wifiAddress = IosPlistCodec.Str(allValues, "WiFiAddress");
                    string productVersion = IosPlistCodec.Str(allValues, "ProductVersion");
                    string buildVersion = IosPlistCodec.Str(allValues, "BuildVersion");
                    string hardwareSerial = IosPlistCodec.Str(allValues, "SerialNumber");
                    string model = IosLockdownClient.FriendlyModelName(productType, deviceName);

                    string battery = "-";
                    string storage = "-";
                    List<string> imeis = new List<string>();
                    if (paired)
                    {
                        try
                        {
                            Dictionary<string, object> batteryValues = IosPlistCodec.Dict(
                                lockdown.GetValue("com.apple.mobile.battery", null)["Value"]);
                            if (batteryValues != null && batteryValues.ContainsKey("BatteryCurrentCapacity"))
                            {
                                battery = IosPlistCodec.Long(batteryValues, "BatteryCurrentCapacity") + "%";
                            }
                        }
                        catch { }
                        try
                        {
                            Dictionary<string, object> diskValues = IosPlistCodec.Dict(
                                lockdown.GetValue("com.apple.disk_usage", null)["Value"]);
                            if (diskValues != null)
                            {
                                long total = IosPlistCodec.Long(diskValues, "TotalDataCapacity");
                                long avail = IosPlistCodec.Long(diskValues, "TotalDataAvailable");
                                if (total > 0)
                                {
                                    storage = FormatGigabytes(avail) + " / " + FormatGigabytes(total);
                                }
                            }
                        }
                        catch { }
                        string imei1 = IosPlistCodec.Str(allValues, "InternationalMobileEquipmentIdentity").Trim();
                        string imei2 = IosPlistCodec.Str(allValues, "InternationalMobileEquipmentIdentity2").Trim();
                        if (imei1.Length > 0) imeis.Add(imei1);
                        if (imei2.Length > 0 && !String.Equals(imei2, imei1, StringComparison.OrdinalIgnoreCase)) imeis.Add(imei2);
                    }

                    lock (gate)
                    {
                        string nextState = paired ? "device" : "unauthorized";
                        string nextMessage = paired ? "设备已连接" : pairError;
                        bool changed = target.State != nextState ||
                            target.StateMessage != nextMessage ||
                            target.Model != model ||
                            target.ProductVersion != productVersion ||
                            target.BuildVersion != buildVersion ||
                            target.Battery != battery ||
                            target.Storage != storage;
                        if (nextState == "device" && target.ConnectionRevision == 0)
                            target.ConnectionRevision = Interlocked.Increment(ref revisionSequence);
                        else if (nextState != "device")
                            target.ConnectionRevision = 0;

                        target.State = nextState;
                        target.StateMessage = nextMessage;
                        target.ProductType = productType;
                        target.DeviceName = deviceName;
                        if (wifiAddress.Length > 0) target.WifiAddress = wifiAddress;
                        target.Model = model.Length > 0 ? model : "iPhone";
                        target.ProductVersion = productVersion;
                        target.BuildVersion = buildVersion;
                        target.HardwareSerial = hardwareSerial;
                        target.Battery = battery;
                        target.Storage = storage;
                        if (imeis.Count > 0) target.Imeis = imeis.ToArray();
                        target.TelemetryExpiresAt = DateTime.UtcNow.AddSeconds(paired ? 30 : 3);
                        return changed;
                    }
                }
            }
            catch (Exception exception)
            {
                NativeLog.Write("ios device refresh failed udid=" + dev.Udid + " error=" + exception.Message);
                lock (gate)
                {
                    bool changed = target.State != "unauthorized" || target.StateMessage != exception.Message;
                    target.State = "unauthorized";
                    target.StateMessage = exception.Message;
                    target.ConnectionRevision = 0;
                    target.TelemetryExpiresAt = DateTime.UtcNow.AddSeconds(3);
                    return changed;
                }
            }
        }

        private List<IosInstalledApp> ReadUserAppsCached(string udid, bool force)
        {
            IosDeviceEntry entry;
            lock (gate)
            {
                if (!entries.TryGetValue(udid, out entry)) return new List<IosInstalledApp>();
                if (!force && entry.AppsExpiresAt > DateTime.UtcNow && entry.UserApps != null)
                    return new List<IosInstalledApp>(entry.UserApps);
            }

            bool paired;
            string pairError;
            using (IosLockdownClient lockdown = IosLockdownClient.Connect(entry.DeviceId, entry.Udid, out paired, out pairError))
            {
                if (!paired) return new List<IosInstalledApp>();
                List<IosInstalledApp> apps = lockdown.ListUserApps();
                lock (gate)
                {
                    entry.UserApps = apps;
                    entry.AppsExpiresAt = DateTime.UtcNow.AddSeconds(60);
                }
                return apps;
            }
        }

        internal Dictionary<string, object> GetDeviceInfo(string udid, bool readImeis)
        {
            IosDeviceEntry entry;
            lock (gate)
            {
                if (!entries.TryGetValue((udid ?? "").Trim(), out entry) || entry.State != "device")
                    return new Dictionary<string, object> { { "ok", false }, { "message", "iOS 设备未连接或未信任" } };
            }

            Dictionary<string, object> info = new Dictionary<string, object>
            {
                { "ok", true },
                { "message", "" }
            };
            if (readImeis)
            {
                lock (gate) info["imeis"] = entry.Imeis ?? new string[0];
                return info;
            }

            try
            {
                List<IosInstalledApp> apps = ReadUserAppsCached(entry.Udid, false);
                IosInstalledApp neewer = apps.FirstOrDefault(IsNeewerApp);
                info["foreground_app"] = neewer != null
                    ? (object)new { package = neewer.BundleId, version = neewer.Version }
                    : null;
            }
            catch (Exception exception)
            {
                NativeLog.Write("ios read apps failed: " + exception.Message);
                info["foreground_app"] = null;
            }
            return info;
        }

        internal Dictionary<string, object> GetLogApplications(string udid, IDictionary<string, string> configuredNames)
        {
            IosDeviceEntry entry;
            lock (gate)
            {
                if (!entries.TryGetValue((udid ?? "").Trim(), out entry) || entry.State != "device")
                    return new Dictionary<string, object> { { "ok", false }, { "message", "iOS 设备未连接或未信任" }, { "apps", new object[0] } };
            }

            try
            {
                List<IosInstalledApp> apps = ReadUserAppsCached(entry.Udid, false);
                List<object> list = new List<object>();
                foreach (IosInstalledApp app in apps)
                {
                    bool isConfigured = configuredNames != null && configuredNames.ContainsKey(app.BundleId);
                    if (!IsNeewerApp(app) && !isConfigured) continue;
                    string label = isConfigured && !String.IsNullOrWhiteSpace(configuredNames[app.BundleId])
                        ? configuredNames[app.BundleId]
                        : app.Name;
                    list.Add(new Dictionary<string, object>
                    {
                        { "name", label },
                        { "package", app.BundleId }
                    });
                }
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "message", "" },
                    { "apps", list.ToArray() }
                };
            }
            catch (Exception exception)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false },
                    { "message", "读取 iOS 应用列表失败：" + exception.Message },
                    { "apps", new object[0] }
                };
            }
        }

        internal Dictionary<string, object> GetSubmissionPrecondition(string udid, string templateName,
            IEnumerable<Dictionary<string, object>> configuredApps)
        {
            string normalizedTemplate = (templateName ?? "").Trim();
            if (String.IsNullOrEmpty(udid) || normalizedTemplate.Length == 0)
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            IosDeviceEntry entry;
            string model;
            string productVersion;
            lock (gate)
            {
                if (!entries.TryGetValue(udid.Trim(), out entry) || entry.State != "device")
                    return new Dictionary<string, object> { { "ok", true }, { "matched", false } };
                model = entry.Model;
                productVersion = entry.ProductVersion;
            }
            if (String.IsNullOrWhiteSpace(productVersion))
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            List<IosInstalledApp> apps;
            try
            {
                apps = ReadUserAppsCached(entry.Udid, false);
            }
            catch (Exception exception)
            {
                NativeLog.Write("ios precondition read apps failed: " + exception.Message);
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };
            }

            IosInstalledApp matched = MatchTemplateApp(normalizedTemplate, apps, configuredApps);
            if (matched == null || String.IsNullOrWhiteSpace(matched.Version))
                return new Dictionary<string, object> { { "ok", true }, { "matched", false } };

            string testVersion = matched.Version.Trim();
            if (testVersion.Length > 64) testVersion = testVersion.Substring(0, 64).Trim();
            string osVersion = String.IsNullOrWhiteSpace(model)
                ? "iOS " + productVersion.Trim()
                : model.Trim() + " / iOS " + productVersion.Trim();
            if (osVersion.Length > 64) osVersion = osVersion.Substring(0, 64).Trim();

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "matched", true },
                { "packageName", matched.BundleId },
                { "testVersion", testVersion },
                { "osVersion", osVersion }
            };
        }

        internal Thread StartSyslogCapture(string udid, Action<string> onLine, Action<string> onError, ManualResetEvent stopSignal)
        {
            IosDeviceEntry entry;
            lock (gate)
            {
                if (!entries.TryGetValue((udid ?? "").Trim(), out entry) || entry.State != "device")
                    throw new InvalidOperationException("iOS 设备未连接或未信任");
            }
            int deviceId = entry.DeviceId;
            string targetUdid = entry.Udid;

            Thread worker = new Thread(delegate()
            {
                try
                {
                    bool paired;
                    string pairError;
                    using (IosLockdownClient lockdown = IosLockdownClient.Connect(deviceId, targetUdid, out paired, out pairError))
                    {
                        if (!paired)
                        {
                            if (onError != null) onError(pairError.Length > 0 ? pairError : "iOS 设备未信任此电脑");
                            return;
                        }
                        HashSet<string> userAppExecs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        try
                        {
                            foreach (IosInstalledApp app in ReadUserAppsCached(targetUdid, false))
                            {
                                if (app != null && !String.IsNullOrWhiteSpace(app.Executable))
                                    userAppExecs.Add(app.Executable.Trim());
                            }
                        }
                        catch { }
                        using (IosServiceConnection syslog = lockdown.OpenSyslogRelay())
                        {
                            syslog.Client.ReceiveTimeout = 500;
                            byte[] buffer = new byte[8192];
                            List<byte> current = new List<byte>(512);
                            bool lastLineDropped = false;
                            while (!stopSignal.WaitOne(0))
                            {
                                int read;
                                try
                                {
                                    read = syslog.Stream.Read(buffer, 0, buffer.Length);
                                }
                                catch (IOException ioEx)
                                {
                                    SocketException sock = ioEx.InnerException as SocketException;
                                    if (sock != null && sock.SocketErrorCode == SocketError.TimedOut)
                                        continue;
                                    if (stopSignal.WaitOne(0)) break;
                                    throw;
                                }
                                if (read <= 0) break;

                                for (int i = 0; i < read; i++)
                                {
                                    byte b = buffer[i];
                                    if (b == 0 || b == (byte)'\n' || b == (byte)'\r')
                                    {
                                        if (current.Count > 0)
                                        {
                                            EmitSyslogLine(current.ToArray(), userAppExecs, ref lastLineDropped, onLine);
                                            current.Clear();
                                        }
                                    }
                                    else if (b >= 32 || b == (byte)'\t')
                                    {
                                        current.Add(b);
                                    }
                                }
                            }
                            if (current.Count > 0 && !stopSignal.WaitOne(0))
                                EmitSyslogLine(current.ToArray(), userAppExecs, ref lastLineDropped, onLine);
                        }
                    }
                }
                catch (Exception exception)
                {
                    if (!stopSignal.WaitOne(0) && onError != null)
                        onError("iOS 日志采集已中断：" + exception.Message);
                    NativeLog.Write("ios syslog capture stopped udid=" + targetUdid + " error=" + exception.Message);
                }
            })
            {
                IsBackground = true,
                Name = "Iris iOS syslog relay"
            };
            worker.Start();
            return worker;
        }

        internal string GetDeviceOsVersion(string udid)
        {
            if (String.IsNullOrWhiteSpace(udid)) return "";
            lock (gate)
            {
                IosDeviceEntry entry;
                if (!entries.TryGetValue(udid.Trim(), out entry)) return "";
                string pv = (entry.ProductVersion ?? "").Trim();
                string bv = (entry.BuildVersion ?? "").Trim();
                if (pv.Length == 0) return "";
                return "iOS " + pv + (bv.Length > 0 ? " (" + bv + ")" : "");
            }
        }

        internal List<IosInstalledApp> GetInstalledAppsSnapshot(string udid)
        {
            if (String.IsNullOrWhiteSpace(udid)) return new List<IosInstalledApp>();
            try { return ReadUserAppsCached(udid.Trim(), false); }
            catch { return new List<IosInstalledApp>(); }
        }

        internal IosDiagnosticsBundle CollectDiagnosticsForSubmission(string udid, string promptTitle,
            string fallbackBundleId, DateTime windowStartLocal, DateTime windowEndLocal)
        {
            IosDiagnosticsBundle bundle = new IosDiagnosticsBundle();
            if (String.IsNullOrWhiteSpace(udid)) return bundle;

            IosDeviceEntry entry;
            int deviceId;
            string targetUdid;
            string cachedOsVersion = "";
            lock (gate)
            {
                if (!entries.TryGetValue(udid.Trim(), out entry) || entry.State != "device")
                    return bundle;
                deviceId = entry.DeviceId;
                targetUdid = entry.Udid;
                string pv = (entry.ProductVersion ?? "").Trim();
                string bv = (entry.BuildVersion ?? "").Trim();
                if (pv.Length > 0) cachedOsVersion = "iOS " + pv + (bv.Length > 0 ? " (" + bv + ")" : "");
            }
            bundle.DeviceOsVersion = cachedOsVersion;

            try
            {
                bool paired;
                string pairError;
                using (IosLockdownClient lockdown = IosLockdownClient.Connect(deviceId, targetUdid, out paired, out pairError))
                {
                    if (!paired) return bundle;

                    // 1. 对齐设备时钟与 PC 时钟（解决真机时间与 PC 不一致导致的切片错位）
                    try
                    {
                        Dictionary<string, object> timeResp = lockdown.GetValue(null, "TimeIntervalSince1970");
                        object rawTs;
                        double unixSec;
                        if (timeResp.TryGetValue("Value", out rawTs) &&
                            Double.TryParse(Convert.ToString(rawTs, CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out unixSec) &&
                            unixSec > 1000000000)
                        {
                            DateTime deviceUtcNow = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(unixSec);
                            bundle.DeviceUtcOffsetFromPc = deviceUtcNow - DateTime.UtcNow;
                            bundle.HasDeviceClock = true;
                        }
                        Dictionary<string, object> tzResp = lockdown.GetValue(null, "TimeZoneOffsetFromUTC");
                        object rawTz;
                        double tzSec;
                        if (tzResp.TryGetValue("Value", out rawTz) &&
                            Double.TryParse(Convert.ToString(rawTz, CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out tzSec))
                        {
                            bundle.DeviceTimezoneOffset = TimeSpan.FromSeconds(tzSec);
                        }
                    }
                    catch { }

                    // 2. 匹配目标 App（优先模板匹配，其次显式 BundleID，最后回退首个 Neewer 应用）
                    List<IosInstalledApp> apps = ReadUserAppsCached(targetUdid, false);
                    IosInstalledApp matched = null;
                    if (!String.IsNullOrWhiteSpace(promptTitle))
                        matched = MatchTemplateApp(promptTitle.Trim(), apps, null);
                    if (matched == null && !String.IsNullOrWhiteSpace(fallbackBundleId))
                        matched = apps.FirstOrDefault(a => String.Equals(a.BundleId, fallbackBundleId.Trim(), StringComparison.OrdinalIgnoreCase));
                    if (matched == null)
                        matched = apps.FirstOrDefault(IsNeewerApp);

                    if (matched != null)
                    {
                        bundle.TargetBundleId = matched.BundleId ?? "";
                        bundle.TargetExecutable = matched.Executable ?? "";
                        bundle.TargetAppName = matched.Name ?? "";
                        bundle.TargetAppVersion = matched.Version ?? "";
                    }

                    DateTime devWindowStartLocal = (windowStartLocal.ToUniversalTime() + bundle.DeviceUtcOffsetFromPc) + bundle.DeviceTimezoneOffset;
                    DateTime devWindowEndLocal = (windowEndLocal.ToUniversalTime() + bundle.DeviceUtcOffsetFromPc) + bundle.DeviceTimezoneOffset;

                    // 3. 通过 house_arrest 拉取目标 App 沙盒业务日志（无 <private> 脱敏）
                    if (bundle.TargetBundleId.Length > 0)
                    {
                        CollectSandboxLogs(lockdown, bundle, devWindowStartLocal, devWindowEndLocal);
                    }

                    // 4. 通过 crashreportcopymobile 拉取同时间窗目标 App 的 .ips / .crash 崩溃报告
                    CollectCrashReports(lockdown, bundle, devWindowStartLocal, devWindowEndLocal);
                }
            }
            catch (Exception exception)
            {
                NativeLog.Write("ios collect diagnostics failed: " + exception.Message);
                bundle.Notes.Add("设备诊断补充拉取失败：" + exception.Message);
            }
            return bundle;
        }

        private static void CollectSandboxLogs(IosLockdownClient lockdown, IosDiagnosticsBundle bundle,
            DateTime devWindowStartLocal, DateTime devWindowEndLocal)
        {
            string err;
            IosAfcClient afc = lockdown.OpenHouseArrestAfc(bundle.TargetBundleId, true, out err);
            bool usedContainer = afc != null;
            if (afc == null)
                afc = lockdown.OpenHouseArrestAfc(bundle.TargetBundleId, false, out err);
            if (afc == null)
            {
                bundle.Notes.Add("沙盒日志不可访问（非开发签名且未开启文件共享：" + err + "）");
                return;
            }
            using (afc)
            {
                string[] candidateDirs = usedContainer
                    ? new[] { "/Library/Caches/Logs", "/Library/Logs", "/Documents/Logs", "/Documents" }
                    : new[] { "/Documents/Logs", "/Documents" };
                List<KeyValuePair<string, KeyValuePair<long, DateTime>>> found =
                    new List<KeyValuePair<string, KeyValuePair<long, DateTime>>>();
                foreach (string dir in candidateDirs)
                {
                    List<string> entries;
                    try { entries = afc.ReadDirectory(dir); }
                    catch { continue; }
                    foreach (string name in entries)
                    {
                        if (name == "." || name == "..") continue;
                        if (!name.EndsWith(".log", StringComparison.OrdinalIgnoreCase) &&
                            !name.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)) continue;
                        string full = dir.TrimEnd('/') + "/" + name;
                        Dictionary<string, string> info;
                        try { info = afc.GetFileInfo(full); }
                        catch { continue; }
                        if (IosAfcClient.IsDirectory(info)) continue;
                        long size = IosAfcClient.FileSize(info);
                        if (size <= 0) continue;
                        DateTime mt = IosAfcClient.ModifiedTimeLocal(info);
                        found.Add(new KeyValuePair<string, KeyValuePair<long, DateTime>>(
                            full, new KeyValuePair<long, DateTime>(size, mt)));
                    }
                }
                if (found.Count == 0) return;

                // 优先读取修改时间贴近本次会话窗口的最新 2 个日志文件（允许 12 小时容差以涵盖跨天/延迟落盘）
                var picked = found
                    .Where(item => item.Value.Value == DateTime.MinValue ||
                        (item.Value.Value >= devWindowStartLocal.AddHours(-12) &&
                         item.Value.Value <= devWindowEndLocal.AddHours(2)))
                    .OrderByDescending(item => item.Value.Value)
                    .Take(2)
                    .ToList();
                if (picked.Count == 0)
                {
                    picked = found.OrderByDescending(item => item.Value.Value).Take(1).ToList();
                }

                foreach (var item in picked)
                {
                    try
                    {
                        string content = afc.ReadFileTailUtf8(item.Key, item.Value.Key, 512 * 1024);
                        if (String.IsNullOrWhiteSpace(content)) continue;
                        bundle.SandboxLogs.Add(new IosSandboxLogChunk
                        {
                            RemotePath = item.Key,
                            ModifiedDeviceLocal = item.Value.Value,
                            Content = content
                        });
                    }
                    catch (Exception ex)
                    {
                        NativeLog.Write("ios read sandbox log failed path=" + item.Key + " err=" + ex.Message);
                    }
                }
            }
        }

        private static void CollectCrashReports(IosLockdownClient lockdown, IosDiagnosticsBundle bundle,
            DateTime devWindowStartLocal, DateTime devWindowEndLocal)
        {
            try
            {
                using (IosAfcClient afc = lockdown.OpenCrashReportAfc())
                {
                    string[] dirs = new[] { "/", "/Retired" };
                    List<KeyValuePair<string, KeyValuePair<long, DateTime>>> candidates =
                        new List<KeyValuePair<string, KeyValuePair<long, DateTime>>>();
                    foreach (string dir in dirs)
                    {
                        List<string> entries;
                        try { entries = afc.ReadDirectory(dir); }
                        catch { continue; }
                        foreach (string name in entries)
                        {
                            if (name == "." || name == "..") continue;
                            if (!name.EndsWith(".ips", StringComparison.OrdinalIgnoreCase) &&
                                !name.EndsWith(".crash", StringComparison.OrdinalIgnoreCase)) continue;
                            bool nameMatch =
                                (!String.IsNullOrWhiteSpace(bundle.TargetExecutable) &&
                                 name.IndexOf(bundle.TargetExecutable, StringComparison.OrdinalIgnoreCase) >= 0) ||
                                (!String.IsNullOrWhiteSpace(bundle.TargetBundleId) &&
                                 name.IndexOf(bundle.TargetBundleId, StringComparison.OrdinalIgnoreCase) >= 0) ||
                                name.StartsWith("JetsamEvent", StringComparison.OrdinalIgnoreCase);
                            if (!nameMatch) continue;
                            string full = (dir == "/" ? "/" : dir + "/") + name;
                            Dictionary<string, string> info;
                            try { info = afc.GetFileInfo(full); }
                            catch { continue; }
                            if (IosAfcClient.IsDirectory(info)) continue;
                            DateTime mt = IosAfcClient.ModifiedTimeLocal(info);
                            if (mt != DateTime.MinValue &&
                                (mt < devWindowStartLocal.AddMinutes(-15) || mt > devWindowEndLocal.AddMinutes(10)))
                                continue;
                            candidates.Add(new KeyValuePair<string, KeyValuePair<long, DateTime>>(
                                full, new KeyValuePair<long, DateTime>(IosAfcClient.FileSize(info), mt)));
                        }
                    }

                    foreach (var item in candidates.OrderByDescending(c => c.Value.Value).Take(3))
                    {
                        try
                        {
                            byte[] raw = afc.ReadFileBytes(item.Key, 256 * 1024);
                            if (raw.Length == 0) continue;
                            string text = Encoding.UTF8.GetString(raw);
                            string fileName = Path.GetFileName(item.Key);
                            if (fileName.StartsWith("JetsamEvent", StringComparison.OrdinalIgnoreCase))
                            {
                                bool mentions =
                                    (!String.IsNullOrWhiteSpace(bundle.TargetExecutable) &&
                                     text.IndexOf(bundle.TargetExecutable, StringComparison.OrdinalIgnoreCase) >= 0) ||
                                    (!String.IsNullOrWhiteSpace(bundle.TargetBundleId) &&
                                     text.IndexOf(bundle.TargetBundleId, StringComparison.OrdinalIgnoreCase) >= 0);
                                if (!mentions) continue;
                            }
                            string summary = IosLogProcessor.SummarizeCrashReport(fileName, text);
                            if (!String.IsNullOrWhiteSpace(summary))
                            {
                                bundle.CrashDigests.Add(new IosCrashDigest
                                {
                                    FileName = fileName,
                                    ModifiedDeviceLocal = item.Value.Value,
                                    Summary = summary
                                });
                            }
                        }
                        catch { }
                    }
                }
            }
            catch (Exception ex)
            {
                NativeLog.Write("ios crash report scan failed: " + ex.Message);
            }
        }

        private static void EmitSyslogLine(byte[] rawBytes, HashSet<string> userAppExecs,
            ref bool lastLineDropped, Action<string> onLine)
        {
            if (onLine == null) return;
            string line = Encoding.UTF8.GetString(rawBytes).Trim();
            if (line.Length == 0) return;
            if (!IosLogProcessor.ShouldKeepSyslogLine(line, userAppExecs, ref lastLineDropped)) return;
            string prefix = LogcatTimeFilter.Normalize(DateTime.Now).ToString("MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture);
            onLine(prefix + " " + line);
        }

        private static bool IsNeewerApp(IosInstalledApp app)
        {
            if (app == null) return false;
            return (app.BundleId ?? "").IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0 ||
                (app.Name ?? "").IndexOf("neewer", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static IosInstalledApp MatchTemplateApp(string templateName, List<IosInstalledApp> apps,
            IEnumerable<Dictionary<string, object>> configuredApps)
        {
            if (apps == null || apps.Count == 0) return null;

            // 1. 优先匹配配置表中名称与模板完全一致且已安装的 Bundle ID。
            if (configuredApps != null)
            {
                foreach (Dictionary<string, object> item in configuredApps)
                {
                    if (item == null) continue;
                    object nameRaw;
                    object pkgRaw;
                    string name = item.TryGetValue("name", out nameRaw) ? Convert.ToString(nameRaw) ?? "" : "";
                    string pkg = item.TryGetValue("package", out pkgRaw) ? Convert.ToString(pkgRaw) ?? "" : "";
                    if (name.Trim().Length == 0 || pkg.Trim().Length == 0) continue;
                    if (!String.Equals(name.Trim(), templateName, StringComparison.OrdinalIgnoreCase)) continue;
                    IosInstalledApp configured = apps.FirstOrDefault(app =>
                        String.Equals(app.BundleId, pkg.Trim(), StringComparison.OrdinalIgnoreCase));
                    if (configured != null) return configured;
                }
            }

            List<IosInstalledApp> neewerApps = apps.Where(IsNeewerApp).ToList();
            if (neewerApps.Count == 0) return null;

            // 2. 提取模板关键词（去掉通用品牌词 neewer），进行核心词精确匹配。
            List<string> keywords = new List<string>();
            foreach (Match token in Regex.Matches(templateName.ToLowerInvariant(), @"[a-z0-9]+"))
            {
                string word = token.Value;
                if (word.Length > 0 && word != "neewer") keywords.Add(word);
            }
            if (keywords.Count == 0) return null;
            string joined = String.Concat(keywords.ToArray());

            List<IosInstalledApp> exact = new List<IosInstalledApp>();
            foreach (IosInstalledApp app in neewerApps)
            {
                string core = ExtractCoreKey(app.BundleId, app.Name);
                if (String.Equals(core, joined, StringComparison.Ordinal))
                    exact.Add(app);
            }
            if (exact.Count == 1) return exact[0];
            if (exact.Count > 1) return null;

            // 3. 退回关键词唯一包含匹配。
            List<IosInstalledApp> contains = new List<IosInstalledApp>();
            foreach (IosInstalledApp app in neewerApps)
            {
                string haystack = Regex.Replace((app.BundleId + " " + app.Name).ToLowerInvariant(), @"[^a-z0-9]", "");
                bool allMatch = true;
                foreach (string word in keywords)
                {
                    if (haystack.IndexOf(word, StringComparison.Ordinal) < 0)
                    {
                        allMatch = false;
                        break;
                    }
                }
                if (allMatch) contains.Add(app);
            }
            return contains.Count == 1 ? contains[0] : null;
        }

        private static string ExtractCoreKey(string bundleId, string appName)
        {
            string source = Regex.Replace((appName ?? "").ToLowerInvariant(), @"[^a-z0-9]", "");
            if (source.StartsWith("neewer", StringComparison.Ordinal))
                source = source.Substring(6);
            if (source.Length > 0) return source;
            string[] parts = (bundleId ?? "").ToLowerInvariant().Split('.');
            string last = parts.Length > 0 ? parts[parts.Length - 1] : "";
            last = Regex.Replace(last, @"[^a-z0-9]", "");
            if (last.StartsWith("neewer", StringComparison.Ordinal))
                last = last.Substring(6);
            return last;
        }

        private static string FormatGigabytes(long bytes)
        {
            double gb = bytes / (1024.0 * 1024.0 * 1024.0);
            return gb.ToString("0.#", CultureInfo.InvariantCulture) + "G";
        }

        private void RaiseChanged()
        {
            Action handler = Changed;
            if (handler != null)
            {
                try { handler(); }
                catch (Exception exception) { NativeLog.Write("ios device changed handler failed: " + exception.Message); }
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
            }
            stopEvent.Set();
            rescanRequested.Set();
            try { if (listenThread != null && listenThread != Thread.CurrentThread) listenThread.Join(2000); } catch { }
            try { if (pollThread != null && pollThread != Thread.CurrentThread) pollThread.Join(2000); } catch { }
            try { stopEvent.Dispose(); } catch { }
            try { rescanRequested.Dispose(); } catch { }
        }
    }
}
