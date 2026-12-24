using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using System.ServiceProcess;
using System.Threading;

namespace Iris.Native
{
    internal sealed class IosUsbmuxDevice
    {
        internal int DeviceId;
        internal string Udid = "";
        internal int ProductId;
    }

    internal sealed class IosPairRecord
    {
        internal string HostId = "";
        internal string SystemBuid = "";
        internal byte[] HostCertificate;
        internal byte[] HostPrivateKey;
    }

    /// <summary>
    /// 通过本机 TCP 127.0.0.1:27015 与苹果官方 Apple Mobile Device Service (usbmuxd) 通信。
    /// </summary>
    internal static class IosUsbmuxClient
    {
        internal const string Host = "127.0.0.1";
        internal const int Port = 27015;
        internal const string ServiceName = "Apple Mobile Device Service";
        private const uint ProtocolPlist = 1;
        private const uint MessagePlist = 8;
        private const int HeaderSize = 16;
        private const int MaxPacketBytes = 16 * 1024 * 1024;
        private static int tagSequence;

        internal static bool IsServiceAvailable(out string detail, out string error)
        {
            string serviceStatus = "";
            bool serviceMissing = false;
            try
            {
                using (ServiceController controller = new ServiceController(ServiceName))
                {
                    serviceStatus = controller.Status.ToString();
                }
            }
            catch (InvalidOperationException)
            {
                serviceMissing = true;
            }
            catch (Exception)
            {
                serviceStatus = "unknown";
            }

            if (CanConnectTcp(400))
            {
                detail = ServiceName + " (" + Host + ":" + Port + ")";
                error = "";
                return true;
            }

            detail = "";
            if (serviceMissing)
                error = "未检测到 Apple USB 驱动服务，请安装 Apple 设备（Apple Devices）或 iTunes";
            else if (String.Equals(serviceStatus, "Stopped", StringComparison.OrdinalIgnoreCase))
                error = "Apple Mobile Device Service 已停止，请在 Windows 服务中启动";
            else
                error = "无法连接到 Apple Mobile Device Service (" + Host + ":" + Port + ")";
            return false;
        }

        private static bool CanConnectTcp(int timeoutMs)
        {
            TcpClient client = new TcpClient();
            try
            {
                IAsyncResult pending = client.BeginConnect(Host, Port, null, null);
                if (!pending.AsyncWaitHandle.WaitOne(timeoutMs)) return false;
                client.EndConnect(pending);
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private static TcpClient OpenSocket(int timeoutMs)
        {
            TcpClient client = new TcpClient();
            try
            {
                client.NoDelay = true;
                client.ReceiveTimeout = timeoutMs;
                client.SendTimeout = timeoutMs;
                IAsyncResult pending = client.BeginConnect(Host, Port, null, null);
                if (!pending.AsyncWaitHandle.WaitOne(Math.Min(timeoutMs, 2000)))
                    throw new System.TimeoutException("连接 Apple Mobile Device Service 超时");
                client.EndConnect(pending);
                return client;
            }
            catch
            {
                try { client.Close(); } catch { }
                throw;
            }
        }

        private static int NextTag()
        {
            return Interlocked.Increment(ref tagSequence);
        }

        private static void WritePlistPacket(Stream stream, Dictionary<string, object> payload, int tag)
        {
            byte[] body = IosPlistCodec.EncodeXml(payload);
            int totalLength = HeaderSize + body.Length;
            byte[] header = new byte[HeaderSize];
            WriteUInt32LE(header, 0, (uint)totalLength);
            WriteUInt32LE(header, 4, ProtocolPlist);
            WriteUInt32LE(header, 8, MessagePlist);
            WriteUInt32LE(header, 12, (uint)tag);
            stream.Write(header, 0, HeaderSize);
            stream.Write(body, 0, body.Length);
            stream.Flush();
        }

        private static Dictionary<string, object> ReadPlistPacket(Stream stream)
        {
            byte[] header = ReadExact(stream, HeaderSize);
            uint totalLength = ReadUInt32LE(header, 0);
            if (totalLength < HeaderSize || totalLength > MaxPacketBytes)
                throw new InvalidDataException("usbmux 报文长度异常：" + totalLength);
            int bodyLength = (int)totalLength - HeaderSize;
            if (bodyLength == 0) return new Dictionary<string, object>();
            byte[] body = ReadExact(stream, bodyLength);
            return IosPlistCodec.Dict(IosPlistCodec.Decode(body)) ?? new Dictionary<string, object>();
        }

        internal static List<IosUsbmuxDevice> ListDevices(int timeoutMs = 3000)
        {
            List<IosUsbmuxDevice> result = new List<IosUsbmuxDevice>();
            using (TcpClient client = OpenSocket(timeoutMs))
            {
                NetworkStream stream = client.GetStream();
                Dictionary<string, object> request = new Dictionary<string, object>
                {
                    { "MessageType", "ListDevices" },
                    { "ClientVersionString", "Iris" },
                    { "ProgName", "Iris" },
                    { "kLibUSBMuxVersion", 3 }
                };
                WritePlistPacket(stream, request, NextTag());
                Dictionary<string, object> response = ReadPlistPacket(stream);
                object rawList;
                if (!response.TryGetValue("DeviceList", out rawList)) return result;
                IEnumerable list = rawList as IEnumerable;
                if (list == null) return result;
                foreach (object item in list)
                {
                    Dictionary<string, object> entry = IosPlistCodec.Dict(item);
                    if (entry == null) continue;
                    object rawProps;
                    Dictionary<string, object> props = entry.TryGetValue("Properties", out rawProps)
                        ? IosPlistCodec.Dict(rawProps)
                        : null;
                    if (props == null) continue;
                    string connectionType = IosPlistCodec.Str(props, "ConnectionType");
                    if (!String.Equals(connectionType, "USB", StringComparison.OrdinalIgnoreCase)) continue;
                    string udid = IosPlistCodec.Str(props, "SerialNumber").Trim();
                    int deviceId = (int)IosPlistCodec.Long(entry, "DeviceID");
                    if (deviceId == 0) deviceId = (int)IosPlistCodec.Long(props, "DeviceID");
                    if (udid.Length == 0 || deviceId <= 0) continue;
                    result.Add(new IosUsbmuxDevice
                    {
                        DeviceId = deviceId,
                        Udid = udid,
                        ProductId = (int)IosPlistCodec.Long(props, "ProductID")
                    });
                }
            }
            return result;
        }

        /// <summary>查询 Apple Mobile Device Service 当前在局域网/热点中发现的指定 UDID 设备的 IPv4 地址。</summary>
        internal static List<string> ListNetworkDeviceIpv4s(string targetUdid, int timeoutMs = 1500)
        {
            List<string> result = new List<string>();
            if (String.IsNullOrWhiteSpace(targetUdid)) return result;
            string expected = targetUdid.Trim();
            try
            {
                using (TcpClient client = OpenSocket(timeoutMs))
                {
                    NetworkStream stream = client.GetStream();
                    Dictionary<string, object> request = new Dictionary<string, object>
                    {
                        { "MessageType", "ListDevices" },
                        { "ClientVersionString", "Iris" },
                        { "ProgName", "Iris" },
                        { "kLibUSBMuxVersion", 3 }
                    };
                    WritePlistPacket(stream, request, NextTag());
                    Dictionary<string, object> response = ReadPlistPacket(stream);
                    object rawList;
                    if (!response.TryGetValue("DeviceList", out rawList)) return result;
                    IEnumerable list = rawList as IEnumerable;
                    if (list == null) return result;
                    foreach (object item in list)
                    {
                        Dictionary<string, object> entry = IosPlistCodec.Dict(item);
                        if (entry == null) continue;
                        object rawProps;
                        Dictionary<string, object> props = entry.TryGetValue("Properties", out rawProps)
                            ? IosPlistCodec.Dict(rawProps)
                            : null;
                        if (props == null) continue;
                        string connectionType = IosPlistCodec.Str(props, "ConnectionType");
                        if (!String.Equals(connectionType, "Network", StringComparison.OrdinalIgnoreCase)) continue;
                        string udid = IosPlistCodec.Str(props, "SerialNumber").Trim();
                        if (!String.Equals(udid, expected, StringComparison.OrdinalIgnoreCase)) continue;
                        byte[] rawAddr = IosPlistCodec.Bytes(props, "NetworkAddress");
                        string ip = ParseSockAddrIpv4(rawAddr);
                        if (ip.Length > 0 && !result.Contains(ip)) result.Add(ip);
                    }
                }
            }
            catch
            {
                // 无线网络枚举失败时不阻塞主流程
            }
            return result;
        }

        private static string ParseSockAddrIpv4(byte[] raw)
        {
            if (raw == null || raw.Length < 8) return "";
            // Windows sockaddr_in: [family_lo=2, family_hi=0, port_hi, port_lo, ip0..ip3]
            // macOS/BSD sockaddr_in: [len, family=2, port_hi, port_lo, ip0..ip3]
            bool isWinIpv4 = raw[0] == 2 && raw[1] == 0;
            bool isBsdIpv4 = raw[1] == 2;
            if (!isWinIpv4 && !isBsdIpv4) return "";
            if (raw[4] == 0 && raw[5] == 0 && raw[6] == 0 && raw[7] == 0) return "";
            return raw[4] + "." + raw[5] + "." + raw[6] + "." + raw[7];
        }

        internal static TcpClient Connect(int deviceId, int devicePort, int timeoutMs = 5000)
        {
            TcpClient client = OpenSocket(timeoutMs);
            try
            {
                NetworkStream stream = client.GetStream();
                int networkPort = ((devicePort & 0xFF) << 8) | ((devicePort >> 8) & 0xFF);
                Dictionary<string, object> request = new Dictionary<string, object>
                {
                    { "MessageType", "Connect" },
                    { "DeviceID", deviceId },
                    { "PortNumber", networkPort },
                    { "ClientVersionString", "Iris" },
                    { "ProgName", "Iris" }
                };
                WritePlistPacket(stream, request, NextTag());
                Dictionary<string, object> response = ReadPlistPacket(stream);
                string messageType = IosPlistCodec.Str(response, "MessageType");
                long number = IosPlistCodec.Long(response, "Number");
                if (!String.Equals(messageType, "Result", StringComparison.OrdinalIgnoreCase) || number != 0)
                    throw new IOException("usbmux 连接设备端口 " + devicePort + " 失败，错误码 " + number);
                return client;
            }
            catch
            {
                try { client.Close(); } catch { }
                throw;
            }
        }

        internal static IosPairRecord ReadPairRecord(string udid, int timeoutMs = 3000)
        {
            if (String.IsNullOrWhiteSpace(udid)) return null;
            using (TcpClient client = OpenSocket(timeoutMs))
            {
                NetworkStream stream = client.GetStream();
                Dictionary<string, object> request = new Dictionary<string, object>
                {
                    { "MessageType", "ReadPairRecord" },
                    { "PairRecordID", udid.Trim() },
                    { "ClientVersionString", "Iris" },
                    { "ProgName", "Iris" }
                };
                WritePlistPacket(stream, request, NextTag());
                Dictionary<string, object> response = ReadPlistPacket(stream);
                byte[] rawRecord = IosPlistCodec.Bytes(response, "PairRecordData");
                if (rawRecord == null || rawRecord.Length == 0) return null;
                Dictionary<string, object> record = IosPlistCodec.Dict(IosPlistCodec.Decode(rawRecord));
                if (record == null) return null;
                string hostId = IosPlistCodec.Str(record, "HostID");
                string systemBuid = IosPlistCodec.Str(record, "SystemBUID");
                byte[] hostCert = IosPlistCodec.Bytes(record, "HostCertificate");
                byte[] hostKey = IosPlistCodec.Bytes(record, "HostPrivateKey");
                if (hostId.Length == 0 || hostCert == null || hostKey == null) return null;
                return new IosPairRecord
                {
                    HostId = hostId,
                    SystemBuid = systemBuid,
                    HostCertificate = hostCert,
                    HostPrivateKey = hostKey
                };
            }
        }

        internal static void RunListenLoop(ManualResetEvent stopEvent, Action onDevicesChanged)
        {
            using (TcpClient client = OpenSocket(3000))
            {
                client.ReceiveTimeout = 500;
                NetworkStream stream = client.GetStream();
                Dictionary<string, object> request = new Dictionary<string, object>
                {
                    { "MessageType", "Listen" },
                    { "ClientVersionString", "Iris" },
                    { "ProgName", "Iris" }
                };
                WritePlistPacket(stream, request, NextTag());
                client.ReceiveTimeout = 3000;
                Dictionary<string, object> ack = ReadPlistPacket(stream);
                if (!String.Equals(IosPlistCodec.Str(ack, "MessageType"), "Result", StringComparison.OrdinalIgnoreCase) ||
                    IosPlistCodec.Long(ack, "Number") != 0)
                {
                    throw new IOException("usbmux Listen 请求失败");
                }
                client.ReceiveTimeout = 500;
                while (!stopEvent.WaitOne(0))
                {
                    try
                    {
                        Dictionary<string, object> packet = ReadPlistPacket(stream);
                        string messageType = IosPlistCodec.Str(packet, "MessageType");
                        if (String.Equals(messageType, "Attached", StringComparison.OrdinalIgnoreCase) ||
                            String.Equals(messageType, "Detached", StringComparison.OrdinalIgnoreCase))
                        {
                            if (onDevicesChanged != null) onDevicesChanged();
                        }
                    }
                    catch (IOException exception)
                    {
                        SocketException sock = exception.InnerException as SocketException;
                        if (sock != null && sock.SocketErrorCode == SocketError.TimedOut)
                            continue;
                        throw;
                    }
                }
            }
        }

        internal static byte[] ReadExact(Stream stream, int count)
        {
            byte[] buffer = new byte[count];
            int offset = 0;
            while (offset < count)
            {
                int read = stream.Read(buffer, offset, count - offset);
                if (read <= 0) throw new EndOfStreamException("连接已关闭");
                offset += read;
            }
            return buffer;
        }

        private static uint ReadUInt32LE(byte[] buffer, int offset)
        {
            return (uint)(buffer[offset]
                | (buffer[offset + 1] << 8)
                | (buffer[offset + 2] << 16)
                | (buffer[offset + 3] << 24));
        }

        private static void WriteUInt32LE(byte[] buffer, int offset, uint value)
        {
            buffer[offset] = (byte)(value & 0xFF);
            buffer[offset + 1] = (byte)((value >> 8) & 0xFF);
            buffer[offset + 2] = (byte)((value >> 16) & 0xFF);
            buffer[offset + 3] = (byte)((value >> 24) & 0xFF);
        }
    }
}
