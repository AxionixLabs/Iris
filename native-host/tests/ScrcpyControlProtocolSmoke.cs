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

            Console.WriteLine("DISPLAY_POWER_MESSAGE=10,1");
            Console.WriteLine("DISPLAY_POWER_OFF_MESSAGE=10,0");
            Console.WriteLine("DISPLAY_POWER_STATE=awake,asleep,dozing,on");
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
}
