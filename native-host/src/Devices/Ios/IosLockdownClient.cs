using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;

namespace Iris.Native
{
    internal sealed class IosInstalledApp
    {
        internal string BundleId = "";
        internal string Name = "";
        internal string Version = "";
        internal string Executable = "";
        internal bool FileSharingEnabled;
    }

    internal sealed class IosServiceConnection : IDisposable
    {
        internal readonly TcpClient Client;
        internal readonly Stream Stream;

        internal IosServiceConnection(TcpClient client, Stream stream)
        {
            Client = client;
            Stream = stream;
        }

        public void Dispose()
        {
            try { if (Stream != null) Stream.Dispose(); } catch { }
            try { if (Client != null) Client.Close(); } catch { }
        }
    }

    /// <summary>
    /// 加载 Apple PairRecord 中的 PEM 证书与 RSA 私钥（兼容 PKCS#1 / PKCS#8），供 Schannel TLS 双向握手使用。
    /// </summary>
    internal sealed class IosClientCertificate : IDisposable
    {
        internal readonly X509Certificate2 Certificate;
        private readonly RSACryptoServiceProvider rsaProvider;
        private bool disposed;

        internal IosClientCertificate(byte[] pemCertificate, byte[] pemPrivateKey)
        {
            byte[] certDer = DecodePemBlock(pemCertificate);
            byte[] keyDer = DecodePemBlock(pemPrivateKey);
            RSAParameters parameters = ParseRsaPrivateKey(keyDer);
            CspParameters csp = new CspParameters
            {
                ProviderType = 24, // PROV_RSA_AES，支持 TLS 1.2 SHA-256 签名
                KeyContainerName = "IrisIos_" + Guid.NewGuid().ToString("N"),
                Flags = CspProviderFlags.NoPrompt
            };
            rsaProvider = new RSACryptoServiceProvider(csp);
            rsaProvider.PersistKeyInCsp = false;
            rsaProvider.ImportParameters(parameters);
            Certificate = new X509Certificate2(certDer);
            Certificate.PrivateKey = rsaProvider;
        }

        internal static byte[] DecodePemBlock(byte[] pemBytes)
        {
            string text = Encoding.ASCII.GetString(pemBytes ?? new byte[0]).Trim();
            int startHeader = text.IndexOf("-----BEGIN ", StringComparison.Ordinal);
            if (startHeader >= 0)
            {
                int headerEnd = text.IndexOf("-----", startHeader + 11, StringComparison.Ordinal);
                int footerStart = text.IndexOf("-----END ", headerEnd >= 0 ? headerEnd + 5 : 0, StringComparison.Ordinal);
                if (headerEnd >= 0 && footerStart > headerEnd)
                {
                    text = text.Substring(headerEnd + 5, footerStart - (headerEnd + 5));
                }
            }
            string base64 = text.Replace("\r", "").Replace("\n", "").Replace("\t", "").Replace(" ", "");
            return Convert.FromBase64String(base64);
        }

        internal static RSAParameters ParseRsaPrivateKey(byte[] der)
        {
            int pos = 0;
            ExpectTag(der, ref pos, 0x30); // SEQUENCE
            int seqLen = ReadDerLength(der, ref pos);
            int seqEnd = pos + seqLen;
            if (seqEnd > der.Length) throw new InvalidDataException("RSA 私钥 SEQUENCE 越界");

            byte[] version = ReadDerInteger(der, ref pos);
            if (version == null) throw new InvalidDataException("RSA 私钥缺少版本字段");

            if (pos < seqEnd && der[pos] == 0x30)
            {
                // PKCS#8: SEQUENCE { version, AlgorithmIdentifier, OCTET STRING(pkcs1) }
                SkipDerElement(der, ref pos);
                ExpectTag(der, ref pos, 0x04); // OCTET STRING
                int innerLen = ReadDerLength(der, ref pos);
                if (pos + innerLen > der.Length) throw new InvalidDataException("PKCS#8 内层私钥越界");
                byte[] pkcs1 = new byte[innerLen];
                Buffer.BlockCopy(der, pos, pkcs1, 0, innerLen);
                return ParsePkcs1(pkcs1);
            }

            // 已经读走了 version，从 n 继续解析 PKCS#1
            return ReadPkcs1Fields(der, ref pos);
        }

        private static RSAParameters ParsePkcs1(byte[] der)
        {
            int pos = 0;
            ExpectTag(der, ref pos, 0x30);
            ReadDerLength(der, ref pos);
            ReadDerInteger(der, ref pos); // version
            return ReadPkcs1Fields(der, ref pos);
        }

        private static RSAParameters ReadPkcs1Fields(byte[] der, ref int pos)
        {
            byte[] modulus = NormalizeUnsigned(ReadDerInteger(der, ref pos));
            byte[] exponent = NormalizeUnsigned(ReadDerInteger(der, ref pos));
            byte[] d = LeftPad(NormalizeUnsigned(ReadDerInteger(der, ref pos)), modulus.Length);
            int half = modulus.Length / 2;
            byte[] p = LeftPad(NormalizeUnsigned(ReadDerInteger(der, ref pos)), half);
            byte[] q = LeftPad(NormalizeUnsigned(ReadDerInteger(der, ref pos)), half);
            byte[] dp = LeftPad(NormalizeUnsigned(ReadDerInteger(der, ref pos)), half);
            byte[] dq = LeftPad(NormalizeUnsigned(ReadDerInteger(der, ref pos)), half);
            byte[] iq = LeftPad(NormalizeUnsigned(ReadDerInteger(der, ref pos)), half);
            return new RSAParameters
            {
                Modulus = modulus,
                Exponent = exponent,
                D = d,
                P = p,
                Q = q,
                DP = dp,
                DQ = dq,
                InverseQ = iq
            };
        }

        private static void ExpectTag(byte[] der, ref int pos, byte expected)
        {
            if (pos >= der.Length || der[pos] != expected)
                throw new InvalidDataException("ASN.1 DER 标签不匹配");
            pos++;
        }

        private static int ReadDerLength(byte[] der, ref int pos)
        {
            if (pos >= der.Length) throw new InvalidDataException("ASN.1 DER 长度越界");
            int first = der[pos++];
            if ((first & 0x80) == 0) return first;
            int count = first & 0x7F;
            if (count <= 0 || count > 4 || pos + count > der.Length)
                throw new InvalidDataException("ASN.1 DER 长度字段无效");
            int length = 0;
            for (int i = 0; i < count; i++) length = (length << 8) | der[pos++];
            return length;
        }

        private static byte[] ReadDerInteger(byte[] der, ref int pos)
        {
            ExpectTag(der, ref pos, 0x02);
            int length = ReadDerLength(der, ref pos);
            if (length < 0 || pos + length > der.Length)
                throw new InvalidDataException("ASN.1 DER 整数越界");
            byte[] bytes = new byte[length];
            Buffer.BlockCopy(der, pos, bytes, 0, length);
            pos += length;
            return bytes;
        }

        private static void SkipDerElement(byte[] der, ref int pos)
        {
            if (pos >= der.Length) throw new InvalidDataException("ASN.1 DER 越界");
            pos++; // tag
            int length = ReadDerLength(der, ref pos);
            pos += length;
            if (pos > der.Length) throw new InvalidDataException("ASN.1 DER 元素越界");
        }

        private static byte[] NormalizeUnsigned(byte[] value)
        {
            int offset = 0;
            while (offset < value.Length - 1 && value[offset] == 0) offset++;
            if (offset == 0) return value;
            byte[] trimmed = new byte[value.Length - offset];
            Buffer.BlockCopy(value, offset, trimmed, 0, trimmed.Length);
            return trimmed;
        }

        private static byte[] LeftPad(byte[] value, int targetLength)
        {
            if (value.Length >= targetLength) return value;
            byte[] padded = new byte[targetLength];
            Buffer.BlockCopy(value, 0, padded, targetLength - value.Length, value.Length);
            return padded;
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            try { if (Certificate != null) Certificate.Reset(); } catch { }
            try
            {
                if (rsaProvider != null)
                {
                    rsaProvider.PersistKeyInCsp = false;
                    rsaProvider.Clear();
                    rsaProvider.Dispose();
                }
            }
            catch { }
        }
    }

    /// <summary>
    /// iOS lockdownd / installation_proxy / syslog_relay 协议客户端。
    /// </summary>
    internal sealed class IosLockdownClient : IDisposable
    {
        private const int LockdownPort = 62078;
        private const int MaxMessageBytes = 16 * 1024 * 1024;
        private readonly int deviceId;
        private readonly TcpClient client;
        private Stream stream;
        private IosClientCertificate clientCert;
        private string sessionId = "";
        private bool disposed;

        private static readonly Dictionary<string, string> ModelMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { "iPhone11,2", "iPhone XS" }, { "iPhone11,4", "iPhone XS Max" }, { "iPhone11,6", "iPhone XS Max" }, { "iPhone11,8", "iPhone XR" },
            { "iPhone12,1", "iPhone 11" }, { "iPhone12,3", "iPhone 11 Pro" }, { "iPhone12,5", "iPhone 11 Pro Max" }, { "iPhone12,8", "iPhone SE (2nd)" },
            { "iPhone13,1", "iPhone 12 mini" }, { "iPhone13,2", "iPhone 12" }, { "iPhone13,3", "iPhone 12 Pro" }, { "iPhone13,4", "iPhone 12 Pro Max" },
            { "iPhone14,2", "iPhone 13 Pro" }, { "iPhone14,3", "iPhone 13 Pro Max" }, { "iPhone14,4", "iPhone 13 mini" }, { "iPhone14,5", "iPhone 13" },
            { "iPhone14,6", "iPhone SE (3rd)" }, { "iPhone14,7", "iPhone 14" }, { "iPhone14,8", "iPhone 14 Plus" },
            { "iPhone15,2", "iPhone 14 Pro" }, { "iPhone15,3", "iPhone 14 Pro Max" }, { "iPhone15,4", "iPhone 15" }, { "iPhone15,5", "iPhone 15 Plus" },
            { "iPhone16,1", "iPhone 15 Pro" }, { "iPhone16,2", "iPhone 15 Pro Max" },
            { "iPhone17,1", "iPhone 16 Pro" }, { "iPhone17,2", "iPhone 16 Pro Max" }, { "iPhone17,3", "iPhone 16" }, { "iPhone17,4", "iPhone 16 Plus" },
            { "iPhone17,5", "iPhone 16e" },
            { "iPhone18,1", "iPhone 17 Pro" }, { "iPhone18,2", "iPhone 17 Pro Max" }, { "iPhone18,3", "iPhone 17" }, { "iPhone18,4", "iPhone Air" }
        };

        private IosLockdownClient(int deviceId, TcpClient client)
        {
            this.deviceId = deviceId;
            this.client = client;
            this.stream = client.GetStream();
        }

        internal static IosLockdownClient Connect(int deviceId, string udid, out bool paired, out string pairError)
        {
            paired = false;
            pairError = "";
            TcpClient tcp = IosUsbmuxClient.Connect(deviceId, LockdownPort, 5000);
            IosLockdownClient lockdown = new IosLockdownClient(deviceId, tcp);
            try
            {
                IosPairRecord pair = IosUsbmuxClient.ReadPairRecord(udid);
                if (pair == null)
                {
                    pairError = "请在 iPhone 上解锁并点击「信任此电脑」";
                    return lockdown;
                }

                Dictionary<string, object> startSession = new Dictionary<string, object>
                {
                    { "Label", "Iris" },
                    { "ProtocolVersion", "2" },
                    { "Request", "StartSession" },
                    { "HostID", pair.HostId },
                    { "SystemBUID", pair.SystemBuid }
                };
                Dictionary<string, object> response = lockdown.SendAndReceive(startSession);
                string error = IosPlistCodec.Str(response, "Error");
                if (error.Length > 0)
                {
                    pairError = TranslateLockdownError(error);
                    return lockdown;
                }

                lockdown.sessionId = IosPlistCodec.Str(response, "SessionID");
                if (IosPlistCodec.Bool(response, "EnableSessionSSL"))
                {
                    lockdown.clientCert = new IosClientCertificate(pair.HostCertificate, pair.HostPrivateKey);
                    lockdown.stream = UpgradeToTls(lockdown.stream, lockdown.clientCert);
                }
                paired = true;
                return lockdown;
            }
            catch
            {
                lockdown.Dispose();
                throw;
            }
        }

        private static string TranslateLockdownError(string error)
        {
            if (String.Equals(error, "InvalidHostID", StringComparison.OrdinalIgnoreCase))
                return "配对已失效，请重新插拔并在 iPhone 上点击「信任此电脑」";
            if (String.Equals(error, "PairingDialogResponsePending", StringComparison.OrdinalIgnoreCase))
                return "等待 iPhone 上确认「信任此电脑」";
            if (String.Equals(error, "PasswordProtected", StringComparison.OrdinalIgnoreCase))
                return "请先解锁 iPhone 屏幕";
            if (String.Equals(error, "UserDeniedPairing", StringComparison.OrdinalIgnoreCase))
                return "iPhone 已拒绝信任此电脑，请重新插拔后授权";
            return "iOS 设备会话建立失败：" + error;
        }

        internal static Stream UpgradeToTls(Stream rawStream, IosClientCertificate clientCert)
        {
            SslStream ssl = new SslStream(rawStream, false, delegate { return true; });
            X509Certificate2Collection certificates = new X509Certificate2Collection();
            if (clientCert != null && clientCert.Certificate != null)
                certificates.Add(clientCert.Certificate);
            try
            {
                // 3072 = SslProtocols.Tls12（兼容旧版 .NET 4 编译目标）
                ssl.AuthenticateAsClient("lockdownd", certificates, (SslProtocols)3072, false);
                return ssl;
            }
            catch
            {
                try { ssl.Dispose(); } catch { }
                throw;
            }
        }

        internal Dictionary<string, object> GetValue(string domain, string key)
        {
            Dictionary<string, object> request = new Dictionary<string, object>
            {
                { "Label", "Iris" },
                { "ProtocolVersion", "2" },
                { "Request", "GetValue" }
            };
            if (!String.IsNullOrEmpty(domain)) request["Domain"] = domain;
            if (!String.IsNullOrEmpty(key)) request["Key"] = key;
            return SendAndReceive(request);
        }

        internal IosServiceConnection StartService(string serviceName)
        {
            Dictionary<string, object> request = new Dictionary<string, object>
            {
                { "Label", "Iris" },
                { "ProtocolVersion", "2" },
                { "Request", "StartService" },
                { "Service", serviceName }
            };
            Dictionary<string, object> response = SendAndReceive(request);
            string error = IosPlistCodec.Str(response, "Error");
            if (error.Length > 0)
                throw new IOException("启动 iOS 服务 " + serviceName + " 失败：" + error);
            int port = (int)IosPlistCodec.Long(response, "Port");
            if (port <= 0)
                throw new IOException("iOS 服务 " + serviceName + " 返回无效端口");
            bool enableSsl = IosPlistCodec.Bool(response, "EnableServiceSSL");

            TcpClient serviceTcp = IosUsbmuxClient.Connect(deviceId, port, 5000);
            try
            {
                Stream serviceStream = serviceTcp.GetStream();
                if (enableSsl)
                {
                    serviceStream = UpgradeToTls(serviceStream, clientCert);
                }
                return new IosServiceConnection(serviceTcp, serviceStream);
            }
            catch
            {
                try { serviceTcp.Close(); } catch { }
                throw;
            }
        }

        internal List<IosInstalledApp> ListUserApps()
        {
            List<IosInstalledApp> apps = new List<IosInstalledApp>();
            using (IosServiceConnection conn = StartService("com.apple.mobile.installation_proxy"))
            {
                conn.Client.ReceiveTimeout = 10000;
                Dictionary<string, object> request = new Dictionary<string, object>
                {
                    { "Command", "Browse" },
                    { "ClientOptions", new Dictionary<string, object>
                        {
                            { "ApplicationType", "User" },
                            { "ReturnAttributes", new object[]
                                {
                                    "CFBundleIdentifier",
                                    "CFBundleDisplayName",
                                    "CFBundleName",
                                    "CFBundleExecutable",
                                    "CFBundleShortVersionString",
                                    "CFBundleVersion",
                                    "UIFileSharingEnabled"
                                }
                            }
                        }
                    }
                };
                WriteFrame(conn.Stream, request);
                while (true)
                {
                    Dictionary<string, object> response = ReadFrame(conn.Stream);
                    object rawList;
                    if (response.TryGetValue("CurrentList", out rawList))
                    {
                        IEnumerable list = rawList as IEnumerable;
                        if (list != null)
                        {
                            foreach (object item in list)
                            {
                                Dictionary<string, object> entry = IosPlistCodec.Dict(item);
                                if (entry == null) continue;
                                string bundleId = IosPlistCodec.Str(entry, "CFBundleIdentifier").Trim();
                                if (bundleId.Length == 0) continue;
                                string name = IosPlistCodec.Str(entry, "CFBundleDisplayName").Trim();
                                if (name.Length == 0) name = IosPlistCodec.Str(entry, "CFBundleName").Trim();
                                if (name.Length == 0) name = bundleId;
                                string version = IosPlistCodec.Str(entry, "CFBundleShortVersionString").Trim();
                                string build = IosPlistCodec.Str(entry, "CFBundleVersion").Trim();
                                if (version.Length == 0) version = build;
                                string executable = IosPlistCodec.Str(entry, "CFBundleExecutable").Trim();
                                bool fileSharing = IosPlistCodec.Bool(entry, "UIFileSharingEnabled");
                                apps.Add(new IosInstalledApp
                                {
                                    BundleId = bundleId,
                                    Name = name,
                                    Version = version,
                                    Executable = executable,
                                    FileSharingEnabled = fileSharing
                                });
                            }
                        }
                    }
                    string status = IosPlistCodec.Str(response, "Status");
                    if (String.Equals(status, "Complete", StringComparison.OrdinalIgnoreCase)) break;
                    string error = IosPlistCodec.Str(response, "Error");
                    if (error.Length > 0) throw new IOException("读取 iOS 应用列表失败：" + error);
                }
            }
            return apps;
        }

        internal IosServiceConnection OpenSyslogRelay()
        {
            return StartService("com.apple.syslog_relay");
        }

        internal IosAfcClient OpenCrashReportAfc()
        {
            IosServiceConnection conn = StartService("com.apple.crashreportcopymobile");
            return new IosAfcClient(conn);
        }

        internal IosAfcClient OpenHouseArrestAfc(string bundleId, bool fullContainer, out string error)
        {
            error = "";
            IosServiceConnection conn = StartService("com.apple.mobile.house_arrest");
            try
            {
                conn.Client.ReceiveTimeout = 8000;
                WriteFrame(conn.Stream, new Dictionary<string, object>
                {
                    { "Command", fullContainer ? "VendContainer" : "VendDocuments" },
                    { "Identifier", bundleId ?? "" }
                });
                Dictionary<string, object> resp = ReadFrame(conn.Stream);
                string status = IosPlistCodec.Str(resp, "Status");
                error = IosPlistCodec.Str(resp, "Error");
                if (!String.Equals(status, "Complete", StringComparison.OrdinalIgnoreCase) || error.Length > 0)
                {
                    conn.Dispose();
                    if (error.Length == 0) error = "house_arrest 状态异常：" + status;
                    return null;
                }
                return new IosAfcClient(conn);
            }
            catch (Exception ex)
            {
                conn.Dispose();
                error = ex.Message;
                return null;
            }
        }

        internal static string FriendlyModelName(string productType, string deviceName)
        {
            string type = (productType ?? "").Trim();
            string mapped;
            if (type.Length > 0 && ModelMap.TryGetValue(type, out mapped)) return mapped;
            if (type.Length > 0) return type;
            return (deviceName ?? "").Trim();
        }

        private Dictionary<string, object> SendAndReceive(Dictionary<string, object> payload)
        {
            WriteFrame(stream, payload);
            return ReadFrame(stream);
        }

        private static void WriteFrame(Stream target, Dictionary<string, object> payload)
        {
            byte[] body = IosPlistCodec.EncodeXml(payload);
            byte[] prefix = new byte[4];
            uint length = (uint)body.Length;
            prefix[0] = (byte)((length >> 24) & 0xFF);
            prefix[1] = (byte)((length >> 16) & 0xFF);
            prefix[2] = (byte)((length >> 8) & 0xFF);
            prefix[3] = (byte)(length & 0xFF);
            target.Write(prefix, 0, 4);
            target.Write(body, 0, body.Length);
            target.Flush();
        }

        private static Dictionary<string, object> ReadFrame(Stream source)
        {
            byte[] prefix = IosUsbmuxClient.ReadExact(source, 4);
            uint length = ((uint)prefix[0] << 24)
                | ((uint)prefix[1] << 16)
                | ((uint)prefix[2] << 8)
                | prefix[3];
            if (length == 0 || length > MaxMessageBytes)
                throw new InvalidDataException("lockdown 报文长度异常：" + length);
            byte[] body = IosUsbmuxClient.ReadExact(source, (int)length);
            return IosPlistCodec.Dict(IosPlistCodec.Decode(body)) ?? new Dictionary<string, object>();
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            if (sessionId.Length > 0 && stream != null)
            {
                try
                {
                    WriteFrame(stream, new Dictionary<string, object>
                    {
                        { "Label", "Iris" },
                        { "ProtocolVersion", "2" },
                        { "Request", "StopSession" },
                        { "SessionID", sessionId }
                    });
                }
                catch { }
                sessionId = "";
            }
            try { if (stream != null) stream.Dispose(); } catch { }
            try { if (client != null) client.Close(); } catch { }
            try { if (clientCert != null) clientCert.Dispose(); } catch { }
        }
    }
}
