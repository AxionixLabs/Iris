using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace Iris.AirPlay
{
    /// <summary>
    /// 轻量纯 C# mDNS (224.0.0.251:5353) 服务广播器，无需安装 Apple Bonjour 即可让局域网 iPhone 发现 AirPlay 镜像目标。
    /// </summary>
    internal sealed class MdnsResponder : IDisposable
    {
        private static readonly IPAddress MulticastAddr = IPAddress.Parse("224.0.0.251");
        private const int MdnsPort = 5353;
        private const ushort TypeA = 1;
        private const ushort TypePTR = 12;
        private const ushort TypeTXT = 16;
        private const ushort TypeSRV = 33;
        private const ushort TypeANY = 255;

        private readonly string displayName;
        private readonly string hostName;
        private readonly string deviceIdColon;
        private readonly string deviceIdCompact;
        private readonly string publicKeyHex;
        private readonly string piGuid;
        private readonly int airPlayPort;
        private readonly int raopPort;
        private readonly bool verbose;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly object socketGate = new object();
        private readonly List<KeyValuePair<UdpClient, IPAddress>> sockets = new List<KeyValuePair<UdpClient, IPAddress>>();
        private readonly HashSet<string> boundIps = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private readonly List<Thread> threads = new List<Thread>();
        private Thread announceThread;
        private bool disposed;

        private string AirPlayService { get { return "_airplay._tcp.local"; } }
        private string RaopService { get { return "_raop._tcp.local"; } }
        private string AirPlayInstance { get { return displayName + "._airplay._tcp.local"; } }
        private string RaopInstance { get { return deviceIdCompact + "@" + displayName + "._raop._tcp.local"; } }
        private string HostFqdn { get { return hostName + ".local"; } }

        internal MdnsResponder(string displayName, string deviceIdColon, string publicKeyHex, string piGuid, int airPlayPort, int raopPort, bool verbose = false)
        {
            this.displayName = SanitizeLabel(displayName, "Iris");
            this.hostName = SanitizeHost(Environment.MachineName);
            this.deviceIdColon = deviceIdColon;
            this.deviceIdCompact = deviceIdColon.Replace(":", "").ToUpperInvariant();
            this.publicKeyHex = publicKeyHex;
            this.piGuid = piGuid;
            this.airPlayPort = airPlayPort;
            this.raopPort = raopPort;
            this.verbose = verbose;
        }

        internal void Start()
        {
            BindMissingInterfaces();
            lock (socketGate)
            {
                if (sockets.Count == 0)
                {
                    List<IPAddress> lanIps = GetLocalIpv4Addresses();
                    // 兜底单 socket
                    UdpClient fallback = new UdpClient();
                    fallback.ExclusiveAddressUse = false;
                    fallback.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                    fallback.Client.Bind(new IPEndPoint(IPAddress.Any, MdnsPort));
                    fallback.JoinMulticastGroup(MulticastAddr);
                    fallback.Client.ReceiveTimeout = 1000;
                    IPAddress ip = lanIps.FirstOrDefault() ?? IPAddress.Loopback;
                    sockets.Add(new KeyValuePair<UdpClient, IPAddress>(fallback, ip));
                    Thread listener = new Thread(delegate() { ListenLoop(fallback, ip); }) { IsBackground = true };
                    threads.Add(listener);
                    listener.Start();
                }
            }

            announceThread = new Thread(AnnounceLoop)
            {
                IsBackground = true,
                Name = "Iris mDNS announcer"
            };
            announceThread.Start();
        }

        private void BindMissingInterfaces()
        {
            List<IPAddress> lanIps = GetLocalIpv4Addresses();
            foreach (IPAddress ip in lanIps)
            {
                string key = ip.ToString();
                lock (socketGate)
                {
                    if (disposed || boundIps.Contains(key)) continue;
                }
                try
                {
                    UdpClient client = new UdpClient();
                    client.ExclusiveAddressUse = false;
                    client.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                    client.Client.Bind(new IPEndPoint(IPAddress.Any, MdnsPort));
                    client.Client.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.AddMembership, new MulticastOption(MulticastAddr, ip));
                    client.Client.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastInterface, ip.GetAddressBytes());
                    client.Client.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastTimeToLive, 255);
                    client.Client.ReceiveTimeout = 1000;

                    IPAddress localIp = ip;
                    UdpClient bound = client;
                    Thread listener = new Thread(delegate() { ListenLoop(bound, localIp); })
                    {
                        IsBackground = true,
                        Name = "Iris mDNS " + localIp
                    };
                    lock (socketGate)
                    {
                        if (disposed) { try { client.Close(); } catch { } return; }
                        boundIps.Add(key);
                        sockets.Add(new KeyValuePair<UdpClient, IPAddress>(client, ip));
                        threads.Add(listener);
                    }
                    listener.Start();
                    if (verbose) Console.WriteLine("[mdns] bound ip=" + ip + " name=" + displayName);
                }
                catch (Exception ex)
                {
                    if (verbose) Console.WriteLine("[mdns] bind failed ip=" + ip + " err=" + ex.Message);
                }
            }
        }

        internal void AnnounceNow()
        {
            if (disposed || stopEvent.WaitOne(0)) return;
            try
            {
                BindMissingInterfaces();
                BroadcastAll(120);
            }
            catch { }
        }

        private void AnnounceLoop()
        {
            // 启动初期连续广播 3 次，随后每 10 秒续播并检测新增局域网/热点网卡
            int[] intervals = new int[] { 100, 1000, 2000 };
            for (int i = 0; i < intervals.Length && !stopEvent.WaitOne(intervals[i]); i++)
                BroadcastAll(120);
            while (!stopEvent.WaitOne(10000))
            {
                BindMissingInterfaces();
                BroadcastAll(120);
            }
        }

        private void BroadcastAll(uint ttl)
        {
            IPEndPoint dest = new IPEndPoint(MulticastAddr, MdnsPort);
            List<KeyValuePair<UdpClient, IPAddress>> snapshot;
            lock (socketGate) snapshot = new List<KeyValuePair<UdpClient, IPAddress>>(sockets);
            foreach (KeyValuePair<UdpClient, IPAddress> pair in snapshot)
            {
                try
                {
                    byte[] packet = BuildAnnouncementPacket(new List<IPAddress> { pair.Value }, ttl);
                    pair.Key.Send(packet, packet.Length, dest);
                }
                catch { }
            }
        }

        private void ListenLoop(UdpClient client, IPAddress localIp)
        {
            IPEndPoint remote = new IPEndPoint(IPAddress.Any, 0);
            IPEndPoint multicast = new IPEndPoint(MulticastAddr, MdnsPort);
            while (!stopEvent.WaitOne(0))
            {
                byte[] data;
                try { data = client.Receive(ref remote); }
                catch (SocketException ex)
                {
                    if (ex.SocketErrorCode == SocketError.TimedOut) continue;
                    if (stopEvent.WaitOne(0)) break;
                    Thread.Sleep(200);
                    continue;
                }
                catch { if (stopEvent.WaitOne(0)) break; continue; }

                if (data == null || data.Length < 12) continue;
                ushort flags = ReadUInt16BE(data, 2);
                if ((flags & 0x8000) != 0) continue; // 忽略响应包，只响应查询包
                ushort qdCount = ReadUInt16BE(data, 4);
                if (qdCount == 0) continue;

                bool relevant = false;
                bool unicastRequested = false;
                int pos = 12;
                for (int q = 0; q < qdCount && pos < data.Length; q++)
                {
                    string qName = ReadDnsName(data, ref pos);
                    if (pos + 4 > data.Length) break;
                    ushort qClass = ReadUInt16BE(data, pos + 2);
                    pos += 4; // qtype + qclass
                    if (IsRelevantQuery(qName))
                    {
                        relevant = true;
                        if ((qClass & 0x8000) != 0) unicastRequested = true;
                    }
                }

                if (relevant)
                {
                    if (verbose) Console.WriteLine("[mdns] query from " + remote + " on " + localIp + " qu=" + unicastRequested + " -> reply");
                    byte[] response = BuildAnnouncementPacket(new List<IPAddress> { localIp }, 120);
                    try { client.Send(response, response.Length, multicast); } catch { }
                    if (unicastRequested || remote.Port != MdnsPort)
                    {
                        try { client.Send(response, response.Length, remote); } catch { }
                    }
                }
            }
        }

        private bool IsRelevantQuery(string qName)
        {
            if (String.IsNullOrEmpty(qName)) return false;
            return String.Equals(qName, "_services._dns-sd._udp.local", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(qName, AirPlayService, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(qName, RaopService, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(qName, AirPlayInstance, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(qName, RaopInstance, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(qName, HostFqdn, StringComparison.OrdinalIgnoreCase);
        }

        private byte[] BuildAnnouncementPacket(List<IPAddress> ips, uint ttl)
        {
            List<byte[]> records = new List<byte[]>();
            records.Add(MakePtrRecord("_services._dns-sd._udp.local", AirPlayService, ttl));
            records.Add(MakePtrRecord("_services._dns-sd._udp.local", RaopService, ttl));
            records.Add(MakePtrRecord(AirPlayService, AirPlayInstance, ttl));
            records.Add(MakePtrRecord(RaopService, RaopInstance, ttl));
            records.Add(MakeSrvRecord(AirPlayInstance, (ushort)airPlayPort, HostFqdn, ttl));
            records.Add(MakeSrvRecord(RaopInstance, (ushort)raopPort, HostFqdn, ttl));
            records.Add(MakeTxtRecord(AirPlayInstance, new[]
            {
                "deviceid=" + deviceIdColon,
                "features=0x5A7FFFF7,0x1E",
                "flags=0x4",
                "model=AppleTV5,3",
                "pk=" + publicKeyHex,
                "pi=" + piGuid,
                "srcvers=220.68",
                "vv=2"
            }, ttl));
            records.Add(MakeTxtRecord(RaopInstance, new[]
            {
                "ch=2",
                "cn=2,3",
                "et=0,3,5",
                "md=0,1,2",
                "sr=44100",
                "ss=16",
                "da=true",
                "sv=false",
                "ft=0x5A7FFFF7,0x1E",
                "am=AppleTV5,3",
                "pk=" + publicKeyHex,
                "sf=0x4",
                "tp=UDP",
                "vn=65537",
                "vs=220.68",
                "vv=2"
            }, ttl));
            foreach (IPAddress ip in ips)
                records.Add(MakeARecord(HostFqdn, ip, ttl));

            MemoryStream ms = new MemoryStream();
            WriteUInt16BE(ms, 0);          // Transaction ID
            WriteUInt16BE(ms, 0x8400);     // Response + Authoritative
            WriteUInt16BE(ms, 0);          // Questions
            WriteUInt16BE(ms, (ushort)records.Count); // Answers
            WriteUInt16BE(ms, 0);          // Authority
            WriteUInt16BE(ms, 0);          // Additional
            foreach (byte[] rec in records) ms.Write(rec, 0, rec.Length);
            return ms.ToArray();
        }

        private static byte[] MakePtrRecord(string name, string target, uint ttl)
        {
            MemoryStream rdata = new MemoryStream();
            WriteDnsName(rdata, target);
            return MakeRecord(name, TypePTR, 0x0001, ttl, rdata.ToArray());
        }

        private static byte[] MakeSrvRecord(string name, ushort port, string target, uint ttl)
        {
            MemoryStream rdata = new MemoryStream();
            WriteUInt16BE(rdata, 0); // priority
            WriteUInt16BE(rdata, 0); // weight
            WriteUInt16BE(rdata, port);
            WriteDnsName(rdata, target);
            return MakeRecord(name, TypeSRV, 0x8001, ttl, rdata.ToArray());
        }

        private static byte[] MakeTxtRecord(string name, string[] entries, uint ttl)
        {
            MemoryStream rdata = new MemoryStream();
            foreach (string entry in entries)
            {
                byte[] b = Encoding.UTF8.GetBytes(entry);
                if (b.Length > 255) continue;
                rdata.WriteByte((byte)b.Length);
                rdata.Write(b, 0, b.Length);
            }
            return MakeRecord(name, TypeTXT, 0x8001, ttl, rdata.ToArray());
        }

        private static byte[] MakeARecord(string name, IPAddress ip, uint ttl)
        {
            return MakeRecord(name, TypeA, 0x8001, ttl, ip.GetAddressBytes());
        }

        private static byte[] MakeRecord(string name, ushort type, ushort cls, uint ttl, byte[] rdata)
        {
            MemoryStream ms = new MemoryStream();
            WriteDnsName(ms, name);
            WriteUInt16BE(ms, type);
            WriteUInt16BE(ms, cls);
            WriteUInt32BE(ms, ttl);
            WriteUInt16BE(ms, (ushort)rdata.Length);
            ms.Write(rdata, 0, rdata.Length);
            return ms.ToArray();
        }

        private static void WriteDnsName(Stream s, string name)
        {
            string[] labels = name.Split(new char[] { '.' }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string label in labels)
            {
                byte[] b = Encoding.UTF8.GetBytes(label);
                int len = Math.Min(63, b.Length);
                s.WriteByte((byte)len);
                s.Write(b, 0, len);
            }
            s.WriteByte(0);
        }

        private static string ReadDnsName(byte[] data, ref int pos)
        {
            List<string> labels = new List<string>();
            int cursor = pos;
            bool jumped = false;
            int guard = 0;
            while (cursor < data.Length && guard++ < 64)
            {
                byte len = data[cursor];
                if (len == 0)
                {
                    if (!jumped) pos = cursor + 1;
                    break;
                }
                if ((len & 0xC0) == 0xC0)
                {
                    if (cursor + 1 >= data.Length) break;
                    int ptr = ((len & 0x3F) << 8) | data[cursor + 1];
                    if (!jumped) { pos = cursor + 2; jumped = true; }
                    cursor = ptr;
                    continue;
                }
                cursor++;
                if (cursor + len > data.Length) break;
                labels.Add(Encoding.UTF8.GetString(data, cursor, len));
                cursor += len;
                if (!jumped) pos = cursor;
            }
            return String.Join(".", labels.ToArray());
        }

        private static ushort ReadUInt16BE(byte[] b, int o) { return (ushort)((b[o] << 8) | b[o + 1]); }
        private static void WriteUInt16BE(Stream s, ushort v) { s.WriteByte((byte)(v >> 8)); s.WriteByte((byte)(v & 0xFF)); }
        private static void WriteUInt32BE(Stream s, uint v) { s.WriteByte((byte)(v >> 24)); s.WriteByte((byte)((v >> 16) & 0xFF)); s.WriteByte((byte)((v >> 8) & 0xFF)); s.WriteByte((byte)(v & 0xFF)); }

        internal static List<IPAddress> GetLocalIpv4Addresses()
        {
            List<IPAddress> result = new List<IPAddress>();
            try
            {
                foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                        nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;
                    string desc = (nic.Description ?? "").ToLowerInvariant();
                    // 保留 Windows 移动热点 (Wi-Fi Direct Virtual Adapter)，仅排除虚拟机/隧道网卡
                    bool isWifiDirect = desc.Contains("wi-fi direct");
                    if (!isWifiDirect && (desc.Contains("virtual") || desc.Contains("vmware") || desc.Contains("hyper-v") || desc.Contains("wintun") || desc.Contains("wsl"))) continue;
                    foreach (UnicastIPAddressInformation addr in nic.GetIPProperties().UnicastAddresses)
                    {
                        if (addr.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(addr.Address))
                            result.Add(addr.Address);
                    }
                }
            }
            catch { }
            if (result.Count == 0)
            {
                try
                {
                    foreach (IPAddress addr in Dns.GetHostAddresses(Dns.GetHostName()))
                        if (addr.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(addr))
                            result.Add(addr);
                }
                catch { }
            }
            return result;
        }

        private static string SanitizeLabel(string value, string fallback)
        {
            string s = (value ?? "").Replace(".", " ").Trim();
            return s.Length > 0 ? s : fallback;
        }

        private static string SanitizeHost(string value)
        {
            StringBuilder sb = new StringBuilder();
            foreach (char c in (value ?? "IrisHost"))
            {
                if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-')
                    sb.Append(c);
            }
            return sb.Length > 0 ? sb.ToString() : "IrisHost";
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            stopEvent.Set();
            try { BroadcastAll(0); } catch { }
            List<KeyValuePair<UdpClient, IPAddress>> snapshotSockets;
            List<Thread> snapshotThreads;
            lock (socketGate)
            {
                snapshotSockets = new List<KeyValuePair<UdpClient, IPAddress>>(sockets);
                snapshotThreads = new List<Thread>(threads);
            }
            foreach (KeyValuePair<UdpClient, IPAddress> pair in snapshotSockets) { try { pair.Key.Close(); } catch { } }
            foreach (Thread t in snapshotThreads) { try { t.Join(500); } catch { } }
            try { if (announceThread != null) announceThread.Join(500); } catch { }
            try { stopEvent.Dispose(); } catch { }
        }
    }
}
