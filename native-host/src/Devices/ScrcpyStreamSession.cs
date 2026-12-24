using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Iris.Native
{
    /// <summary>
    /// 表示从 scrcpy 视频通道解析出的单帧 H.264 数据包（配置帧或媒体帧）。
    /// </summary>
    internal sealed class ScrcpyVideoPacket
    {
        internal byte[] Data;
        internal long PresentationTimeUs;
        internal bool IsConfig;
        internal bool IsKeyFrame;
        internal int Width;
        internal int Height;
        internal string Codec;
    }

    /// <summary>
    /// 表示内嵌 scrcpy 实时投屏流会话的当前连接与分辨率状态快照。
    /// </summary>
    internal sealed class ScrcpyStreamState
    {
        internal bool Active;
        internal bool Ready;
        internal string Serial = "";
        internal string DeviceName = "";
        internal string Backend = "scrcpy-stream";
        internal string Error = "";
        internal int Width;
        internal int Height;
        internal string Codec = "";

        internal Dictionary<string, object> ToDictionary(bool ok)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok },
                { "active", Active },
                { "ready", Ready },
                { "serial", Serial },
                { "device_name", DeviceName },
                { "backend", String.IsNullOrEmpty(Backend) ? "scrcpy-stream" : Backend },
                { "error", Error },
                { "width", Width },
                { "height", Height },
                { "codec", Codec }
            };
        }

        internal ScrcpyStreamState Copy()
        {
            return new ScrcpyStreamState
            {
                Active = Active,
                Ready = Ready,
                Serial = Serial,
                DeviceName = DeviceName,
                Backend = Backend,
                Error = Error,
                Width = Width,
                Height = Height,
                Codec = Codec
            };
        }
    }

    /// <summary>
    /// 管理内嵌实时投屏的 scrcpy-server 生命周期、ADB 端口转发、视频/控制双通道 TCP 流解析以及设备触控按键指令下发。
    /// </summary>
    internal sealed class ScrcpyStreamSession : IDisposable
    {
        // 旧版 scrcpy 视频包头标志位与 PTS 掩码（高 2 位分别表示 Config 帧和关键帧）。
        private const ulong LegacyPacketFlagConfig = 1UL << 63;
        private const ulong LegacyPacketFlagKeyFrame = 1UL << 62;
        private const ulong LegacyPacketPtsMask = (1UL << 62) - 1;
        // 新版会话协议视频包头标志位：最高位标识分辨率变更会话包，其余标志位依次后移。
        private const ulong SessionPacketFlag = 1UL << 63;
        private const ulong SessionProtocolPacketFlagConfig = 1UL << 62;
        private const ulong SessionProtocolPacketFlagKeyFrame = 1UL << 61;
        private const ulong SessionProtocolPacketPtsMask = (1UL << 61) - 1;
        // 防御性上限，防止协议失步或异常数据时分配超大缓冲区或解析出非法宽高。
        private const int MaxPacketSize = 16 * 1024 * 1024;
        private const int MaxVideoDimension = 16384;
        private const int ProtocolAttemptCount = 2;
        private const byte ControlInjectKeycode = 0;
        private const byte ControlInjectText = 1;
        private const byte ControlInjectTouch = 2;
        private const byte ControlBackOrScreenOn = 4;
        private const byte ControlSetDisplayPower = 10;

        private readonly object gate = new object();
        private readonly object controlGate = new object();
        private readonly string adbPath;
        private readonly string scrcpyPath;
        private readonly string serial;
        private readonly Action<Process> processTracker;
        private readonly Action<ScrcpyVideoPacket> packetReceived;
        private readonly Action<ScrcpyStreamState> stateChanged;
        private readonly ScrcpyStreamState state;
        private Thread worker;
        private volatile TcpClient videoClient;
        private volatile TcpClient controlClient;
        private volatile Process serverProcess;
        private int localPort;
        private volatile bool stopping;

        private sealed class VideoProtocolMetadata
        {
            internal int Width;
            internal int Height;
            internal bool UsesSessionPackets;
        }

        internal ScrcpyStreamSession(string adbPath, string scrcpyPath, string serial,
            Action<Process> processTracker, Action<ScrcpyVideoPacket> packetReceived,
            Action<ScrcpyStreamState> stateChanged)
        {
            this.adbPath = adbPath;
            this.scrcpyPath = scrcpyPath;
            this.serial = serial;
            this.processTracker = processTracker;
            this.packetReceived = packetReceived;
            this.stateChanged = stateChanged;
            state = new ScrcpyStreamState { Active = true, Serial = serial };
        }

        internal ScrcpyStreamState State
        {
            get { lock (gate) return state.Copy(); }
        }

        internal void Start()
        {
            lock (gate)
            {
                if (worker != null) return;
                worker = new Thread(Run);
                worker.IsBackground = true;
                worker.Name = "Iris scrcpy stream";
                worker.Start();
            }
            PublishState();
        }

        /// <summary>
        /// 构造并发送 scrcpy 触控注入控制消息（32 字节大端序），坐标与压力值按协议要求钳位并缩放。
        /// </summary>
        internal bool SendTouch(int action, ulong pointerId, int x, int y, int screenWidth,
            int screenHeight, double pressure, int buttons)
        {
            if (action < 0 || action > 3 || screenWidth <= 0 || screenHeight <= 0) return false;
            byte[] message = new byte[32];
            message[0] = ControlInjectTouch;
            message[1] = (byte)action;
            WriteUInt64(message, 2, pointerId);
            WriteUInt32(message, 10, (uint)Math.Max(0, Math.Min(screenWidth - 1, x)));
            WriteUInt32(message, 14, (uint)Math.Max(0, Math.Min(screenHeight - 1, y)));
            WriteUInt16(message, 18, (ushort)Math.Min(UInt16.MaxValue, screenWidth));
            WriteUInt16(message, 20, (ushort)Math.Min(UInt16.MaxValue, screenHeight));
            WriteUInt16(message, 22, (ushort)Math.Round(Math.Max(0, Math.Min(1, pressure)) * UInt16.MaxValue));
            uint buttonMask = (uint)Math.Max(0, buttons);
            WriteUInt32(message, 24, action == 0 || action == 1 ? buttonMask : 0);
            WriteUInt32(message, 28, action == 1 || action == 3 ? 0 : buttonMask);
            return SendControl(message);
        }

        internal bool SendKey(int action, int keyCode, int repeat, int metaState)
        {
            if ((action != 0 && action != 1) || keyCode < 0) return false;
            byte[] message = new byte[14];
            message[0] = ControlInjectKeycode;
            message[1] = (byte)action;
            WriteUInt32(message, 2, (uint)keyCode);
            WriteUInt32(message, 6, (uint)Math.Max(0, repeat));
            WriteUInt32(message, 10, (uint)Math.Max(0, metaState));
            return SendControl(message);
        }

        internal bool SendText(string text)
        {
            byte[] content = Encoding.UTF8.GetBytes(text ?? "");
            if (content.Length == 0) return true;
            if (content.Length > 300) return false;
            byte[] message = new byte[5 + content.Length];
            message[0] = ControlInjectText;
            WriteUInt32(message, 1, (uint)content.Length);
            Buffer.BlockCopy(content, 0, message, 5, content.Length);
            return SendControl(message);
        }

        internal bool SendBack()
        {
            return SendControl(new byte[] { ControlBackOrScreenOn, 0 }) &&
                SendControl(new byte[] { ControlBackOrScreenOn, 1 });
        }

        internal bool SetDisplayPower(bool on)
        {
            return SendControl(new byte[] { ControlSetDisplayPower, on ? (byte)1 : (byte)0 });
        }

        public void Dispose()
        {
            Stop();
        }

        /// <summary>
        /// 快速关闭投屏通道与服务端进程但不等待后台线程退出，适用于需要立即释放或切换设备的非阻塞清理场景。
        /// </summary>
        internal void Shutdown()
        {
            stopping = true;
            CloseClient(videoClient);
            CloseClient(controlClient);
            Process process;
            lock (gate)
            {
                process = serverProcess;
                serverProcess = null;
                state.Active = false;
                state.Ready = false;
            }
            try { if (process != null && !process.HasExited) process.Kill(); } catch { }
        }

        /// <summary>
        /// 停止投屏会话、终止服务端进程并等待后台读取线程退出，随后发布最终的非活跃状态。
        /// </summary>
        internal void Stop()
        {
            stopping = true;
            CloseClient(videoClient);
            CloseClient(controlClient);
            Process process;
            Thread thread;
            lock (gate)
            {
                process = serverProcess;
                thread = worker;
                state.Active = false;
                state.Ready = false;
            }
            try
            {
                if (process != null && !process.HasExited)
                {
                    process.Kill();
                    process.WaitForExit(1200);
                }
            }
            catch { }
            if (thread != null && thread != Thread.CurrentThread)
            {
                try { thread.Join(1500); } catch { }
            }
            PublishState();
        }

        // 后台流会话主循环：遇到可重试的协议/流异常时自动清理重连一次，以提高瞬时连接抖动下的恢复能力。
        private void Run()
        {
            Exception failure = null;
            try
            {
                for (int attempt = 1; attempt <= ProtocolAttemptCount && !stopping; attempt++)
                {
                    try
                    {
                        RunStreamAttempt(attempt);
                        failure = null;
                        return;
                    }
                    catch (Exception exception)
                    {
                        failure = exception;
                        bool retry = IsRetryableProtocolFailure(exception) && attempt < ProtocolAttemptCount && !stopping;
                        NativeLog.Write("scrcpy stream attempt failed serial=" + serial +
                            " attempt=" + attempt + "/" + ProtocolAttemptCount +
                            " retry=" + retry.ToString().ToLowerInvariant() + ": " + exception);
                        CleanupAttempt();
                        if (!retry) break;
                        lock (gate)
                        {
                            state.Ready = false;
                            state.Error = "";
                            state.Width = 0;
                            state.Height = 0;
                        }
                        PublishState();
                        Thread.Sleep(180);
                    }
                }
                if (!stopping && failure != null)
                {
                    lock (gate) state.Error = FriendlyError(failure);
                    NativeLog.Write("scrcpy stream failed serial=" + serial + ": " + failure);
                }
            }
            finally
            {
                CleanupAttempt();
                lock (gate)
                {
                    state.Active = false;
                    state.Ready = false;
                }
                RemoveForward();
                PublishState();
            }
        }

        private void RunStreamAttempt(int attempt)
        {
            string version = GetScrcpyVersion();
            string serverPath = Path.Combine(Path.GetDirectoryName(scrcpyPath), "scrcpy-server");
            if (!File.Exists(serverPath)) throw new FileNotFoundException("未找到 scrcpy-server", serverPath);

            NativeLog.Write("scrcpy stream starting serial=" + serial + " version=" + version +
                " attempt=" + attempt + "/" + ProtocolAttemptCount);
            // 推送至独立的设备端路径，避免与外部桌面 scrcpy 窗口默认的 scrcpy-server.jar 相互覆盖或清理冲突。
            RunChecked(adbPath, DeviceArgs("push " + Quote(serverPath) + " /data/local/tmp/iris-scrcpy-server.jar"), 15000,
                "无法上传 scrcpy-server");
            ThrowIfStopping();
            string scid = CreateSessionId();
            string socketName = "scrcpy_" + scid;
            localPort = CreateForward(socketName);
            ThrowIfStopping();

            string serverArguments = DeviceArgs("shell CLASSPATH=/data/local/tmp/iris-scrcpy-server.jar app_process / " +
                "com.genymobile.scrcpy.Server " + version + " scid=" + scid +
                " log_level=warn audio=false control=true tunnel_forward=true max_size=1280" +
                " video_bit_rate=4000000 max_fps=30 clipboard_autosync=false cleanup=true");
            serverProcess = CreateProcess(adbPath, serverArguments, true);
            serverProcess.EnableRaisingEvents = true;
            serverProcess.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (!String.IsNullOrWhiteSpace(args.Data)) NativeLog.Write("scrcpy server: " + args.Data);
            };
            serverProcess.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (!String.IsNullOrWhiteSpace(args.Data)) NativeLog.Write("scrcpy server: " + args.Data);
            };
            if (!serverProcess.Start()) throw new InvalidOperationException("scrcpy server 启动失败");
            if (processTracker != null) processTracker(serverProcess);
            serverProcess.BeginErrorReadLine();
            serverProcess.BeginOutputReadLine();
            ThrowIfStopping();

            videoClient = ConnectVideoWithHandshake(localPort, 10000);
            ThrowIfStopping();
            NetworkStream video = videoClient.GetStream();
            controlClient = ConnectWithRetry(localPort, 5000);
            ThrowIfStopping();

            string deviceName = Encoding.UTF8.GetString(ReadExact(video, 64)).TrimEnd('\0');
            uint codecId = ReadUInt32(ReadExact(video, 4), 0);
            VideoProtocolMetadata metadata = ReadInitialVideoMetadata(video);
            int width = metadata.Width;
            int height = metadata.Height;
            if (codecId != 0x68323634)
                throw new NotSupportedException("实时画面仅支持 H.264 编码，scrcpy 返回编码 0x" +
                    codecId.ToString("X8", CultureInfo.InvariantCulture));

            lock (gate)
            {
                state.Ready = true;
                state.DeviceName = deviceName;
                state.Width = width;
                state.Height = height;
                state.Codec = "avc1.42E01E";
                state.Error = "";
            }
            NativeLog.Write("scrcpy stream ready serial=" + serial + " device=" + deviceName +
                " size=" + width + "x" + height + " protocol=" +
                (metadata.UsesSessionPackets ? "session" : "legacy"));
            PublishState();

            while (!stopping)
            {
                byte[] header = ReadExact(video, 12);
                ulong ptsAndFlags = ReadUInt64(header, 0);
                if (metadata.UsesSessionPackets && (ptsAndFlags & SessionPacketFlag) != 0)
                {
                    width = ReadBoundedProtocolInt(header, 4, MaxVideoDimension, "会话视频宽度");
                    height = ReadBoundedProtocolInt(header, 8, MaxVideoDimension, "会话视频高度");
                    lock (gate)
                    {
                        state.Width = width;
                        state.Height = height;
                    }
                    NativeLog.Write("scrcpy stream session serial=" + serial + " size=" + width + "x" + height);
                    PublishState();
                    continue;
                }
                int packetSize = ReadBoundedProtocolInt(header, 8, MaxPacketSize, "视频包长度");
                byte[] data = ReadExact(video, packetSize);
                ulong configFlag = metadata.UsesSessionPackets ? SessionProtocolPacketFlagConfig : LegacyPacketFlagConfig;
                ulong keyFrameFlag = metadata.UsesSessionPackets ? SessionProtocolPacketFlagKeyFrame : LegacyPacketFlagKeyFrame;
                ulong ptsMask = metadata.UsesSessionPackets ? SessionProtocolPacketPtsMask : LegacyPacketPtsMask;
                bool isConfig = (ptsAndFlags & configFlag) != 0;
                string codec = isConfig ? DetectAvcCodec(data) : State.Codec;
                if (isConfig && codec.Length > 0)
                {
                    lock (gate) state.Codec = codec;
                }
                if (packetReceived != null)
                {
                    packetReceived(new ScrcpyVideoPacket
                    {
                        Data = data,
                        PresentationTimeUs = (long)(ptsAndFlags & ptsMask),
                        IsConfig = isConfig,
                        IsKeyFrame = (ptsAndFlags & keyFrameFlag) != 0,
                        Width = width,
                        Height = height,
                        Codec = codec.Length > 0 ? codec : "avc1.42E01E"
                    });
                }
            }
        }

        // 根据初始元数据首字段最高位判断是否启用了新版会话协议（支持流中途下发分辨率变更包），兼容不同版本 scrcpy-server。
        private static VideoProtocolMetadata ReadInitialVideoMetadata(Stream video)
        {
            byte[] firstField = ReadExact(video, 4);
            uint firstValue = ReadUInt32(firstField, 0);
            if ((firstValue & 0x80000000U) != 0)
            {
                byte[] dimensions = ReadExact(video, 8);
                return new VideoProtocolMetadata
                {
                    Width = ReadBoundedProtocolInt(dimensions, 0, MaxVideoDimension, "会话视频宽度"),
                    Height = ReadBoundedProtocolInt(dimensions, 4, MaxVideoDimension, "会话视频高度"),
                    UsesSessionPackets = true
                };
            }
            return new VideoProtocolMetadata
            {
                Width = ReadBoundedProtocolInt(firstField, 0, MaxVideoDimension, "视频宽度"),
                Height = ReadBoundedProtocolInt(ReadExact(video, 4), 0, MaxVideoDimension, "视频高度"),
                UsesSessionPackets = false
            };
        }

        private void CleanupAttempt()
        {
            TcpClient video = videoClient;
            TcpClient control = controlClient;
            videoClient = null;
            controlClient = null;
            CloseClient(video);
            CloseClient(control);
            StopServerProcess();
            RemoveForward();
        }

        private static bool IsRetryableProtocolFailure(Exception exception)
        {
            return exception is InvalidDataException || exception is EndOfStreamException || exception is OverflowException;
        }

        // 通过独立的控制通道锁串行写入控制包，避免并发发送触控/按键消息时在同一个 TCP 流上发生字节交错。
        private bool SendControl(byte[] message)
        {
            lock (controlGate)
            {
                try
                {
                    TcpClient client = controlClient;
                    if (stopping || client == null || !client.Connected) return false;
                    NetworkStream stream = client.GetStream();
                    stream.Write(message, 0, message.Length);
                    stream.Flush();
                    return true;
                }
                catch (Exception exception)
                {
                    if (!stopping) NativeLog.Write("scrcpy control send failed: " + exception.Message);
                    return false;
                }
            }
        }

        private void PublishState()
        {
            if (stateChanged == null) return;
            try { stateChanged(State); } catch { }
        }

        private void ThrowIfStopping()
        {
            if (stopping) throw new OperationCanceledException();
        }

        private void StopServerProcess()
        {
            Process process = serverProcess;
            serverProcess = null;
            if (process == null) return;
            try
            {
                if (!process.HasExited && !process.WaitForExit(700))
                {
                    process.Kill();
                    process.WaitForExit(1200);
                }
            }
            catch { try { if (!process.HasExited) process.Kill(); } catch { } }
            try { process.Dispose(); } catch { }
        }

        private string GetScrcpyVersion()
        {
            CommandOutput result = RunCommand(scrcpyPath, "--version", 5000);
            Match match = Regex.Match((result.Output ?? "") + "\n" + (result.Error ?? ""), @"scrcpy\s+([0-9]+(?:\.[0-9]+){1,3})", RegexOptions.IgnoreCase);
            if (!match.Success) throw new InvalidOperationException("无法识别 scrcpy 版本");
            return match.Groups[1].Value;
        }

        private void RemoveForward()
        {
            int port = Interlocked.Exchange(ref localPort, 0);
            if (port <= 0) return;
            try { RunCommand(adbPath, DeviceArgs("forward --remove tcp:" + port), 4000); } catch { }
        }

        private string DeviceArgs(string arguments)
        {
            return "-s " + Quote(serial) + " " + arguments;
        }

        private static TcpClient ConnectWithRetry(int port, int timeoutMs)
        {
            Stopwatch watch = Stopwatch.StartNew();
            Exception last = null;
            while (watch.ElapsedMilliseconds < timeoutMs)
            {
                TcpClient client = new TcpClient();
                try
                {
                    IAsyncResult pending = client.BeginConnect(IPAddress.Loopback, port, null, null);
                    bool completed;
                    using (WaitHandle waitHandle = pending.AsyncWaitHandle)
                        completed = waitHandle.WaitOne(400);
                    if (completed)
                    {
                        client.EndConnect(pending);
                    }
                    if (completed && client.Connected)
                    {
                        client.NoDelay = true;
                        return client;
                    }
                }
                catch (Exception exception) { last = exception; }
                try { client.Close(); } catch { }
                Thread.Sleep(80);
            }
            throw new IOException("连接 scrcpy 通道超时", last);
        }

        // adb forward 在服务端尚未 accept 前也可能先完成本地 TCP 连接，因此需试读服务端发出的 1 字节哑字节确认视频通道已真正就绪。
        private static TcpClient ConnectVideoWithHandshake(int port, int timeoutMs)
        {
            Stopwatch watch = Stopwatch.StartNew();
            Exception last = null;
            while (watch.ElapsedMilliseconds < timeoutMs)
            {
                TcpClient client = null;
                try
                {
                    client = ConnectWithRetry(port, Math.Min(600, timeoutMs - (int)watch.ElapsedMilliseconds));
                    NetworkStream stream = client.GetStream();
                    stream.ReadTimeout = 700;
                    int dummy = stream.ReadByte();
                    stream.ReadTimeout = Timeout.Infinite;
                    if (dummy >= 0) return client;
                }
                catch (Exception exception) { last = exception; }
                CloseClient(client);
                Thread.Sleep(80);
            }
            throw new IOException("scrcpy 视频通道握手超时", last);
        }

        private int CreateForward(string socketName)
        {
            CommandOutput result = RunCommand(adbPath,
                DeviceArgs("forward tcp:0 localabstract:" + socketName), 8000);
            if (result.TimedOut) throw new TimeoutException("无法建立 scrcpy 转发通道（超时）");
            if (result.ExitCode != 0)
            {
                string detail = String.IsNullOrWhiteSpace(result.Error) ? result.Output : result.Error;
                throw new InvalidOperationException("无法建立 scrcpy 转发通道" +
                    (String.IsNullOrWhiteSpace(detail) ? "" : "：" + detail.Trim()));
            }
            Match match = Regex.Match((result.Output ?? "").Trim(), @"^(?:tcp:)?(?<port>\d{1,5})$");
            int port;
            if (!match.Success || !Int32.TryParse(match.Groups["port"].Value,
                NumberStyles.None, CultureInfo.InvariantCulture, out port) || port <= 0 || port > UInt16.MaxValue)
                throw new InvalidDataException("ADB 未返回有效的 scrcpy 转发端口");
            return port;
        }

        private static string CreateSessionId()
        {
            byte[] bytes = Guid.NewGuid().ToByteArray();
            uint value = BitConverter.ToUInt32(bytes, 0) & 0x7fffffff;
            if (value == 0) value = 1;
            return value.ToString("x8", CultureInfo.InvariantCulture);
        }

        private static byte[] ReadExact(Stream stream, int count)
        {
            byte[] value = new byte[count];
            int offset = 0;
            while (offset < count)
            {
                int read = stream.Read(value, offset, count - offset);
                if (read <= 0) throw new EndOfStreamException("scrcpy 视频通道已关闭");
                offset += read;
            }
            return value;
        }

        // 扫描 H.264 Annex-B 码流中的 SPS NAL（类型 7），提取 profile/level 生成供前端解码器初始化的 avc1.xxxxxx 字符串。
        private static string DetectAvcCodec(byte[] data)
        {
            if (data == null) return "";
            for (int i = 0; i + 8 < data.Length; i++)
            {
                int startCodeLength = data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1 ? 3 :
                    (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1 ? 4 : 0);
                if (startCodeLength == 0) continue;
                int nal = i + startCodeLength;
                if ((data[nal] & 0x1f) != 7 || nal + 3 >= data.Length) continue;
                return "avc1." + data[nal + 1].ToString("X2") + data[nal + 2].ToString("X2") + data[nal + 3].ToString("X2");
            }
            return "";
        }

        private static void RunChecked(string fileName, string arguments, int timeout, string message)
        {
            CommandOutput result = RunCommand(fileName, arguments, timeout);
            if (result.TimedOut) throw new TimeoutException(message + "（超时）");
            if (result.ExitCode != 0)
            {
                string detail = String.IsNullOrWhiteSpace(result.Error) ? result.Output : result.Error;
                throw new InvalidOperationException(message + (String.IsNullOrWhiteSpace(detail) ? "" : "：" + detail.Trim()));
            }
        }

        private sealed class CommandOutput
        {
            internal int ExitCode;
            internal string Output;
            internal string Error;
            internal bool TimedOut;
        }

        private static CommandOutput RunCommand(string fileName, string arguments, int timeout)
        {
            using (Process process = CreateProcess(fileName, arguments, true))
            {
                StringBuilder output = new StringBuilder();
                StringBuilder error = new StringBuilder();
                process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
                {
                    if (args.Data != null) lock (output) output.AppendLine(args.Data);
                };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                {
                    if (args.Data != null) lock (error) error.AppendLine(args.Data);
                };
                process.Start();
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                bool exited = process.WaitForExit(timeout);
                if (!exited)
                {
                    try { process.Kill(); } catch { }
                    try { process.WaitForExit(1000); } catch { }
                    return new CommandOutput { ExitCode = -1, Output = output.ToString(), Error = error.ToString(), TimedOut = true };
                }
                process.WaitForExit();
                return new CommandOutput { ExitCode = process.ExitCode, Output = output.ToString(), Error = error.ToString() };
            }
        }

        private static Process CreateProcess(string fileName, string arguments, bool redirect)
        {
            ProcessStartInfo info = new ProcessStartInfo(fileName, arguments);
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardOutput = redirect;
            info.RedirectStandardError = redirect;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            return new Process { StartInfo = info };
        }

        private static string FriendlyError(Exception exception)
        {
            if (exception is EndOfStreamException) return "手机实时画面连接已断开";
            if (exception is OverflowException)
                return "scrcpy 视频协议数据异常，请检查 scrcpy 客户端与 scrcpy-server 版本是否一致";
            return exception.Message;
        }

        private static void CloseClient(TcpClient client)
        {
            try { if (client != null) client.Close(); } catch { }
        }

        private static string Quote(string value)
        {
            return "\"" + (value ?? "").Replace("\"", "\\\"") + "\"";
        }

        private static void WriteUInt16(byte[] buffer, int offset, ushort value)
        {
            buffer[offset] = (byte)(value >> 8);
            buffer[offset + 1] = (byte)value;
        }

        private static void WriteUInt32(byte[] buffer, int offset, uint value)
        {
            buffer[offset] = (byte)(value >> 24);
            buffer[offset + 1] = (byte)(value >> 16);
            buffer[offset + 2] = (byte)(value >> 8);
            buffer[offset + 3] = (byte)value;
        }

        private static void WriteUInt64(byte[] buffer, int offset, ulong value)
        {
            for (int index = 7; index >= 0; index--)
            {
                buffer[offset + index] = (byte)value;
                value >>= 8;
            }
        }

        private static uint ReadUInt32(byte[] buffer, int offset)
        {
            return ((uint)buffer[offset] << 24) | ((uint)buffer[offset + 1] << 16) |
                ((uint)buffer[offset + 2] << 8) | buffer[offset + 3];
        }

        private static int ReadBoundedProtocolInt(byte[] buffer, int offset, int maximum, string field)
        {
            uint raw = ReadUInt32(buffer, offset);
            if (raw == 0 || raw > (uint)maximum)
            {
                throw new InvalidDataException("scrcpy 视频协议数据异常：" + field + "=" +
                    raw.ToString(CultureInfo.InvariantCulture) + " (0x" +
                    raw.ToString("X8", CultureInfo.InvariantCulture) + ")");
            }
            return (int)raw;
        }

        private static ulong ReadUInt64(byte[] buffer, int offset)
        {
            ulong value = 0;
            for (int index = 0; index < 8; index++) value = (value << 8) | buffer[offset + index];
            return value;
        }
    }
}
