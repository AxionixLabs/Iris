using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

namespace Iris.Native
{
    /// <summary>
    /// 轻量级纯 C# 5 Apple File Conduit (AFC) 客户端，复用 lockdownd 启动的
    /// com.apple.crashreportcopymobile 与 com.apple.mobile.house_arrest 会话读取设备崩溃报告与应用沙盒日志。
    /// </summary>
    internal sealed class IosAfcClient : IDisposable
    {
        private static readonly byte[] AfcMagic = Encoding.ASCII.GetBytes("CFA6LPAA");
        private const int HeaderSize = 40;
        private const ulong OpStatus = 0x00000001;
        private const ulong OpData = 0x00000002;
        private const ulong OpReadDir = 0x00000003;
        private const ulong OpGetFileInfo = 0x0000000A;
        private const ulong OpFileRefOpen = 0x0000000D;
        private const ulong OpFileRefOpenResult = 0x0000000E;
        private const ulong OpFileRefRead = 0x0000000F;
        private const ulong OpFileRefClose = 0x00000014;
        private const ulong ModeReadOnly = 1;

        private readonly IosServiceConnection connection;
        private ulong packetNumber;

        internal IosAfcClient(IosServiceConnection connection)
        {
            if (connection == null) throw new ArgumentNullException("connection");
            this.connection = connection;
            this.connection.Client.ReceiveTimeout = 8000;
            this.connection.Client.SendTimeout = 8000;
        }

        internal List<string> ReadDirectory(string path)
        {
            byte[] payload = Encoding.UTF8.GetBytes((path ?? "/") + "\0");
            SendPacket(OpReadDir, payload, null);
            ulong op;
            byte[] headerPayload;
            byte[] dataPayload;
            ReceivePacket(out op, out headerPayload, out dataPayload);
            if (op == OpStatus) return new List<string>();
            if (op != OpData || dataPayload == null || dataPayload.Length == 0) return new List<string>();
            return SplitNullStrings(dataPayload);
        }

        internal Dictionary<string, string> GetFileInfo(string path)
        {
            Dictionary<string, string> info = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            byte[] payload = Encoding.UTF8.GetBytes((path ?? "/") + "\0");
            SendPacket(OpGetFileInfo, payload, null);
            ulong op;
            byte[] headerPayload;
            byte[] dataPayload;
            ReceivePacket(out op, out headerPayload, out dataPayload);
            if (op != OpData || dataPayload == null || dataPayload.Length == 0) return info;
            List<string> items = SplitNullStrings(dataPayload);
            for (int i = 0; i + 1 < items.Count; i += 2)
            {
                info[items[i]] = items[i + 1];
            }
            return info;
        }

        internal static bool IsDirectory(Dictionary<string, string> info)
        {
            string value;
            return info != null && info.TryGetValue("st_ifmt", out value) &&
                String.Equals(value, "S_IFDIR", StringComparison.OrdinalIgnoreCase);
        }

        internal static long FileSize(Dictionary<string, string> info)
        {
            string value;
            long size;
            if (info != null && info.TryGetValue("st_size", out value) &&
                Int64.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out size))
                return size;
            return 0;
        }

        internal static DateTime ModifiedTimeLocal(Dictionary<string, string> info)
        {
            string value;
            long nanos;
            if (info != null && info.TryGetValue("st_mtime", out value) &&
                Int64.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out nanos) && nanos > 0)
            {
                try
                {
                    DateTime epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
                    return epoch.AddTicks(nanos / 100L).ToLocalTime();
                }
                catch { }
            }
            return DateTime.MinValue;
        }

        internal byte[] ReadFileBytes(string path, int maxBytes)
        {
            int limit = Math.Max(1, maxBytes);
            byte[] pathBytes = Encoding.UTF8.GetBytes((path ?? "") + "\0");
            byte[] openPayload = new byte[8 + pathBytes.Length];
            WriteUInt64(openPayload, 0, ModeReadOnly);
            Buffer.BlockCopy(pathBytes, 0, openPayload, 8, pathBytes.Length);
            SendPacket(OpFileRefOpen, openPayload, null);

            ulong op;
            byte[] hp;
            byte[] dp;
            ReceivePacket(out op, out hp, out dp);
            if (op != OpFileRefOpenResult || hp == null || hp.Length < 8) return new byte[0];
            ulong handle = ReadUInt64(hp, 0);
            if (handle == 0) return new byte[0];

            try
            {
                using (MemoryStream ms = new MemoryStream())
                {
                    byte[] req = new byte[16];
                    WriteUInt64(req, 0, handle);
                    while (ms.Length < limit)
                    {
                        int chunk = (int)Math.Min(65536, limit - ms.Length);
                        WriteUInt64(req, 8, (ulong)chunk);
                        SendPacket(OpFileRefRead, req, null);
                        ReceivePacket(out op, out hp, out dp);
                        if (op != OpData || dp == null || dp.Length == 0) break;
                        ms.Write(dp, 0, dp.Length);
                        if (dp.Length < chunk) break;
                    }
                    return ms.ToArray();
                }
            }
            finally
            {
                try
                {
                    byte[] closeReq = new byte[8];
                    WriteUInt64(closeReq, 0, handle);
                    SendPacket(OpFileRefClose, closeReq, null);
                    ReceivePacket(out op, out hp, out dp);
                }
                catch { }
            }
        }

        internal string ReadFileTailUtf8(string path, long totalSize, int maxTailBytes)
        {
            // 若文件小于 maxTailBytes 直接全文读取；否则顺序读并保留末尾 maxTailBytes（上限 4MB 以免阻塞）
            int readCap = (int)Math.Min(Math.Max(totalSize, maxTailBytes), 4 * 1024 * 1024);
            byte[] raw = ReadFileBytes(path, readCap);
            if (raw.Length == 0) return "";
            if (raw.Length <= maxTailBytes) return Encoding.UTF8.GetString(raw);
            int offset = raw.Length - maxTailBytes;
            while (offset < raw.Length && (raw[offset] & 0xC0) == 0x80) offset++;
            return Encoding.UTF8.GetString(raw, offset, raw.Length - offset);
        }

        private void SendPacket(ulong operation, byte[] headerPayload, byte[] dataPayload)
        {
            int hpLen = headerPayload == null ? 0 : headerPayload.Length;
            int dpLen = dataPayload == null ? 0 : dataPayload.Length;
            ulong thisLen = (ulong)(HeaderSize + hpLen);
            ulong entireLen = thisLen + (ulong)dpLen;
            byte[] header = new byte[HeaderSize];
            Buffer.BlockCopy(AfcMagic, 0, header, 0, 8);
            WriteUInt64(header, 8, entireLen);
            WriteUInt64(header, 16, thisLen);
            WriteUInt64(header, 24, ++packetNumber);
            WriteUInt64(header, 32, operation);

            connection.Stream.Write(header, 0, HeaderSize);
            if (hpLen > 0) connection.Stream.Write(headerPayload, 0, hpLen);
            if (dpLen > 0) connection.Stream.Write(dataPayload, 0, dpLen);
            connection.Stream.Flush();
        }

        private void ReceivePacket(out ulong operation, out byte[] headerPayload, out byte[] dataPayload)
        {
            byte[] header = IosUsbmuxClient.ReadExact(connection.Stream, HeaderSize);
            for (int i = 0; i < 8; i++)
            {
                if (header[i] != AfcMagic[i])
                    throw new InvalidDataException("AFC 协议魔数不匹配");
            }
            ulong entireLen = ReadUInt64(header, 8);
            ulong thisLen = ReadUInt64(header, 16);
            operation = ReadUInt64(header, 32);
            if (thisLen < HeaderSize || entireLen < thisLen || entireLen > 16 * 1024 * 1024)
                throw new InvalidDataException("AFC 报文长度异常");
            int hpLen = (int)(thisLen - HeaderSize);
            int dpLen = (int)(entireLen - thisLen);
            headerPayload = hpLen > 0 ? IosUsbmuxClient.ReadExact(connection.Stream, hpLen) : new byte[0];
            dataPayload = dpLen > 0 ? IosUsbmuxClient.ReadExact(connection.Stream, dpLen) : new byte[0];
        }

        private static List<string> SplitNullStrings(byte[] data)
        {
            List<string> list = new List<string>();
            int start = 0;
            for (int i = 0; i < data.Length; i++)
            {
                if (data[i] == 0)
                {
                    if (i > start) list.Add(Encoding.UTF8.GetString(data, start, i - start));
                    start = i + 1;
                }
            }
            if (start < data.Length) list.Add(Encoding.UTF8.GetString(data, start, data.Length - start));
            return list;
        }

        private static void WriteUInt64(byte[] buf, int offset, ulong value)
        {
            for (int i = 0; i < 8; i++) buf[offset + i] = (byte)((value >> (i * 8)) & 0xFF);
        }

        private static ulong ReadUInt64(byte[] buf, int offset)
        {
            ulong value = 0;
            for (int i = 0; i < 8; i++) value |= ((ulong)buf[offset + i]) << (i * 8);
            return value;
        }

        public void Dispose()
        {
            try { connection.Dispose(); } catch { }
        }
    }
}
