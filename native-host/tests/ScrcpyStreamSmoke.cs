using System;
using System.Diagnostics;
using System.Threading;

namespace DeskFlow.Native
{
    internal static class ScrcpyStreamSmoke
    {
        private static int packets;
        private static int configPackets;
        private static int keyFrames;

        private static int Main(string[] args)
        {
            if (args.Length < 3)
            {
                Console.Error.WriteLine("Usage: ScrcpyStreamSmoke <serial> <adb.exe> <scrcpy.exe>");
                return 2;
            }

            ManualResetEvent ready = new ManualResetEvent(false);
            ManualResetEvent received = new ManualResetEvent(false);
            ScrcpyStreamState lastState = null;
            using (ScrcpyStreamSession session = new ScrcpyStreamSession(
                args[1], args[2], args[0], delegate(Process process) { },
                delegate(ScrcpyVideoPacket packet)
                {
                    Interlocked.Increment(ref packets);
                    if (packet.IsConfig) Interlocked.Increment(ref configPackets);
                    if (packet.IsKeyFrame) Interlocked.Increment(ref keyFrames);
                    if (packets >= 45 && configPackets > 0 && keyFrames > 0) received.Set();
                },
                delegate(ScrcpyStreamState state)
                {
                    lastState = state;
                    if (state.Ready) ready.Set();
                }))
            {
                session.Start();
                if (!ready.WaitOne(15000))
                {
                    Console.Error.WriteLine("Stream did not become ready: " + (lastState == null ? "no state" : lastState.Error));
                    return 3;
                }
                if (!session.SendTouch(3, 1, lastState.Width / 2, lastState.Height / 2,
                    lastState.Width, lastState.Height, 0, 1))
                {
                    Console.Error.WriteLine("Touch control message was not sent");
                    return 4;
                }
                if (!session.SendKey(0, 0, 0, 0) || !session.SendKey(1, 0, 0, 0))
                {
                    Console.Error.WriteLine("Keyboard control message was not sent");
                    return 5;
                }
                if (!session.SendText("DeskFlow"))
                {
                    Console.Error.WriteLine("Text control message was not sent");
                    return 6;
                }
                if (!session.SendBack())
                {
                    Console.Error.WriteLine("Back control message was not sent");
                    return 7;
                }
                if (!session.SetDisplayPower(true))
                {
                    Console.Error.WriteLine("Display power control message was not sent");
                    return 9;
                }
                if (!received.WaitOne(12000))
                {
                    Console.Error.WriteLine("Insufficient packets: packets=" + packets + " config=" + configPackets + " key=" + keyFrames);
                    return 8;
                }
                Console.WriteLine("ready=true device={0} size={1}x{2} codec={3} packets={4} config={5} key={6}",
                    lastState.DeviceName, lastState.Width, lastState.Height, lastState.Codec,
                    packets, configPackets, keyFrames);
            }
            using (ScrcpyStreamSession cancelled = new ScrcpyStreamSession(
                args[1], args[2], args[0], delegate(Process process) { },
                delegate(ScrcpyVideoPacket packet) { }, delegate(ScrcpyStreamState state) { }))
            {
                cancelled.Start();
                Thread.Sleep(50);
            }
            Thread.Sleep(1800);
            Console.WriteLine("rapid_cancel=true");
            return 0;
        }
    }
}
