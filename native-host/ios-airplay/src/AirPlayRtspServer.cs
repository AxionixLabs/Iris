using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using AirPlay;

namespace Iris.AirPlay
{
    internal sealed class AirPlaySessionState
    {
        internal byte[] EcdhTheirs;
        internal byte[] EdTheirs;
        internal byte[] EcdhOurs;
        internal byte[] EcdhShared;
        internal bool PairVerified;
        internal byte[] KeyMsg;
        internal byte[] AesKey;
        internal byte[] AesIv;
        internal byte[] DecryptedAesKey;
        internal string StreamConnectionId = "";
        internal AirPlayVideoReceiver VideoReceiver;
    }

    internal sealed class AirPlayVideoReceiver : IDisposable
    {
        private readonly int port;
        private readonly AirPlaySessionState session;
        private readonly Action<byte, long, int, int, byte[]> onFrame;
        private readonly Action<bool, string> onConnectionChanged;
        private readonly bool verbose;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly object clientGate = new object();
        private TcpListener listener;
        private Thread acceptThread;
        private TcpClient activeClient;
        private byte[] latestSpsPps;
        private int currentWidth;
        private int currentHeight;
        private bool disposed;

        internal AirPlayVideoReceiver(int port, AirPlaySessionState session,
            Action<byte, long, int, int, byte[]> onFrame, Action<bool, string> onConnectionChanged, bool verbose = false)
        {
            this.port = port;
            this.session = session;
            this.onFrame = onFrame;
            this.onConnectionChanged = onConnectionChanged;
            this.verbose = verbose;
        }

        internal void Start()
        {
            listener = new TcpListener(IPAddress.Any, port);
            listener.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            listener.Start();
            acceptThread = new Thread(AcceptLoop)
            {
                IsBackground = true,
                Name = "Iris AirPlay video listener"
            };
            acceptThread.Start();
        }

        private void AcceptLoop()
        {
            try
            {
                while (!stopEvent.WaitOne(0))
                {
                    if (!listener.Pending()) { Thread.Sleep(25); continue; }
                    TcpClient client = listener.AcceptTcpClient();
                    client.NoDelay = true;
                    AirPlayRtspServer.EnableTcpKeepAlive(client.Client, 5000, 1000);
                    TcpClient previous = null;
                    lock (clientGate)
                    {
                        previous = activeClient;
                        activeClient = client;
                    }
                    if (previous != null)
                    {
                        try { previous.Close(); } catch { }
                    }
                    TcpClient accepted = client;
                    Thread worker = new Thread(delegate() { HandleVideoClient(accepted); })
                    {
                        IsBackground = true,
                        Name = "Iris AirPlay video stream"
                    };
                    worker.Start();
                }
            }
            catch (Exception ex)
            {
                if (!stopEvent.WaitOne(0)) Console.Error.WriteLine("[airplay-video] " + ex.Message);
            }
        }

        private void HandleVideoClient(TcpClient client)
        {
            bool notifiedConnected = false;
            try
            {
                using (client)
                using (NetworkStream stream = client.GetStream())
                {
                    byte[] keyMsg = session.KeyMsg;
                    byte[] aesKey = session.AesKey;
                    byte[] ecdhShared = session.EcdhShared;
                    string streamConnId = session.StreamConnectionId ?? "";
                    if (keyMsg == null || aesKey == null || ecdhShared == null)
                    {
                        Console.Error.WriteLine("[airplay-video-stream] missing FairPlay/ECDH session keys, closing client");
                        return;
                    }

                    // 每次视频建链均按当前会话密钥即时解密，避免重连复用会话时残留旧 AES 密钥导致解码花屏/无帧
                    byte[] decrypted = new byte[16];
                    new OmgHax().DecryptAesKey(keyMsg, aesKey, decrypted);

                    byte[] eaesKey = AirPlayCrypto.Sha512Concat(decrypted, ecdhShared);
                    byte[] eaesKey16 = new byte[16];
                    Buffer.BlockCopy(eaesKey, 0, eaesKey16, 0, 16);
                    byte[] keyHash = AirPlayCrypto.Sha512Concat(Encoding.UTF8.GetBytes("AirPlayStreamKey" + streamConnId), eaesKey16);
                    byte[] ivHash = AirPlayCrypto.Sha512Concat(Encoding.UTF8.GetBytes("AirPlayStreamIV" + streamConnId), eaesKey16);
                    byte[] streamKey = new byte[16];
                    byte[] streamIv = new byte[16];
                    Buffer.BlockCopy(keyHash, 0, streamKey, 0, 16);
                    Buffer.BlockCopy(ivHash, 0, streamIv, 0, 16);

                    if (onConnectionChanged != null) onConnectionChanged(true, "");
                    notifiedConnected = true;
                    if (verbose) Console.WriteLine("[video] client connected from " + client.Client.RemoteEndPoint);
                    int frameCount = 0;
                    int keyCount = 0;
                    using (AesCtr128 cipher = new AesCtr128(streamKey, streamIv))
                    {
                        byte[] headerBuf = new byte[128];
                        while (!stopEvent.WaitOne(0))
                        {
                            if (!ReadExact(stream, headerBuf, 0, 128)) break;
                            int payloadSize = (int)BitConverter.ToUInt32(headerBuf, 0);
                            int payloadType = BitConverter.ToUInt16(headerBuf, 4) & 0xFF;
                            if (payloadSize < 0 || payloadSize > 16 * 1024 * 1024) break;
                            byte[] payload = new byte[payloadSize];
                            if (payloadSize > 0 && !ReadExact(stream, payload, 0, payloadSize)) break;

                            if (payloadType == 1)
                            {
                                float wSrc = BitConverter.ToSingle(headerBuf, 40);
                                float hSrc = BitConverter.ToSingle(headerBuf, 44);
                                float wDisp = BitConverter.ToSingle(headerBuf, 56);
                                float hDisp = BitConverter.ToSingle(headerBuf, 60);
                                int w = wSrc > 16 ? (int)Math.Round(wSrc) : (int)Math.Round(wDisp);
                                int h = hSrc > 16 ? (int)Math.Round(hSrc) : (int)Math.Round(hDisp);
                                if (w > 0 && h > 0) { currentWidth = w; currentHeight = h; }
                                byte[] annexBConfig = ExtractSpsPpsAnnexB(payload);
                                if (verbose) Console.WriteLine("[video] SPS/PPS config size=" + (annexBConfig != null ? annexBConfig.Length : 0) + " dim=" + currentWidth + "x" + currentHeight);
                                if (annexBConfig != null && annexBConfig.Length > 0)
                                {
                                    latestSpsPps = annexBConfig;
                                    if (onFrame != null) onFrame(1, 0, currentWidth, currentHeight, annexBConfig);
                                }
                            }
                            else if (payloadType == 0 && payloadSize > 4)
                            {
                                ulong ntp = BitConverter.ToUInt64(headerBuf, 8);
                                long ptsUs = (long)(((ntp >> 32) & 0xFFFFFFFFUL) * 1000000UL + ((ntp & 0xFFFFFFFFUL) * 1000000UL / 0xFFFFFFFFUL));
                                cipher.TransformInPlace(payload, 0, payload.Length);
                                bool isKf = EmitVideoFrame(payload, ptsUs);
                                frameCount++;
                                if (isKf) keyCount++;
                                if (verbose && (frameCount <= 5 || frameCount % 60 == 0))
                                    Console.WriteLine("[video] frame #" + frameCount + " keyframes=" + keyCount + " bytes=" + payloadSize + " dim=" + currentWidth + "x" + currentHeight);
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                if (!stopEvent.WaitOne(0)) Console.Error.WriteLine("[airplay-video-stream] " + ex.Message);
            }
            finally
            {
                bool wasCurrent = false;
                lock (clientGate)
                {
                    if (activeClient == client)
                    {
                        activeClient = null;
                        wasCurrent = true;
                    }
                }
                // 仅在远端主动/超时断开且非被新连接或新 SETUP 替换时上报断连，避免旧线程竞态把重连状态覆盖为 false
                if (wasCurrent && notifiedConnected && !stopEvent.WaitOne(0) && onConnectionChanged != null)
                    onConnectionChanged(false, "");
            }
        }

        private bool EmitVideoFrame(byte[] payload, long ptsUs)
        {
            int offset = 0;
            bool isKeyFrame = false;
            int convertedCount = 0;
            while (offset + 4 <= payload.Length)
            {
                int naluLen = (payload[offset] << 24) | (payload[offset + 1] << 16) | (payload[offset + 2] << 8) | payload[offset + 3];
                if (naluLen <= 0 || offset + 4 + naluLen > payload.Length) break;
                payload[offset] = 0;
                payload[offset + 1] = 0;
                payload[offset + 2] = 0;
                payload[offset + 3] = 1;
                int nalType = payload[offset + 4] & 0x1F;
                if (nalType == 5) isKeyFrame = true;
                offset += 4 + naluLen;
                convertedCount++;
            }
            if (convertedCount == 0 || latestSpsPps == null)
            {
                if (verbose) Console.WriteLine("[video] skipped frame converted=" + convertedCount + " len=" + payload.Length + " head=" + BitConverter.ToString(payload, 0, Math.Min(8, payload.Length)));
                return false;
            }

            byte[] frameData = payload;
            if (offset < payload.Length)
            {
                frameData = new byte[offset];
                Buffer.BlockCopy(payload, 0, frameData, 0, offset);
            }
            if (onFrame != null) onFrame(isKeyFrame ? (byte)2 : (byte)3, ptsUs, currentWidth, currentHeight, frameData);
            return isKeyFrame;
        }

        private static byte[] ExtractSpsPpsAnnexB(byte[] avcc)
        {
            if (avcc == null || avcc.Length < 11) return null;
            int pos = 5;
            int spsCount = avcc[pos++] & 0x1F;
            MemoryStream ms = new MemoryStream();
            for (int i = 0; i < spsCount && pos + 2 <= avcc.Length; i++)
            {
                int len = (avcc[pos] << 8) | avcc[pos + 1];
                pos += 2;
                if (len <= 0 || pos + len > avcc.Length) return null;
                ms.Write(new byte[] { 0, 0, 0, 1 }, 0, 4);
                ms.Write(avcc, pos, len);
                pos += len;
            }
            if (pos >= avcc.Length) return ms.ToArray();
            int ppsCount = avcc[pos++];
            for (int i = 0; i < ppsCount && pos + 2 <= avcc.Length; i++)
            {
                int len = (avcc[pos] << 8) | avcc[pos + 1];
                pos += 2;
                if (len <= 0 || pos + len > avcc.Length) break;
                ms.Write(new byte[] { 0, 0, 0, 1 }, 0, 4);
                ms.Write(avcc, pos, len);
                pos += len;
            }
            return ms.ToArray();
        }

        private static bool ReadExact(Stream stream, byte[] buffer, int offset, int count)
        {
            int got = 0;
            while (got < count)
            {
                int r = stream.Read(buffer, offset + got, count - got);
                if (r <= 0) return false;
                got += r;
            }
            return true;
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            stopEvent.Set();
            TcpClient current = null;
            lock (clientGate)
            {
                current = activeClient;
                activeClient = null;
            }
            try { if (current != null) current.Close(); } catch { }
            try { if (listener != null) listener.Stop(); } catch { }
            try { if (acceptThread != null) acceptThread.Join(1000); } catch { }
            try { stopEvent.Dispose(); } catch { }
        }
    }

    /// <summary>
    /// AirPlay / AirTunes RTSP 握手服务（支持 /info、/pair-setup、/pair-verify、/fp-setup、SETUP、RECORD、TEARDOWN）。
    /// </summary>
    internal sealed class AirPlayRtspServer : IDisposable
    {
        private static readonly byte[] FpHeader = new byte[] { 0x46, 0x50, 0x4c, 0x59, 0x03, 0x01, 0x04, 0x00, 0x00, 0x00, 0x00, 0x14 };
        private static readonly byte[][] FpReplyMessages = new byte[][]
        {
            new byte[] { 0x46,0x50,0x4c,0x59,0x03,0x01,0x02,0x00,0x00,0x00,0x00,0x82,0x02,0x00,0x0f,0x9f,0x3f,0x9e,0x0a,0x25,0x21,0xdb,0xdf,0x31,0x2a,0xb2,0xbf,0xb2,0x9e,0x8d,0x23,0x2b,0x63,0x76,0xa8,0xc8,0x18,0x70,0x1d,0x22,0xae,0x93,0xd8,0x27,0x37,0xfe,0xaf,0x9d,0xb4,0xfd,0xf4,0x1c,0x2d,0xba,0x9d,0x1f,0x49,0xca,0xaa,0xbf,0x65,0x91,0xac,0x1f,0x7b,0xc6,0xf7,0xe0,0x66,0x3d,0x21,0xaf,0xe0,0x15,0x65,0x95,0x3e,0xab,0x81,0xf4,0x18,0xce,0xed,0x09,0x5a,0xdb,0x7c,0x3d,0x0e,0x25,0x49,0x09,0xa7,0x98,0x31,0xd4,0x9c,0x39,0x82,0x97,0x34,0x34,0xfa,0xcb,0x42,0xc6,0x3a,0x1c,0xd9,0x11,0xa6,0xfe,0x94,0x1a,0x8a,0x6d,0x4a,0x74,0x3b,0x46,0xc3,0xa7,0x64,0x9e,0x44,0xc7,0x89,0x55,0xe4,0x9d,0x81,0x55,0x00,0x95,0x49,0xc4,0xe2,0xf7,0xa3,0xf6,0xd5,0xba},
            new byte[] { 0x46,0x50,0x4c,0x59,0x03,0x01,0x02,0x00,0x00,0x00,0x00,0x82,0x02,0x01,0xcf,0x32,0xa2,0x57,0x14,0xb2,0x52,0x4f,0x8a,0xa0,0xad,0x7a,0xf1,0x64,0xe3,0x7b,0xcf,0x44,0x24,0xe2,0x00,0x04,0x7e,0xfc,0x0a,0xd6,0x7a,0xfc,0xd9,0x5d,0xed,0x1c,0x27,0x30,0xbb,0x59,0x1b,0x96,0x2e,0xd6,0x3a,0x9c,0x4d,0xed,0x88,0xba,0x8f,0xc7,0x8d,0xe6,0x4d,0x91,0xcc,0xfd,0x5c,0x7b,0x56,0xda,0x88,0xe3,0x1f,0x5c,0xce,0xaf,0xc7,0x43,0x19,0x95,0xa0,0x16,0x65,0xa5,0x4e,0x19,0x39,0xd2,0x5b,0x94,0xdb,0x64,0xb9,0xe4,0x5d,0x8d,0x06,0x3e,0x1e,0x6a,0xf0,0x7e,0x96,0x56,0x16,0x2b,0x0e,0xfa,0x40,0x42,0x75,0xea,0x5a,0x44,0xd9,0x59,0x1c,0x72,0x56,0xb9,0xfb,0xe6,0x51,0x38,0x98,0xb8,0x02,0x27,0x72,0x19,0x88,0x57,0x16,0x50,0x94,0x2a,0xd9,0x46,0x68,0x8a},
            new byte[] { 0x46,0x50,0x4c,0x59,0x03,0x01,0x02,0x00,0x00,0x00,0x00,0x82,0x02,0x02,0xc1,0x69,0xa3,0x52,0xee,0xed,0x35,0xb1,0x8c,0xdd,0x9c,0x58,0xd6,0x4f,0x16,0xc1,0x51,0x9a,0x89,0xeb,0x53,0x17,0xbd,0x0d,0x43,0x36,0xcd,0x68,0xf6,0x38,0xff,0x9d,0x01,0x6a,0x5b,0x52,0xb7,0xfa,0x92,0x16,0xb2,0xb6,0x54,0x82,0xc7,0x84,0x44,0x11,0x81,0x21,0xa2,0xc7,0xfe,0xd8,0x3d,0xb7,0x11,0x9e,0x91,0x82,0xaa,0xd7,0xd1,0x8c,0x70,0x63,0xe2,0xa4,0x57,0x55,0x59,0x10,0xaf,0x9e,0x0e,0xfc,0x76,0x34,0x7d,0x16,0x40,0x43,0x80,0x7f,0x58,0x1e,0xe4,0xfb,0xe4,0x2c,0xa9,0xde,0xdc,0x1b,0x5e,0xb2,0xa3,0xaa,0x3d,0x2e,0xcd,0x59,0xe7,0xee,0xe7,0x0b,0x36,0x29,0xf2,0x2a,0xfd,0x16,0x1d,0x87,0x73,0x53,0xdd,0xb9,0x9a,0xdc,0x8e,0x07,0x00,0x6e,0x56,0xf8,0x50,0xce},
            new byte[] { 0x46,0x50,0x4c,0x59,0x03,0x01,0x02,0x00,0x00,0x00,0x00,0x82,0x02,0x03,0x90,0x01,0xe1,0x72,0x7e,0x0f,0x57,0xf9,0xf5,0x88,0x0d,0xb1,0x04,0xa6,0x25,0x7a,0x23,0xf5,0xcf,0xff,0x1a,0xbb,0xe1,0xe9,0x30,0x45,0x25,0x1a,0xfb,0x97,0xeb,0x9f,0xc0,0x01,0x1e,0xbe,0x0f,0x3a,0x81,0xdf,0x5b,0x69,0x1d,0x76,0xac,0xb2,0xf7,0xa5,0xc7,0x08,0xe3,0xd3,0x28,0xf5,0x6b,0xb3,0x9d,0xbd,0xe5,0xf2,0x9c,0x8a,0x17,0xf4,0x81,0x48,0x7e,0x3a,0xe8,0x63,0xc6,0x78,0x32,0x54,0x22,0xe6,0xf7,0x8e,0x16,0x6d,0x18,0xaa,0x7f,0xd6,0x36,0x25,0x8b,0xce,0x28,0x72,0x6f,0x66,0x1f,0x73,0x88,0x93,0xce,0x44,0x31,0x1e,0x4b,0xe6,0xc0,0x53,0x51,0x93,0xe5,0xef,0x72,0xe8,0x68,0x62,0x33,0x72,0x9c,0x22,0x7d,0x82,0x0c,0x99,0x94,0x45,0xd8,0x92,0x46,0xc8,0xc3,0x59}
        };

        private readonly int airPlayPort;
        private readonly int raopPort;
        private readonly int dataPort;
        private readonly string deviceIdColon;
        private readonly byte[] edSeed;
        private readonly byte[] edPublicKey;
        private readonly string edPublicKeyHex;
        private readonly Action<byte, long, int, int, byte[]> onFrame;
        private readonly Action<bool, string> onConnectionChanged;
        private readonly bool verbose;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly List<TcpListener> listeners = new List<TcpListener>();
        private readonly List<Thread> threads = new List<Thread>();
        private readonly object sessionGate = new object();
        private readonly Dictionary<string, AirPlaySessionState> sessions = new Dictionary<string, AirPlaySessionState>(StringComparer.OrdinalIgnoreCase);
        private AirPlayVideoReceiver activeVideoReceiver;
        private bool disposed;

        internal static void EnableTcpKeepAlive(Socket socket, uint keepAliveTimeMs, uint keepAliveIntervalMs)
        {
            if (socket == null) return;
            try
            {
                byte[] inOptionValues = new byte[12];
                BitConverter.GetBytes((uint)1).CopyTo(inOptionValues, 0);
                BitConverter.GetBytes(keepAliveTimeMs).CopyTo(inOptionValues, 4);
                BitConverter.GetBytes(keepAliveIntervalMs).CopyTo(inOptionValues, 8);
                socket.IOControl(IOControlCode.KeepAliveValues, inOptionValues, null);
            }
            catch { }
        }

        internal AirPlayRtspServer(int airPlayPort, int raopPort, int dataPort, string deviceIdColon,
            byte[] edSeed, byte[] edPublicKey, string edPublicKeyHex,
            Action<byte, long, int, int, byte[]> onFrame, Action<bool, string> onConnectionChanged, bool verbose = false)
        {
            this.airPlayPort = airPlayPort;
            this.raopPort = raopPort;
            this.dataPort = dataPort;
            this.deviceIdColon = deviceIdColon;
            this.edSeed = edSeed;
            this.edPublicKey = edPublicKey;
            this.edPublicKeyHex = edPublicKeyHex;
            this.onFrame = onFrame;
            this.onConnectionChanged = onConnectionChanged;
            this.verbose = verbose;
        }

        internal void Start()
        {
            StartListener(raopPort);
            if (airPlayPort != raopPort) StartListener(airPlayPort);
        }

        private void StartListener(int port)
        {
            TcpListener tcp = new TcpListener(IPAddress.Any, port);
            tcp.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            tcp.Start();
            listeners.Add(tcp);
            Thread t = new Thread(delegate() { AcceptLoop(tcp); })
            {
                IsBackground = true,
                Name = "Iris AirPlay RTSP :" + port
            };
            threads.Add(t);
            t.Start();
        }

        private void AcceptLoop(TcpListener tcp)
        {
            while (!stopEvent.WaitOne(0))
            {
                try
                {
                    if (!tcp.Pending()) { Thread.Sleep(25); continue; }
                    TcpClient client = tcp.AcceptTcpClient();
                    client.NoDelay = true;
                    EnableTcpKeepAlive(client.Client, 5000, 1000);
                    Thread worker = new Thread(delegate() { HandleClient(client); }) { IsBackground = true };
                    worker.Start();
                }
                catch { if (stopEvent.WaitOne(0)) break; Thread.Sleep(100); }
            }
        }

        private void HandleClient(TcpClient client)
        {
            string fallbackId = Guid.NewGuid().ToString("N");
            try
            {
                using (client)
                using (NetworkStream stream = client.GetStream())
                {
                    while (!stopEvent.WaitOne(0))
                    {
                        string requestLine;
                        Dictionary<string, string> headers;
                        byte[] body;
                        if (!ReadMessage(stream, out requestLine, out headers, out body)) break;

                        string[] parts = requestLine.Split(' ');
                        if (parts.Length < 3) break;
                        string method = parts[0].ToUpperInvariant();
                        string path = parts[1];
                        string protocol = parts[2];
                        string cseq = headers.ContainsKey("CSeq") ? headers["CSeq"] : "0";
                        string sessionKey = headers.ContainsKey("Active-Remote") ? headers["Active-Remote"] : fallbackId;
                        AirPlaySessionState session = GetOrCreateSession(sessionKey);

                        int status = 200;
                        string statusText = "OK";
                        Dictionary<string, string> respHeaders = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                        respHeaders["Server"] = "AirTunes/220.68";
                        respHeaders["CSeq"] = cseq;
                        byte[] respBody = new byte[0];

                        HandleRequest(method, path, headers, body, session, ref status, ref statusText, respHeaders, ref respBody);
                        if (verbose) Console.WriteLine("[rtsp] " + method + " " + path + " body=" + body.Length + " -> " + status + " resp=" + respBody.Length);
                        WriteResponse(stream, protocol, status, statusText, respHeaders, respBody);
                    }
                }
            }
            catch (Exception ex)
            {
                if (!stopEvent.WaitOne(0) && !(ex is IOException) && !(ex is SocketException))
                    Console.Error.WriteLine("[airplay-rtsp] " + ex.Message);
            }
        }

        private AirPlaySessionState GetOrCreateSession(string key)
        {
            lock (sessionGate)
            {
                AirPlaySessionState s;
                if (!sessions.TryGetValue(key, out s))
                {
                    s = new AirPlaySessionState();
                    sessions[key] = s;
                }
                return s;
            }
        }

        private void HandleRequest(string method, string path, Dictionary<string, string> headers, byte[] body,
            AirPlaySessionState session, ref int status, ref string statusText,
            Dictionary<string, string> respHeaders, ref byte[] respBody)
        {
            if (method == "GET" && path.Equals("/info", StringComparison.OrdinalIgnoreCase))
            {
                Dictionary<string, object> info = new Dictionary<string, object>
                {
                    { "displays", new object[]
                        {
                            new Dictionary<string, object>
                            {
                                { "uuid", "e5f7a68d-7b0f-4305-984b-974f677a150b" },
                                { "widthPhysical", 0 },
                                { "heightPhysical", 0 },
                                { "width", 1280 },
                                { "height", 720 },
                                { "widthPixels", 1280 },
                                { "heightPixels", 720 },
                                { "rotation", true },
                                { "refreshRate", 30 },
                                { "maxFPS", 30 },
                                { "overscanned", false },
                                { "features", 14 }
                            }
                        }
                    },
                    { "features", 130367356919L },
                    { "vv", 2 },
                    { "statusFlags", 4 },
                    { "keepAliveLowPower", true },
                    { "sourceVersion", "220.68" },
                    { "pk", edPublicKey },
                    { "keepAliveSendStatsAsBody", true },
                    { "deviceID", deviceIdColon },
                    { "model", "AppleTV5,3" },
                    { "macAddress", deviceIdColon }
                };
                respHeaders["Content-Type"] = "application/x-apple-binary-plist";
                respBody = BinaryPlistCodec.EncodeBinary(info);
                return;
            }
            if (method == "POST" && path.Equals("/pair-setup", StringComparison.OrdinalIgnoreCase))
            {
                respHeaders["Content-Type"] = "application/octet-stream";
                respBody = edPublicKey;
                return;
            }
            if (method == "POST" && path.Equals("/pair-verify", StringComparison.OrdinalIgnoreCase))
            {
                if (body.Length < 4) { status = 400; statusText = "Bad Request"; return; }
                byte flag = body[0];
                if (flag > 0 && body.Length >= 68)
                {
                    session.EcdhTheirs = new byte[32];
                    session.EdTheirs = new byte[32];
                    Buffer.BlockCopy(body, 4, session.EcdhTheirs, 0, 32);
                    Buffer.BlockCopy(body, 36, session.EdTheirs, 0, 32);

                    byte[] priv = AirPlayCrypto.X25519GeneratePrivateKey();
                    session.EcdhOurs = AirPlayCrypto.X25519PublicFromPrivate(priv);
                    session.EcdhShared = AirPlayCrypto.X25519(priv, session.EcdhTheirs);

                    byte[] dataToSign = new byte[64];
                    Buffer.BlockCopy(session.EcdhOurs, 0, dataToSign, 0, 32);
                    Buffer.BlockCopy(session.EcdhTheirs, 0, dataToSign, 32, 32);
                    byte[] signature = AirPlayCrypto.Ed25519Sign(dataToSign, edSeed);

                    using (AesCtr128 aes = CreatePairVerifyCipher(session.EcdhShared))
                    {
                        byte[] encryptedSig = aes.Transform(signature);
                        respBody = new byte[96];
                        Buffer.BlockCopy(session.EcdhOurs, 0, respBody, 0, 32);
                        Buffer.BlockCopy(encryptedSig, 0, respBody, 32, 64);
                    }
                    respHeaders["Content-Type"] = "application/octet-stream";
                }
                else if (body.Length >= 68 && session.EcdhShared != null)
                {
                    byte[] clientSigEnc = new byte[64];
                    Buffer.BlockCopy(body, 4, clientSigEnc, 0, 64);
                    byte[] clientSig;
                    using (AesCtr128 aes = CreatePairVerifyCipher(session.EcdhShared))
                    {
                        // 跳过前 64 字节密钥流（阶段 1 已消耗 64 字节）
                        aes.Transform(new byte[64]);
                        clientSig = aes.Transform(clientSigEnc);
                    }
                    byte[] msg = new byte[64];
                    Buffer.BlockCopy(session.EcdhTheirs, 0, msg, 0, 32);
                    Buffer.BlockCopy(session.EcdhOurs, 0, msg, 32, 32);
                    session.PairVerified = AirPlayCrypto.Ed25519Verify(clientSig, msg, session.EdTheirs);
                    if (verbose) Console.WriteLine("[rtsp] pair-verify result=" + session.PairVerified);
                }
                return;
            }
            if (method == "POST" && path.Equals("/fp-setup", StringComparison.OrdinalIgnoreCase))
            {
                if (body.Length == 16 && body[4] == 0x03)
                {
                    int mode = body[14];
                    if (mode >= 0 && mode < FpReplyMessages.Length)
                    {
                        respHeaders["Content-Type"] = "application/octet-stream";
                        respBody = FpReplyMessages[mode];
                    }
                    else { status = 400; statusText = "Bad Request"; }
                }
                else if (body.Length == 164 && body[4] == 0x03)
                {
                    session.KeyMsg = new byte[164];
                    Buffer.BlockCopy(body, 0, session.KeyMsg, 0, 164);
                    respBody = new byte[32];
                    Buffer.BlockCopy(FpHeader, 0, respBody, 0, 12);
                    Buffer.BlockCopy(body, 144, respBody, 12, 20);
                    respHeaders["Content-Type"] = "application/octet-stream";
                }
                else { status = 400; statusText = "Bad Request"; }
                return;
            }
            if (method == "OPTIONS")
            {
                respHeaders["Public"] = "SETUP, RECORD, PAUSE, FLUSH, TEARDOWN, OPTIONS, GET_PARAMETER, SET_PARAMETER, ANNOUNCE";
                return;
            }
            if (method == "SETUP")
            {
                Dictionary<string, object> plist = BinaryPlistCodec.Decode(body) as Dictionary<string, object>;
                if (plist == null) { status = 400; statusText = "Bad Request"; return; }

                object rawStreams;
                if (plist.TryGetValue("streams", out rawStreams))
                {
                    IEnumerable streamList = rawStreams as IEnumerable;
                    Dictionary<string, object> first = null;
                    if (streamList != null)
                    {
                        foreach (object item in streamList) { first = item as Dictionary<string, object>; if (first != null) break; }
                    }
                    long streamType = first != null && first.ContainsKey("type") ? Convert.ToInt64(first["type"]) : 0;
                    if (streamType == 110)
                    {
                        if (first.ContainsKey("streamConnectionID"))
                            session.StreamConnectionId = unchecked((ulong)Convert.ToInt64(first["streamConnectionID"])).ToString();

                        // 息屏断连或换 Active-Remote 重连时，必须先释放全局旧的 VideoReceiver，防止端口 7100 冲突或被旧会话抢占
                        AirPlayVideoReceiver oldGlobal = null;
                        AirPlayVideoReceiver oldSession = null;
                        AirPlayVideoReceiver nextReceiver = new AirPlayVideoReceiver(dataPort, session, onFrame, onConnectionChanged, verbose);
                        lock (sessionGate)
                        {
                            oldGlobal = activeVideoReceiver;
                            oldSession = session.VideoReceiver;
                            activeVideoReceiver = null;
                            session.VideoReceiver = null;
                        }
                        try { if (oldGlobal != null) oldGlobal.Dispose(); } catch { }
                        if (oldSession != null && !ReferenceEquals(oldSession, oldGlobal))
                            try { oldSession.Dispose(); } catch { }

                        nextReceiver.Start();
                        lock (sessionGate)
                        {
                            activeVideoReceiver = nextReceiver;
                            session.VideoReceiver = nextReceiver;
                        }

                        Dictionary<string, object> reply = new Dictionary<string, object>
                        {
                            { "streams", new object[]
                                {
                                    new Dictionary<string, object>
                                    {
                                        { "type", 110 },
                                        { "dataPort", dataPort }
                                    }
                                }
                            }
                        };
                        respHeaders["Content-Type"] = "application/x-apple-binary-plist";
                        respBody = BinaryPlistCodec.EncodeBinary(reply);
                    }
                    else if (streamType == 96)
                    {
                        Dictionary<string, object> reply = new Dictionary<string, object>
                        {
                            { "streams", new object[]
                                {
                                    new Dictionary<string, object>
                                    {
                                        { "type", 96 },
                                        { "controlPort", 7002 },
                                        { "dataPort", 7003 }
                                    }
                                }
                            }
                        };
                        respHeaders["Content-Type"] = "application/x-apple-binary-plist";
                        respBody = BinaryPlistCodec.EncodeBinary(reply);
                    }
                }
                else
                {
                    object raw;
                    if (plist.TryGetValue("ekey", out raw) && raw is byte[])
                    {
                        session.AesKey = (byte[])raw;
                        session.DecryptedAesKey = null;
                    }
                    if (plist.TryGetValue("eiv", out raw) && raw is byte[]) session.AesIv = (byte[])raw;
                    Dictionary<string, object> reply = new Dictionary<string, object>
                    {
                        { "timingPort", raopPort },
                        { "eventPort", raopPort }
                    };
                    respHeaders["Content-Type"] = "application/x-apple-binary-plist";
                    respBody = BinaryPlistCodec.EncodeBinary(reply);
                }
                return;
            }
            if (method == "RECORD")
            {
                respHeaders["Audio-Latency"] = "0";
                return;
            }
            if (method == "GET_PARAMETER")
            {
                string req = Encoding.ASCII.GetString(body);
                if (req.IndexOf("volume", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    respHeaders["Content-Type"] = "text/parameters";
                    respBody = Encoding.ASCII.GetBytes("volume: 1.000000\r\n");
                }
                return;
            }
            if (method == "TEARDOWN")
            {
                bool teardownVideo = true;
                if (body != null && body.Length > 0)
                {
                    try
                    {
                        Dictionary<string, object> tdPlist = BinaryPlistCodec.Decode(body) as Dictionary<string, object>;
                        object rawTdStreams;
                        if (tdPlist != null && tdPlist.TryGetValue("streams", out rawTdStreams))
                        {
                            IEnumerable tdStreams = rawTdStreams as IEnumerable;
                            if (tdStreams != null)
                            {
                                bool hasAny = false;
                                bool hasVideo = false;
                                foreach (object item in tdStreams)
                                {
                                    Dictionary<string, object> entry = item as Dictionary<string, object>;
                                    if (entry != null && entry.ContainsKey("type"))
                                    {
                                        hasAny = true;
                                        if (Convert.ToInt64(entry["type"]) == 110) hasVideo = true;
                                    }
                                }
                                if (hasAny && !hasVideo) teardownVideo = false;
                            }
                        }
                    }
                    catch { }
                }
                if (teardownVideo)
                {
                    AirPlayVideoReceiver toDispose = null;
                    lock (sessionGate)
                    {
                        toDispose = session.VideoReceiver ?? activeVideoReceiver;
                        session.VideoReceiver = null;
                        if (ReferenceEquals(activeVideoReceiver, toDispose)) activeVideoReceiver = null;
                    }
                    if (toDispose != null)
                    {
                        try { toDispose.Dispose(); } catch { }
                        if (onConnectionChanged != null) onConnectionChanged(false, "");
                    }
                }
                return;
            }
        }

        private static AesCtr128 CreatePairVerifyCipher(byte[] ecdhShared)
        {
            byte[] keyHash = AirPlayCrypto.Sha512Concat(Encoding.UTF8.GetBytes("Pair-Verify-AES-Key"), ecdhShared);
            byte[] ivHash = AirPlayCrypto.Sha512Concat(Encoding.UTF8.GetBytes("Pair-Verify-AES-IV"), ecdhShared);
            byte[] key = new byte[16];
            byte[] iv = new byte[16];
            Buffer.BlockCopy(keyHash, 0, key, 0, 16);
            Buffer.BlockCopy(ivHash, 0, iv, 0, 16);
            return new AesCtr128(key, iv);
        }

        private static bool ReadMessage(Stream stream, out string requestLine, out Dictionary<string, string> headers, out byte[] body)
        {
            requestLine = "";
            headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            body = new byte[0];

            MemoryStream headerMem = new MemoryStream();
            int match = 0;
            while (true)
            {
                int b = stream.ReadByte();
                if (b < 0) return false;
                headerMem.WriteByte((byte)b);
                if ((match == 0 && b == '\r') || (match == 1 && b == '\n') || (match == 2 && b == '\r') || (match == 3 && b == '\n'))
                    match++;
                else
                    match = b == '\r' ? 1 : 0;
                if (match == 4) break;
                if (headerMem.Length > 65536) return false;
            }

            string headerText = Encoding.ASCII.GetString(headerMem.ToArray());
            string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
            if (lines.Length == 0) return false;
            requestLine = lines[0].Trim();
            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                if (colon <= 0) continue;
                headers[lines[i].Substring(0, colon).Trim()] = lines[i].Substring(colon + 1).Trim();
            }

            int contentLength = 0;
            string cl;
            if (headers.TryGetValue("Content-Length", out cl)) Int32.TryParse(cl, out contentLength);
            if (contentLength > 0 && contentLength <= 16 * 1024 * 1024)
            {
                body = new byte[contentLength];
                int got = 0;
                while (got < contentLength)
                {
                    int r = stream.Read(body, got, contentLength - got);
                    if (r <= 0) return false;
                    got += r;
                }
            }
            return true;
        }

        private static void WriteResponse(Stream stream, string protocol, int status, string statusText,
            Dictionary<string, string> headers, byte[] body)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append(protocol).Append(' ').Append(status).Append(' ').Append(statusText).Append("\r\n");
            if (body.Length > 0) headers["Content-Length"] = body.Length.ToString();
            foreach (KeyValuePair<string, string> h in headers)
                sb.Append(h.Key).Append(": ").Append(h.Value).Append("\r\n");
            sb.Append("\r\n");
            byte[] headBytes = Encoding.ASCII.GetBytes(sb.ToString());
            stream.Write(headBytes, 0, headBytes.Length);
            if (body.Length > 0) stream.Write(body, 0, body.Length);
            stream.Flush();
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            stopEvent.Set();
            foreach (TcpListener l in listeners) { try { l.Stop(); } catch { } }
            lock (sessionGate)
            {
                try { if (activeVideoReceiver != null) activeVideoReceiver.Dispose(); } catch { }
                activeVideoReceiver = null;
                foreach (AirPlaySessionState s in sessions.Values)
                    try { if (s.VideoReceiver != null) s.VideoReceiver.Dispose(); } catch { }
                sessions.Clear();
            }
            foreach (Thread t in threads) { try { t.Join(500); } catch { } }
            try { stopEvent.Dispose(); } catch { }
        }
    }
}
