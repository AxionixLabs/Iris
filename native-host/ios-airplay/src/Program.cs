using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using AirPlay;

namespace Iris.AirPlay
{
    internal static class Program
    {
        private static readonly object WriteGate = new object();

        private static int Main(string[] args)
        {
            string displayName = "Iris (" + Environment.MachineName + ")";
            int bridgePort = 0;
            int airPlayPort = 7000;
            int raopPort = 5000;
            int dataPort = 7100;
            bool selfTest = false;
            bool verbose = false;

            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (arg == "--self-test") { selfTest = true; continue; }
                if (arg == "--verbose") { verbose = true; continue; }
                if (i + 1 >= args.Length) continue;
                if (arg == "--name") displayName = args[++i];
                else if (arg == "--bridge-port") Int32.TryParse(args[++i], out bridgePort);
                else if (arg == "--airplay-port") Int32.TryParse(args[++i], out airPlayPort);
                else if (arg == "--raop-port") Int32.TryParse(args[++i], out raopPort);
                else if (arg == "--data-port") Int32.TryParse(args[++i], out dataPort);
            }

            if (selfTest)
            {
                return RunSelfTest();
            }

            TcpClient bridgeClient = null;
            NetworkStream bridgeStream = null;
            if (bridgePort > 0)
            {
                bridgeClient = new TcpClient();
                bridgeClient.NoDelay = true;
                bridgeClient.Connect("127.0.0.1", bridgePort);
                bridgeStream = bridgeClient.GetStream();
            }

            string mac = ResolveDeviceMac();
            byte[] seed = ComputeDeterministicSeed(mac);
            byte[] pubKey = AirPlayCrypto.Ed25519PublicKeyFromSeed(seed);
            string pubHex = BytesToHex(pubKey);
            string piGuid = ComputeDeterministicGuid(mac);

            Action<byte, long, int, int, byte[]> sendPacket = delegate(byte type, long ptsUs, int width, int height, byte[] payload)
            {
                if (bridgeStream == null) return;
                lock (WriteGate)
                {
                    try
                    {
                        byte[] header = new byte[21];
                        header[0] = type;
                        WriteInt64LE(header, 1, ptsUs);
                        WriteInt32LE(header, 9, width);
                        WriteInt32LE(header, 13, height);
                        WriteInt32LE(header, 17, payload.Length);
                        bridgeStream.Write(header, 0, header.Length);
                        if (payload.Length > 0) bridgeStream.Write(payload, 0, payload.Length);
                        bridgeStream.Flush();
                    }
                    catch { }
                }
            };

            JavaScriptSerializer serializer = new JavaScriptSerializer();
            Action<bool, string> sendState = delegate(bool connected, string error)
            {
                Dictionary<string, object> state = new Dictionary<string, object>
                {
                    { "ready", connected },
                    { "client_connected", connected },
                    { "display_name", displayName },
                    { "airplay_port", airPlayPort },
                    { "error", error ?? "" }
                };
                byte[] json = Encoding.UTF8.GetBytes(serializer.Serialize(state));
                sendPacket(0, 0, 0, 0, json);
            };

            ManualResetEvent exitEvent = new ManualResetEvent(false);
            Console.CancelKeyPress += delegate(object s, ConsoleCancelEventArgs e) { e.Cancel = true; exitEvent.Set(); };

            if (bridgeStream != null)
            {
                Thread watchBridge = new Thread(delegate()
                {
                    try
                    {
                        byte[] b = new byte[1];
                        while (bridgeStream.Read(b, 0, 1) > 0) { }
                    }
                    catch { }
                    exitEvent.Set();
                })
                { IsBackground = true };
                watchBridge.Start();
            }

            try
            {
                using (MdnsResponder mdns = new MdnsResponder(displayName, mac, pubHex, piGuid, airPlayPort, raopPort, verbose))
                {
                    Action<bool, string> onConnectionChanged = delegate(bool connected, string error)
                    {
                        sendState(connected, error);
                        // 息屏或主动断开后立即续播一次 mDNS，让 iPhone 唤醒后控制中心能立刻重新发现并重连
                        if (!connected)
                        {
                            ThreadPool.QueueUserWorkItem(delegate { mdns.AnnounceNow(); });
                        }
                    };
                    using (AirPlayRtspServer rtsp = new AirPlayRtspServer(airPlayPort, raopPort, dataPort, mac,
                        seed, pubKey, pubHex, sendPacket, onConnectionChanged, verbose))
                    {
                        rtsp.Start();
                        mdns.Start();
                        sendState(false, "");
                        Console.WriteLine("IRIS_AIRPLAY_READY name=" + displayName + " port=" + airPlayPort);
                        exitEvent.WaitOne();
                    }
                }
                return 0;
            }
            catch (Exception ex)
            {
                sendState(false, ex.Message);
                Console.Error.WriteLine("IRIS_AIRPLAY_ERROR " + ex.Message);
                return 1;
            }
            finally
            {
                try { if (bridgeClient != null) bridgeClient.Close(); } catch { }
                try { exitEvent.Dispose(); } catch { }
            }
        }

        private static int RunSelfTest()
        {
            // 1. RFC 7748 X25519 official test vector
            byte[] aPriv = HexToBytes("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a");
            byte[] aPubExpected = HexToBytes("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a");
            byte[] aPubActual = AirPlayCrypto.X25519PublicFromPrivate(aPriv);
            if (!BytesEqual(aPubExpected, aPubActual)) { Console.Error.WriteLine("X25519_PUB_FAIL"); return 2; }

            byte[] bPriv = HexToBytes("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb");
            byte[] bPub = AirPlayCrypto.X25519PublicFromPrivate(bPriv);
            byte[] sharedExpected = HexToBytes("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742");
            byte[] sharedActual = AirPlayCrypto.X25519(aPriv, bPub);
            if (!BytesEqual(sharedExpected, sharedActual)) { Console.Error.WriteLine("X25519_ECDH_FAIL"); return 3; }

            // 2. RFC 8032 Ed25519 official test vector #1 (empty message)
            byte[] edSeed = HexToBytes("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60");
            byte[] edPubExpected = HexToBytes("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
            byte[] edPubActual = AirPlayCrypto.Ed25519PublicKeyFromSeed(edSeed);
            if (!BytesEqual(edPubExpected, edPubActual)) { Console.Error.WriteLine("ED25519_PUB_FAIL"); return 4; }

            byte[] edSigExpected = HexToBytes("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b");
            byte[] edSigActual = AirPlayCrypto.Ed25519Sign(new byte[0], edSeed);
            if (!BytesEqual(edSigExpected, edSigActual)) { Console.Error.WriteLine("ED25519_SIGN_FAIL"); return 5; }
            if (!AirPlayCrypto.Ed25519Verify(edSigActual, new byte[0], edPubActual)) { Console.Error.WriteLine("ED25519_VERIFY_FAIL"); return 6; }

            // 3. AES-128-CTR continuous stream check
            byte[] key = new byte[16];
            byte[] iv = new byte[16];
            for (int i = 0; i < 16; i++) { key[i] = (byte)i; iv[i] = (byte)(i + 16); }
            byte[] plain = Encoding.UTF8.GetBytes("Iris AirPlay Mirroring Stream Self Test Payload 1234567890!");
            byte[] c1;
            using (AesCtr128 enc = new AesCtr128(key, iv)) c1 = enc.Transform(plain);
            byte[] d1 = new byte[c1.Length];
            Buffer.BlockCopy(c1, 0, d1, 0, c1.Length);
            using (AesCtr128 dec = new AesCtr128(key, iv))
            {
                // 分段解密（模拟跨包边界 7 字节 + 13 字节 + 剩余字节）
                dec.TransformInPlace(d1, 0, 7);
                dec.TransformInPlace(d1, 7, 13);
                dec.TransformInPlace(d1, 20, d1.Length - 20);
            }
            if (!BytesEqual(plain, d1)) { Console.Error.WriteLine("AES_CTR_FAIL"); return 7; }

            // 4. FairPlay OmgHax embedded resource tables check
            OmgHax hax = new OmgHax();
            byte[] dummyMsg3 = new byte[164];
            byte[] dummyEkey = new byte[72];
            byte[] keyOut = new byte[16];
            hax.DecryptAesKey(dummyMsg3, dummyEkey, keyOut);

            // 5. BinaryPlistCodec round-trip check
            Dictionary<string, object> plist = new Dictionary<string, object>
            {
                { "model", "AppleTV5,3" },
                { "vv", 2 },
                { "keepAliveLowPower", true },
                { "pk", edPubActual },
                { "streams", new object[] { new Dictionary<string, object> { { "type", 110 }, { "dataPort", 7100 } } } }
            };
            byte[] bplist = BinaryPlistCodec.EncodeBinary(plist);
            Dictionary<string, object> decoded = BinaryPlistCodec.Decode(bplist) as Dictionary<string, object>;
            if (decoded == null || Convert.ToString(decoded["model"]) != "AppleTV5,3" || Convert.ToInt64(decoded["vv"]) != 2)
            {
                Console.Error.WriteLine("BPLIST_FAIL");
                return 8;
            }

            Console.WriteLine("IRIS_AIRPLAY_SELFTEST_OK");
            return 0;
        }

        private static string ResolveDeviceMac()
        {
            try
            {
                foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback || nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;
                    byte[] bytes = nic.GetPhysicalAddress().GetAddressBytes();
                    if (bytes != null && bytes.Length == 6)
                        return String.Join(":", bytes.Select(b => b.ToString("X2")).ToArray());
                }
            }
            catch { }
            return "78:7B:8A:BD:C9:4D";
        }

        private static byte[] ComputeDeterministicSeed(string mac)
        {
            byte[] hash = AirPlayCrypto.Sha512(Encoding.UTF8.GetBytes("Iris.AirPlay.Ed25519." + mac));
            byte[] seed = new byte[32];
            Buffer.BlockCopy(hash, 0, seed, 0, 32);
            return seed;
        }

        private static string ComputeDeterministicGuid(string mac)
        {
            byte[] hash = AirPlayCrypto.Sha512(Encoding.UTF8.GetBytes("Iris.AirPlay.PI." + mac));
            byte[] g = new byte[16];
            Buffer.BlockCopy(hash, 0, g, 0, 16);
            return new Guid(g).ToString("D");
        }

        private static string BytesToHex(byte[] bytes)
        {
            StringBuilder sb = new StringBuilder(bytes.Length * 2);
            for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2"));
            return sb.ToString();
        }

        private static byte[] HexToBytes(string hex)
        {
            byte[] b = new byte[hex.Length / 2];
            for (int i = 0; i < b.Length; i++) b[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
            return b;
        }

        private static bool BytesEqual(byte[] a, byte[] b)
        {
            if (a == null || b == null || a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
            return true;
        }

        private static void WriteInt32LE(byte[] b, int o, int v)
        {
            b[o] = (byte)(v & 0xFF);
            b[o + 1] = (byte)((v >> 8) & 0xFF);
            b[o + 2] = (byte)((v >> 16) & 0xFF);
            b[o + 3] = (byte)((v >> 24) & 0xFF);
        }

        private static void WriteInt64LE(byte[] b, int o, long v)
        {
            for (int i = 0; i < 8; i++) b[o + i] = (byte)((v >> (i * 8)) & 0xFF);
        }
    }
}
