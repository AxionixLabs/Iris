// Compile with WindowsAcrylicBackdrop.cs; the native calls below are recorded,
// so Windows 10 and older Windows 11 capability paths can run on any test host.
using System;
using System.Collections.Generic;
using System.Linq;
using DeskFlow.Native;

internal static class AcrylicBackdropSmoke
{
    private static int Main()
    {
        try
        {
            foreach (int build in new[] { 19045, 22000, 22621, 26100 })
            {
                NativeMethods.Calls.Clear();
                NativeMethods.AccentSucceeds = true;
                WindowsAcrylicBackdrop backdrop = new WindowsAcrylicBackdrop(build);
                IntPtr window = new IntPtr(42);
                Require(backdrop.Apply(window, true), "Supported Acrylic did not initialize");
                string[] initialization = NativeMethods.Calls.ToArray();
                for (int pass = 0; pass < 5; pass++) Require(backdrop.Apply(window, true), "Cached Acrylic lost its state");
                Require(initialization.SequenceEqual(NativeMethods.Calls), "Reopening rebuilt the native background");
                Require(!NativeMethods.Calls.Contains("accent:Disabled"), "Initialization toggled live Acrylic off");
                Require(NativeMethods.Calls.Contains("attribute:33") == (build >= 22000), "Corner capability gate is incorrect");
                Require(NativeMethods.Calls.Contains("attribute:38") == (build >= 22621), "System backdrop capability gate is incorrect");
                Require(NativeMethods.Calls.Contains("attribute:39") == (build >= 26100), "Redirection alpha capability gate is incorrect");
                backdrop.Apply(window, false);
                Require(NativeMethods.Calls.Count(call => call == "accent:Acrylic") == 1, "Changing corners rebuilt Acrylic");
                if (build < 22000)
                {
                    int beforeMove = NativeMethods.Calls.Count;
                    backdrop.SetMoving(window, true);
                    Require(NativeMethods.Calls.Count == beforeMove + 1 && NativeMethods.Calls.Contains("accent:Gradient"),
                        "Windows 10 move mode did not switch to the lightweight gradient");
                    backdrop.SetMoving(window, false);
                    Require(NativeMethods.Calls.Contains("accent:Acrylic"),
                        "Windows 10 move mode did not restore Acrylic");
                }
                else
                {
                    int beforeMove = NativeMethods.Calls.Count;
                    backdrop.SetMoving(window, true);
                    Require(NativeMethods.Calls.Count == beforeMove, "Windows 11 move mode changed Acrylic");
                }
                backdrop.Disable(window);
                int disabledCount = NativeMethods.Calls.Count;
                backdrop.Disable(window);
                Require(NativeMethods.Calls.Count == disabledCount, "Repeated disable changed the compositor");
                Require(backdrop.Apply(window, true), "Acrylic did not resume after screenshot mode");
                backdrop.Reset();
                Require(backdrop.Apply(window, true), "Recreated HWND did not initialize");
                int expectedAcrylicApplications = build < 22000 ? 4 : 3;
                Require(NativeMethods.Calls.Count(call => call == "accent:Acrylic") == expectedAcrylicApplications,
                    "Handle/screenshot recovery did not initialize exactly once");
                Console.WriteLine("PASS build=" + build + " stable show/theme/corners, version gates, screenshot and handle recovery");
            }
            foreach (int build in new[] { 19045, 22621 })
            {
                NativeMethods.Calls.Clear();
                NativeMethods.AccentSucceeds = false;
                WindowsAcrylicBackdrop backdrop = new WindowsAcrylicBackdrop(build);
                Require(backdrop.Apply(new IntPtr(1), true) == (build >= 22621), "Unsupported fallback was used on Windows 10");
                int count = NativeMethods.Calls.Count;
                backdrop.Apply(new IntPtr(1), true);
                Require(count == NativeMethods.Calls.Count, "Failed initialization retried during every show");
            }
            return 0;
        }
        catch (Exception exception) { Console.Error.WriteLine(exception); return 1; }
    }
    private static void Require(bool valid, string message) { if (!valid) throw new InvalidOperationException(message); }
}

namespace DeskFlow.Native
{
    internal static class NativeLog { internal static void Write(string message) { } }
    internal static class NativeMethods
    {
        internal static readonly List<string> Calls = new List<string>();
        internal static bool AccentSucceeds;
        internal enum AccentState { Disabled, Gradient = 1, Acrylic = 4 }
        internal enum WindowCompositionAttribute { AccentPolicy = 19 }
        internal struct Margins { internal int Left, Right, Top, Bottom; }
        internal struct AccentPolicy { internal AccentState State; internal int Flags; internal uint GradientColor; internal int AnimationId; }
        internal struct WindowCompositionAttributeData { internal WindowCompositionAttribute Attribute; internal IntPtr Data; internal int SizeOfData; }
        internal static int DwmExtendFrameIntoClientArea(IntPtr window, ref Margins margins) { Calls.Add("frame:" + margins.Left); return 0; }
        internal static int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size) { Calls.Add("attribute:" + attribute); return 0; }
        internal static int SetWindowCompositionAttribute(IntPtr window, ref WindowCompositionAttributeData data)
        {
            AccentPolicy policy = (AccentPolicy)System.Runtime.InteropServices.Marshal.PtrToStructure(data.Data, typeof(AccentPolicy));
            Calls.Add("accent:" + policy.State);
            return AccentSucceeds ? 1 : 0;
        }
    }
}
