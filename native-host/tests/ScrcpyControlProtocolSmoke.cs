using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;

internal static class ScrcpyControlProtocolSmoke
{
    private static int Main(string[] args)
    {
        if (args.Length != 1)
        {
            Console.Error.WriteLine("Usage: ScrcpyControlProtocolSmoke <DeskFlow.Native.exe>");
            return 2;
        }

        TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        TcpClient sender = null;
        TcpClient receiver = null;
        object session = null;
        try
        {
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            sender = new TcpClient();
            sender.Connect(IPAddress.Loopback, port);
            receiver = listener.AcceptTcpClient();

            Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
            Type sessionType = host.GetType("DeskFlow.Native.ScrcpyStreamSession", true);
            session = Activator.CreateInstance(sessionType, BindingFlags.Instance | BindingFlags.NonPublic,
                null, new object[] { "", "", "protocol-smoke", null, null, null }, null);
            sessionType.GetField("controlClient", BindingFlags.Instance | BindingFlags.NonPublic)
                .SetValue(session, sender);

            MethodInfo setDisplayPower = sessionType.GetMethod("SetDisplayPower",
                BindingFlags.Instance | BindingFlags.NonPublic);
            if (!Convert.ToBoolean(setDisplayPower.Invoke(session, new object[] { true })))
                throw new InvalidOperationException("Display power message was not sent");

            NetworkStream stream = receiver.GetStream();
            stream.ReadTimeout = 2000;
            int type = stream.ReadByte();
            int enabled = stream.ReadByte();
            if (type != 10 || enabled != 1)
                throw new InvalidDataException("Unexpected display power message: " + type + "," + enabled);

            if (!Convert.ToBoolean(setDisplayPower.Invoke(session, new object[] { false })))
                throw new InvalidOperationException("Display power off message was not sent");
            type = stream.ReadByte();
            enabled = stream.ReadByte();
            if (type != 10 || enabled != 0)
                throw new InvalidDataException("Unexpected display power off message: " + type + "," + enabled);

            Type deviceServiceType = host.GetType("DeskFlow.Native.AndroidDeviceService", true);
            MethodInfo parseDisplayPowerState = deviceServiceType.GetMethod("ParseDisplayPowerState",
                BindingFlags.Static | BindingFlags.NonPublic);
            object awake = parseDisplayPowerState.Invoke(null, new object[] { "  mWakefulness=Awake\r\n" });
            object asleep = parseDisplayPowerState.Invoke(null, new object[] { "  mWakefulness=Asleep\r\n" });
            object dozing = parseDisplayPowerState.Invoke(null, new object[] { "  mWakefulness=Dozing\r\n" });
            object displayOn = parseDisplayPowerState.Invoke(null, new object[] { "Display Power: state=ON\r\n" });
            if (!Convert.ToBoolean(awake) || Convert.ToBoolean(asleep) || Convert.ToBoolean(dozing) ||
                !Convert.ToBoolean(displayOn))
                throw new InvalidDataException("Display power state parsing is invalid");

            MethodInfo readBoundedProtocolInt = sessionType.GetMethod("ReadBoundedProtocolInt",
                BindingFlags.Static | BindingFlags.NonPublic);
            int validLength = Convert.ToInt32(readBoundedProtocolInt.Invoke(null,
                new object[] { new byte[] { 0, 0, 4, 0 }, 0, 16384, "test" }));
            if (validLength != 1024)
                throw new InvalidDataException("Valid protocol length parsing failed");
            try
            {
                readBoundedProtocolInt.Invoke(null,
                    new object[] { new byte[] { 0xff, 0xff, 0xff, 0xff }, 0, 16384, "test" });
                throw new InvalidDataException("Invalid protocol length was accepted");
            }
            catch (TargetInvocationException exception)
            {
                if (!(exception.InnerException is InvalidDataException) || exception.InnerException is OverflowException)
                    throw;
            }

            MethodInfo friendlyError = sessionType.GetMethod("FriendlyError",
                BindingFlags.Static | BindingFlags.NonPublic);
            string overflowMessage = Convert.ToString(friendlyError.Invoke(null, new object[] { new OverflowException() }));
            if (String.IsNullOrWhiteSpace(overflowMessage) || overflowMessage.IndexOf("scrcpy", StringComparison.OrdinalIgnoreCase) < 0)
                throw new InvalidDataException("Overflow error was not translated into a protocol diagnostic");

            MethodInfo readInitialVideoMetadata = sessionType.GetMethod("ReadInitialVideoMetadata",
                BindingFlags.Static | BindingFlags.NonPublic);
            AssertVideoMetadata(readInitialVideoMetadata,
                new byte[] { 0, 0, 2, 80, 0, 0, 5, 0 }, 592, 1280, false);
            AssertVideoMetadata(readInitialVideoMetadata,
                new byte[] { 0x80, 0, 0, 0, 0, 0, 2, 80, 0, 0, 5, 0 }, 592, 1280, true);

            Console.WriteLine("DISPLAY_POWER_MESSAGE=10,1");
            Console.WriteLine("DISPLAY_POWER_OFF_MESSAGE=10,0");
            Console.WriteLine("DISPLAY_POWER_STATE=awake,asleep,dozing,on");
            Console.WriteLine("PROTOCOL_BOUNDS=valid,invalid,overflow-friendly");
            Console.WriteLine("VIDEO_METADATA=legacy,session");
            return 0;
        }
        finally
        {
            IDisposable disposable = session as IDisposable;
            if (disposable != null) disposable.Dispose();
            if (receiver != null) receiver.Close();
            if (sender != null) sender.Close();
            listener.Stop();
        }
    }

    private static void AssertVideoMetadata(MethodInfo parser, byte[] bytes,
        int expectedWidth, int expectedHeight, bool expectedSessionPackets)
    {
        object metadata;
        using (MemoryStream stream = new MemoryStream(bytes))
            metadata = parser.Invoke(null, new object[] { stream });
        Type metadataType = metadata.GetType();
        int width = Convert.ToInt32(metadataType.GetField("Width", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(metadata));
        int height = Convert.ToInt32(metadataType.GetField("Height", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(metadata));
        bool usesSessionPackets = Convert.ToBoolean(metadataType.GetField("UsesSessionPackets",
            BindingFlags.Instance | BindingFlags.NonPublic).GetValue(metadata));
        if (width != expectedWidth || height != expectedHeight || usesSessionPackets != expectedSessionPackets)
            throw new InvalidDataException("Unexpected video metadata: " + width + "x" + height +
                " session=" + usesSessionPackets);
    }
}
