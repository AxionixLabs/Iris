using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    /// <summary>
    /// 管理独立的 Iris.AirPlay.exe 驱动包进程并通过本机回环桥接接收 H.264 帧，
    /// 复用现有 WebCodecs 预览画布与 PhoneMonitorService 分段录屏链路。
    /// </summary>
    internal sealed class AirPlayMirrorSession : IDisposable
    {
        private readonly object gate = new object();
        private readonly string executablePath;
        private readonly string serial;
        private readonly string displayName;
        private readonly Action<Process> processTracker;
        private readonly Action<ScrcpyVideoPacket> packetReceived;
        private readonly Action<ScrcpyStreamState> stateChanged;
        private readonly ScrcpyStreamState state;
        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private TcpListener bridgeListener;
        private volatile TcpClient bridgeClient;
        private volatile Process airPlayProcess;
        private Thread worker;
        private volatile bool stopping;
        private readonly object replayGate = new object();
        private ScrcpyVideoPacket cachedConfig;
        private readonly List<ScrcpyVideoPacket> cachedGop = new List<ScrcpyVideoPacket>();
        private int cachedGopBytes;
        private bool cachedGopOverflow;

        internal ScrcpyStreamState State { get { lock (gate) return state.Copy(); } }

        internal List<ScrcpyVideoPacket> GetReplayPackets()
        {
            List<ScrcpyVideoPacket> list = new List<ScrcpyVideoPacket>();
            lock (replayGate)
            {
                if (cachedConfig != null) list.Add(cachedConfig);
                if (!cachedGopOverflow && cachedGop.Count > 0) list.AddRange(cachedGop);
            }
            return list;
        }

        private void RecordReplayPacket(ScrcpyVideoPacket packet)
        {
            if (packet == null || packet.Data == null || packet.Data.Length == 0) return;
            lock (replayGate)
            {
                if (packet.IsConfig)
                {
                    cachedConfig = packet;
                    return;
                }
                if (packet.IsKeyFrame)
                {
                    cachedGop.Clear();
                    cachedGop.Add(packet);
                    cachedGopBytes = packet.Data.Length;
                    cachedGopOverflow = false;
                    return;
                }
                if (cachedGopOverflow || cachedGop.Count == 0) return;
                if (cachedGop.Count >= 120 || cachedGopBytes + packet.Data.Length > 8 * 1024 * 1024)
                {
                    cachedGop.Clear();
                    cachedGopBytes = 0;
                    cachedGopOverflow = true;
                    return;
                }
                cachedGop.Add(packet);
                cachedGopBytes += packet.Data.Length;
            }
        }

        internal static string UserInstallDirectory(string localDataDirectory)
        {
            return Path.Combine(localDataDirectory ?? "", "Tools", "ios-pack");
        }

        internal static string FindExecutable(string localDataDirectory)
        {
            // iOS 作为独立可卸载补丁包：仅从用户安装目录加载，卸载后立即可用性归零。
            if (String.IsNullOrWhiteSpace(localDataDirectory)) return "";
            string dir = UserInstallDirectory(localDataDirectory);
            string exePath = Path.Combine(dir, "Iris.AirPlay.exe");
            string manifestPath = Path.Combine(dir, "manifest.json");
            return File.Exists(exePath) && File.Exists(manifestPath) ? exePath : "";
        }

        internal AirPlayMirrorSession(string executablePath, string serial, string displayName,
            Action<Process> processTracker, Action<ScrcpyVideoPacket> packetReceived,
            Action<ScrcpyStreamState> stateChanged)
        {
            this.executablePath = executablePath;
            this.serial = serial;
            this.displayName = String.IsNullOrWhiteSpace(displayName) ? "Iris" : displayName;
            this.processTracker = processTracker;
            this.packetReceived = packetReceived;
            this.stateChanged = stateChanged;
            this.state = new ScrcpyStreamState
            {
                Active = true,
                Ready = false,
                Serial = serial,
                DeviceName = this.displayName,
                Backend = "airplay-stream",
                Codec = "avc1.42E01E"
            };
        }

        internal void Start()
        {
            bridgeListener = new TcpListener(IPAddress.Loopback, 0);
            bridgeListener.Start(1);
            int bridgePort = ((IPEndPoint)bridgeListener.LocalEndpoint).Port;

            ProcessStartInfo info = new ProcessStartInfo
            {
                FileName = executablePath,
                Arguments = "--name \"" + displayName.Replace("\"", "") + "\" --bridge-port " + bridgePort,
                WorkingDirectory = Path.GetDirectoryName(executablePath) ?? "",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true
            };
            Process process = new Process { StartInfo = info };
            process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (!String.IsNullOrWhiteSpace(args.Data))
                    NativeLog.Write("airplay sidecar stderr: " + args.Data);
            };
            if (!process.Start())
                throw new InvalidOperationException("无法启动 iOS AirPlay 投屏驱动包");
            if (processTracker != null) processTracker(process);
            process.BeginErrorReadLine();
            airPlayProcess = process;

            worker = new Thread(RunBridgeLoop)
            {
                IsBackground = true,
                Name = "Iris AirPlay bridge"
            };
            worker.Start();
            PublishState();
        }

        private void RunBridgeLoop()
        {
            try
            {
                DateTime deadline = DateTime.UtcNow.AddSeconds(8);
                while (!stopping && !bridgeListener.Pending())
                {
                    if (airPlayProcess != null && airPlayProcess.HasExited)
                        throw new IOException("AirPlay 驱动进程已退出（代码 " + airPlayProcess.ExitCode + "）");
                    if (DateTime.UtcNow > deadline)
                        throw new TimeoutException("等待 AirPlay 驱动进程建立连接超时");
                    Thread.Sleep(25);
                }
                if (stopping) return;

                TcpClient client = bridgeListener.AcceptTcpClient();
                client.NoDelay = true;
                bridgeClient = client;
                using (client)
                using (NetworkStream stream = client.GetStream())
                {
                    byte[] header = new byte[21];
                    while (!stopping)
                    {
                        if (!ReadExact(stream, header, 0, 21)) break;
                        byte type = header[0];
                        long ptsUs = BitConverter.ToInt64(header, 1);
                        int width = BitConverter.ToInt32(header, 9);
                        int height = BitConverter.ToInt32(header, 13);
                        int length = BitConverter.ToInt32(header, 17);
                        if (length < 0 || length > 16 * 1024 * 1024) break;
                        byte[] payload = new byte[length];
                        if (length > 0 && !ReadExact(stream, payload, 0, length)) break;

                        if (type == 0)
                        {
                            HandleStatePayload(payload);
                        }
                        else if (type == 1 || type == 2 || type == 3)
                        {
                            bool isConfig = type == 1;
                            bool stateDirty = false;
                            string codec;
                            lock (gate)
                            {
                                if (isConfig)
                                {
                                    string detected = DetectAvcCodec(payload);
                                    if (detected.Length > 0 && detected != state.Codec)
                                    {
                                        state.Codec = detected;
                                        stateDirty = true;
                                    }
                                }
                                codec = String.IsNullOrEmpty(state.Codec) ? "avc1.42E01E" : state.Codec;
                                if (width > 0 && height > 0 && (state.Width != width || state.Height != height))
                                {
                                    state.Width = width;
                                    state.Height = height;
                                    stateDirty = true;
                                }
                                if (!state.Ready)
                                {
                                    state.Ready = true;
                                    state.Error = "";
                                    stateDirty = true;
                                }
                            }
                            if (stateDirty) PublishState();
                            ScrcpyVideoPacket videoPacket = new ScrcpyVideoPacket
                            {
                                Data = payload,
                                PresentationTimeUs = ptsUs,
                                IsConfig = isConfig,
                                IsKeyFrame = type == 2,
                                Width = width > 0 ? width : state.Width,
                                Height = height > 0 ? height : state.Height,
                                Codec = codec
                            };
                            RecordReplayPacket(videoPacket);
                            if (packetReceived != null)
                            {
                                packetReceived(videoPacket);
                            }
                        }
                    }
                }
            }
            catch (Exception exception)
            {
                if (!stopping)
                {
                    NativeLog.Write("airplay mirror bridge stopped: " + exception.Message);
                    lock (gate)
                    {
                        state.Ready = false;
                        state.Error = exception.Message;
                    }
                    PublishState();
                }
            }
            finally
            {
                lock (gate)
                {
                    state.Active = false;
                    state.Ready = false;
                }
                if (!stopping) PublishState();
            }
        }

        private void HandleStatePayload(byte[] payload)
        {
            try
            {
                string json = Encoding.UTF8.GetString(payload);
                Dictionary<string, object> data = serializer.DeserializeObject(json) as Dictionary<string, object>;
                if (data == null) return;
                object raw;
                bool ready = data.TryGetValue("ready", out raw) && JsonUtil.BoolValue(raw, false);
                string error = data.TryGetValue("error", out raw) ? JsonUtil.StringValue(raw, "") : "";
                string name = data.TryGetValue("display_name", out raw) ? JsonUtil.StringValue(raw, "") : "";
                lock (gate)
                {
                    state.Ready = ready;
                    state.Error = error;
                    if (name.Length > 0) state.DeviceName = name;
                }
                if (!ready)
                {
                    lock (replayGate)
                    {
                        cachedConfig = null;
                        cachedGop.Clear();
                        cachedGopBytes = 0;
                        cachedGopOverflow = false;
                    }
                }
                PublishState();
            }
            catch { }
        }

        private void PublishState()
        {
            Action<ScrcpyStreamState> handler = stateChanged;
            if (handler == null) return;
            try { handler(State); } catch { }
        }

        private static string DetectAvcCodec(byte[] data)
        {
            if (data == null || data.Length < 8) return "";
            for (int i = 0; i <= data.Length - 8; i++)
            {
                int nal = -1;
                if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) nal = i + 3;
                else if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) nal = i + 4;
                if (nal >= 0 && nal + 3 < data.Length && (data[nal] & 0x1F) == 7)
                {
                    return "avc1." + data[nal + 1].ToString("X2") + data[nal + 2].ToString("X2") + data[nal + 3].ToString("X2");
                }
            }
            return "";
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

        internal void Shutdown()
        {
            Dispose();
        }

        public void Dispose()
        {
            if (stopping) return;
            stopping = true;
            try { if (bridgeClient != null) bridgeClient.Close(); } catch { }
            try { if (bridgeListener != null) bridgeListener.Stop(); } catch { }
            Process proc = airPlayProcess;
            airPlayProcess = null;
            if (proc != null)
            {
                try { if (!proc.HasExited) proc.Kill(); } catch { }
                try { proc.Dispose(); } catch { }
            }
            try { if (worker != null && worker != Thread.CurrentThread) worker.Join(1500); } catch { }
        }
    }
}
