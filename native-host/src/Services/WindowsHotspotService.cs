using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Networking;
using Windows.Networking.Connectivity;
using Windows.Networking.NetworkOperators;

namespace Iris.Native
{
    /// <summary>
    /// 管理 Windows 原生 2.4GHz 移动热点启停与二维码负载，并结合 USB WiFiAddress、usbmuxd 无线同网 UDID 与非通用设备名精确判定当前 iOS 设备是否一致。
    /// </summary>
    internal sealed class WindowsHotspotService
    {
        private const int StatusCacheMs = 1200;

        private readonly object gate = new object();
        private bool startedByIris;
        private DateTime lastProbeUtc = DateTime.MinValue;
        private string lastProbeKey = "";
        private Dictionary<string, object> cachedStatus;

        internal bool StartedByIris
        {
            get { lock (gate) return startedByIris; }
        }

        internal Dictionary<string, object> GetStatus(string usbWifiMac, string usbDeviceName, bool autoStart,
            IList<string> usbmuxNetworkIps = null)
        {
            string normalizedMac = NormalizeMac(usbWifiMac);
            string normalizedName = NormalizeDeviceName(usbDeviceName);
            string netKey = usbmuxNetworkIps != null && usbmuxNetworkIps.Count > 0
                ? String.Join(",", usbmuxNetworkIps)
                : "";
            string key = normalizedMac + "|" + normalizedName + "|" + netKey;

            if (!autoStart)
            {
                lock (gate)
                {
                    if (cachedStatus != null &&
                        String.Equals(lastProbeKey, key, StringComparison.Ordinal) &&
                        (DateTime.UtcNow - lastProbeUtc).TotalMilliseconds < StatusCacheMs)
                    {
                        return CloneDictionary(cachedStatus);
                    }
                }
            }

            Dictionary<string, object> result = QueryOrStartCore(normalizedMac, normalizedName, autoStart, usbmuxNetworkIps);
            lock (gate)
            {
                lastProbeKey = key;
                lastProbeUtc = DateTime.UtcNow;
                cachedStatus = CloneDictionary(result);
            }
            return result;
        }

        internal void InvalidateCache()
        {
            lock (gate)
            {
                cachedStatus = null;
                lastProbeUtc = DateTime.MinValue;
            }
        }

        private Dictionary<string, object> QueryOrStartCore(string usbWifiMac, string usbDeviceName, bool autoStart,
            IList<string> usbmuxNetworkIps)
        {
            try
            {
                ConnectionProfile profile = ResolveUpstreamProfile();
                if (profile == null)
                {
                    return BuildError("未检测到可用上游网络连接，无法自动开启电脑热点", false);
                }

                TetheringCapability capability =
                    NetworkOperatorTetheringManager.GetTetheringCapabilityFromConnectionProfile(profile);
                if (capability != TetheringCapability.Enabled)
                {
                    return BuildError("当前系统或无线网卡不支持开启移动热点（" + capability + "）", false);
                }

                NetworkOperatorTetheringManager manager =
                    NetworkOperatorTetheringManager.CreateFromConnectionProfile(profile);
                NetworkOperatorTetheringAccessPointConfiguration config =
                    manager.GetCurrentAccessPointConfiguration();

                bool band24Supported = config.IsBandSupported(TetheringWiFiBand.TwoPointFourGigahertz);

                if (autoStart)
                {
                    bool isOn = manager.TetheringOperationalState == TetheringOperationalState.On;
                    bool needSwitchTo24 = band24Supported && config.Band != TetheringWiFiBand.TwoPointFourGigahertz;

                    // 已有设备连接在热点上时，不强制断开重启以免踢掉设备；空闲或未开启时切到 2.4GHz。
                    if (needSwitchTo24 && (!isOn || manager.ClientCount == 0))
                    {
                        if (isOn)
                        {
                            NetworkOperatorTetheringOperationResult stopRes = AwaitOperation(manager.StopTetheringAsync(), 15000);
                            if (stopRes.Status != TetheringOperationStatus.Success)
                                NativeLog.Write("hotspot stop before 2.4GHz switch status=" + stopRes.Status + " " + stopRes.AdditionalErrorMessage);
                            isOn = manager.TetheringOperationalState == TetheringOperationalState.On;
                        }
                        if (!isOn)
                        {
                            config.Band = TetheringWiFiBand.TwoPointFourGigahertz;
                            AwaitAction(manager.ConfigureAccessPointAsync(config), 15000);
                            NativeLog.Write("hotspot configured band=2.4GHz ssid=" + config.Ssid);
                        }
                    }

                    if (manager.TetheringOperationalState != TetheringOperationalState.On)
                    {
                        NetworkOperatorTetheringOperationResult startRes = AwaitOperation(manager.StartTetheringAsync(), 15000);
                        if (startRes.Status == TetheringOperationStatus.Success)
                        {
                            lock (gate) startedByIris = true;
                            NativeLog.Write("hotspot started ssid=" + config.Ssid + " band=" + config.Band);
                        }
                        else
                        {
                            string err = String.IsNullOrWhiteSpace(startRes.AdditionalErrorMessage)
                                ? startRes.Status.ToString()
                                : startRes.Status + " (" + startRes.AdditionalErrorMessage + ")";
                            NativeLog.Write("hotspot start failed: " + err);
                            return BuildError("自动开启电脑移动热点失败：" + err, true);
                        }
                    }
                }

                NetworkOperatorTetheringAccessPointConfiguration currentConfig =
                    manager.GetCurrentAccessPointConfiguration();
                bool active = manager.TetheringOperationalState == TetheringOperationalState.On;
                string ssid = currentConfig.Ssid ?? "";
                string passphrase = currentConfig.Passphrase ?? "";
                string bandLabel = FormatBand(currentConfig.Band);
                string wifiQr = BuildWifiQrPayload(ssid, passphrase);

                List<HotspotClientSnapshot> clients = ReadClients(manager);
                bool matched = false;
                string matchReason = active ? (clients.Count > 0 ? "unverified_client" : "not_connected") : "hotspot_off";
                string matchedIp = "";
                int matchedCount = 0;

                if (active && clients.Count > 0)
                {
                    // 1. 精确 MAC 匹配（关闭私有无线局域网地址时 100% 唯一对应当前 USB 设备）
                    if (usbWifiMac.Length > 0)
                    {
                        HotspotClientSnapshot macHit = clients.FirstOrDefault(item =>
                            String.Equals(item.NormalizedMac, usbWifiMac, StringComparison.Ordinal));
                        if (macHit != null)
                        {
                            matched = true;
                            matchReason = "mac";
                            matchedIp = macHit.Ipv4;
                            matchedCount = 1;
                        }
                    }

                    // 2. 非通用设备名精确匹配（排除空值与 "iPhone"/"iPad"/"未知" 等通用名）
                    if (!matched && usbDeviceName.Length > 0 && !IsGenericIosDeviceName(usbDeviceName))
                    {
                        HotspotClientSnapshot nameHit = clients.FirstOrDefault(item =>
                            item.NormalizedHostNames.Any(host =>
                                String.Equals(host, usbDeviceName, StringComparison.Ordinal)));
                        if (nameHit != null)
                        {
                            matched = true;
                            matchReason = "hostname";
                            matchedIp = nameHit.Ipv4;
                            matchedCount = 1;
                        }
                    }
                }

                // 3. Apple usbmuxd 无线网络 UDID 精确匹配（同热点或同局域网子网，即使开启私有随机 MAC 也可精确确认）
                if (!matched && usbmuxNetworkIps != null && usbmuxNetworkIps.Count > 0)
                {
                    string verifiedNetworkIp = FindSameSubnetIp(usbmuxNetworkIps, clients);
                    if (verifiedNetworkIp.Length > 0)
                    {
                        matched = true;
                        matchReason = "usbmux_network";
                        matchedIp = verifiedNetworkIp;
                        matchedCount = 1;
                    }
                }

                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "supported", true },
                    { "active", active },
                    { "ssid", ssid },
                    { "band", bandLabel },
                    { "wifi_qr", wifiQr },
                    { "client_count", clients.Count },
                    { "ios_client_count", matchedCount },
                    { "matched", matched },
                    { "match_reason", matchReason },
                    { "matched_ip", matchedIp },
                    { "message", "" },
                    { "error", "" }
                };
            }
            catch (Exception exception)
            {
                NativeLog.Write("windows hotspot probe failed: " + exception.Message);
                return BuildError("检测电脑移动热点失败：" + exception.Message, false);
            }
        }

        private static ConnectionProfile ResolveUpstreamProfile()
        {
            ConnectionProfile profile = NetworkInformation.GetInternetConnectionProfile();
            if (profile != null) return profile;
            IReadOnlyList<ConnectionProfile> all = NetworkInformation.GetConnectionProfiles();
            if (all == null) return null;
            foreach (ConnectionProfile candidate in all)
            {
                if (candidate == null) continue;
                NetworkConnectivityLevel level = candidate.GetNetworkConnectivityLevel();
                if (level != NetworkConnectivityLevel.None) return candidate;
            }
            return null;
        }

        private static List<HotspotClientSnapshot> ReadClients(NetworkOperatorTetheringManager manager)
        {
            List<HotspotClientSnapshot> list = new List<HotspotClientSnapshot>();
            IReadOnlyList<NetworkOperatorTetheringClient> rawClients = manager.GetTetheringClients();
            if (rawClients == null) return list;
            foreach (NetworkOperatorTetheringClient client in rawClients)
            {
                if (client == null) continue;
                HotspotClientSnapshot item = new HotspotClientSnapshot
                {
                    Mac = client.MacAddress ?? "",
                    NormalizedMac = NormalizeMac(client.MacAddress)
                };
                if (client.HostNames != null)
                {
                    foreach (HostName host in client.HostNames)
                    {
                        if (host == null) continue;
                        string display = (host.DisplayName ?? "").Trim();
                        if (display.Length == 0) continue;
                        if (host.Type == HostNameType.Ipv4 && item.Ipv4.Length == 0)
                        {
                            item.Ipv4 = display;
                        }
                        else if (host.Type == HostNameType.DomainName)
                        {
                            string norm = NormalizeDeviceName(display);
                            if (norm.Length > 0) item.NormalizedHostNames.Add(norm);
                        }
                    }
                }
                list.Add(item);
            }
            return list;
        }

        private static string FindSameSubnetIp(IList<string> candidateIps, List<HotspotClientSnapshot> hotspotClients)
        {
            foreach (string ip in candidateIps)
            {
                if (String.IsNullOrWhiteSpace(ip)) continue;
                if (hotspotClients != null && hotspotClients.Any(c => String.Equals(c.Ipv4, ip, StringComparison.Ordinal)))
                    return ip;
                if (IsInLocalSubnet(ip)) return ip;
            }
            return "";
        }

        private static bool IsInLocalSubnet(string ipText)
        {
            IPAddress target;
            if (!IPAddress.TryParse(ipText, out target) || target.AddressFamily != AddressFamily.InterNetwork)
                return false;
            byte[] targetBytes = target.GetAddressBytes();
            try
            {
                foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                        nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;
                    IPInterfaceProperties props = nic.GetIPProperties();
                    foreach (UnicastIPAddressInformation uni in props.UnicastAddresses)
                    {
                        if (uni.Address == null || uni.Address.AddressFamily != AddressFamily.InterNetwork || uni.IPv4Mask == null)
                            continue;
                        byte[] localBytes = uni.Address.GetAddressBytes();
                        byte[] maskBytes = uni.IPv4Mask.GetAddressBytes();
                        if (localBytes.Length != 4 || maskBytes.Length != 4) continue;
                        bool same = true;
                        for (int i = 0; i < 4; i++)
                        {
                            if ((localBytes[i] & maskBytes[i]) != (targetBytes[i] & maskBytes[i]))
                            {
                                same = false;
                                break;
                            }
                        }
                        if (same) return true;
                    }
                }
            }
            catch { }
            return false;
        }

        internal static string BuildWifiQrPayload(string ssid, string passphrase)
        {
            if (String.IsNullOrEmpty(ssid)) return "";
            string escapedSsid = EscapeWifiQrField(ssid);
            string escapedPass = EscapeWifiQrField(passphrase ?? "");
            string auth = String.IsNullOrEmpty(passphrase) ? "nopass" : "WPA";
            return "WIFI:T:" + auth + ";S:" + escapedSsid + ";P:" + escapedPass + ";;";
        }

        private static string EscapeWifiQrField(string value)
        {
            if (String.IsNullOrEmpty(value)) return "";
            StringBuilder sb = new StringBuilder(value.Length + 4);
            for (int i = 0; i < value.Length; i++)
            {
                char c = value[i];
                if (c == '\\' || c == ';' || c == ',' || c == ':' || c == '"') sb.Append('\\');
                sb.Append(c);
            }
            return sb.ToString();
        }

        internal static string NormalizeMac(string raw)
        {
            if (String.IsNullOrWhiteSpace(raw)) return "";
            StringBuilder sb = new StringBuilder(12);
            for (int i = 0; i < raw.Length; i++)
            {
                char c = raw[i];
                if ((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))
                    sb.Append(Char.ToLowerInvariant(c));
            }
            return sb.Length == 12 ? sb.ToString() : "";
        }

        internal static string NormalizeDeviceName(string raw)
        {
            if (String.IsNullOrWhiteSpace(raw)) return "";
            string trimmed = raw.Trim();
            if (trimmed.EndsWith(".local", StringComparison.OrdinalIgnoreCase))
                trimmed = trimmed.Substring(0, trimmed.Length - 6);
            StringBuilder sb = new StringBuilder(trimmed.Length);
            for (int i = 0; i < trimmed.Length; i++)
            {
                char c = trimmed[i];
                if (Char.IsLetterOrDigit(c)) sb.Append(Char.ToLowerInvariant(c));
            }
            return sb.ToString();
        }

        private static bool IsGenericIosDeviceName(string normalizedName)
        {
            return normalizedName == "iphone" || normalizedName == "ipad" || normalizedName == "unknown" || normalizedName == "未知";
        }

        private static string FormatBand(TetheringWiFiBand band)
        {
            if (band == TetheringWiFiBand.TwoPointFourGigahertz) return "2.4GHz";
            if (band == TetheringWiFiBand.FiveGigahertz) return "5GHz";
            return "Auto";
        }

        private static T AwaitOperation<T>(IAsyncOperation<T> operation, int timeoutMs)
        {
            using (ManualResetEventSlim done = new ManualResetEventSlim(false))
            {
                operation.Completed = delegate { try { done.Set(); } catch { } };
                if (operation.Status == AsyncStatus.Started && !done.Wait(timeoutMs))
                    throw new TimeoutException("操作超时");
                if (operation.Status == AsyncStatus.Error)
                    throw operation.ErrorCode ?? new InvalidOperationException("WinRT 热点操作失败");
                return operation.GetResults();
            }
        }

        private static void AwaitAction(IAsyncAction action, int timeoutMs)
        {
            using (ManualResetEventSlim done = new ManualResetEventSlim(false))
            {
                action.Completed = delegate { try { done.Set(); } catch { } };
                if (action.Status == AsyncStatus.Started && !done.Wait(timeoutMs))
                    throw new TimeoutException("操作超时");
                if (action.Status == AsyncStatus.Error)
                    throw action.ErrorCode ?? new InvalidOperationException("WinRT 热点配置失败");
            }
        }

        private static Dictionary<string, object> BuildError(string error, bool supported)
        {
            return new Dictionary<string, object>
            {
                { "ok", false },
                { "supported", supported },
                { "active", false },
                { "ssid", "" },
                { "band", "" },
                { "wifi_qr", "" },
                { "client_count", 0 },
                { "ios_client_count", 0 },
                { "matched", false },
                { "match_reason", "error" },
                { "matched_ip", "" },
                { "message", error },
                { "error", error }
            };
        }

        private static Dictionary<string, object> CloneDictionary(Dictionary<string, object> source)
        {
            return source == null
                ? new Dictionary<string, object>()
                : new Dictionary<string, object>(source);
        }

        private sealed class HotspotClientSnapshot
        {
            internal string Mac = "";
            internal string NormalizedMac = "";
            internal string Ipv4 = "";
            internal List<string> NormalizedHostNames = new List<string>();
        }
    }
}
