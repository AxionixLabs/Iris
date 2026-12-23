using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;

internal static class IdleUpdateProbe
{
    private const string Version = "0.2.6";
    private const string PackageUrl = "https://packages.example.test/iris/releases/0.2.6/Iris-0.2.6-ab1234.zip";
    private const long Bytes = 10534511;

    private static void Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--exit")
        {
            Thread.Sleep(800);
            return;
        }
        if (args.Length == 1 && args[0] == "--hidden")
        {
            File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "started.txt"), args[0]);
            return;
        }
        string build = Path.GetFullPath(args[0]);
        string workspace = Path.GetFullPath(args[1]);
        var host = Assembly.LoadFrom(Path.Combine(build, "Iris.Native.exe"));
        Type startup = host.GetType("Iris.Native.UpdateStartup", true);
        Type update = host.GetType("Iris.Native.UpdateService", true);
        const uint ThreeHours = 3 * 60 * 60 * 1000;
        Require(!(bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours, 1u), "3 hours minus 1 ms");
        Require((bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours, 0u), "exactly 3 hours");
        Require(!(bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours, ThreeHours - 1u), "input resets idle time");
        Require((bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours - 1u, UInt32.MaxValue), "32-bit tick rollover");
        Require(!(bool)Call(startup, "IsIdleForAutomaticRestart", 1u, 2u), "future input timestamp");

        Require((bool)Call(update, "CanCheckInBackground", "https://horizon.example.test/deskflow/Version", false), "HTTPS version endpoint");
        Require(!(bool)Call(update, "CanCheckInBackground", "http://horizon.example.test/deskflow/Version", false), "HTTP version endpoint");
        Require((bool)Call(update, "CanCheckInBackground", "http://127.0.0.1:8011/deskflow/Version", true), "local debug endpoint");
        Require(!(bool)Call(update, "CanCheckInBackground", "https://horizon.example.test/deskflow/Version", true), "non-local debug endpoint");
        const string IntranetVersionUrl = "http://192.168.2.82/deskflow/Version";
        const string IntranetPackageUrl = "http://192.168.2.82/iris/releases/0.2.8/Iris-0.2.8-000bdc.zip";
        Require((bool)Call(update, "CanCheckInBackground", IntranetVersionUrl, false), "trusted intranet HTTP version endpoint");
        Require(!(bool)Call(update, "CanCheckInBackground", "http://192.168.2.82:8080/deskflow/Version", false), "non-default port intranet HTTP endpoint");
        Require(!(bool)Call(update, "CanCheckInBackground", IntranetVersionUrl, true), "intranet endpoint rejected in debug mode");
        Call(update, "ValidateBackgroundRelease", Version, PackageUrl, Bytes, false);
        Call(update, "ValidateBackgroundRelease", Version, IntranetPackageUrl, Bytes, false);
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, "http://192.168.2.82:8080/iris/releases/0.2.8/Iris-0.2.8-000bdc.zip", Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", "0.2.6-debug", IntranetPackageUrl, Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, "http://user@192.168.2.82/iris/releases/0.2.8/Iris-0.2.8-000bdc.zip", Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, PackageUrl.Replace("https:", "http:"), Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, PackageUrl.Replace("https://", "https://user@"), Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, PackageUrl + "#fragment", Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", "0.2.6-debug", PackageUrl, Bytes, false));
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, PackageUrl, 0L, false));
        const string DebugPackage = "http://127.0.0.1:8011/Iris-0.2.6-debug.zip";
        Call(update, "ValidateBackgroundRelease", "0.2.6-debug", DebugPackage, Bytes, true);
        Reject(() => Call(update, "ValidateBackgroundRelease", Version, DebugPackage, Bytes, true));
        Reject(() => Call(update, "ValidateBackgroundRelease", "0.2.6-debug", PackageUrl, Bytes, true));
        Console.WriteLine("PASS idle threshold and stable release validation");

        string fixture = Path.Combine(workspace, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(fixture);
        string launcher = Path.Combine(fixture, "Iris.exe");
        string executable = Assembly.GetExecutingAssembly().Location;
        File.Copy(executable, launcher);
        using (Process exiting = Process.Start(new ProcessStartInfo(executable, "--exit") { UseShellExecute = false }))
        using (Process updater = Process.Start(new ProcessStartInfo(Path.Combine(build, "Iris.Updater.exe"),
            "--pid " + exiting.Id + " --launcher \"" + launcher + "\" --background true") { UseShellExecute = false }))
        {
            Require(updater.WaitForExit(10000), "updater finished");
            string marker = Path.Combine(fixture, "started.txt");
            for (int attempt = 0; attempt < 50 && !File.Exists(marker); attempt++) Thread.Sleep(100);
            Require(exiting.HasExited, "old process exited");
            Require(File.Exists(marker) && File.ReadAllText(marker) == "--hidden", "launcher ran with --hidden");
        }
        Console.WriteLine("PASS updater waits for exit and relaunches hidden");
    }

    private static object Call(Type type, string name, params object[] args)
    {
        return type.GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic).Invoke(null, args);
    }

    private static void Reject(Action action)
    {
        try { action(); }
        catch (TargetInvocationException error)
        {
            if (error.InnerException is InvalidDataException) return;
            throw;
        }
        throw new InvalidOperationException("Expected invalid release metadata or URL to be rejected");
    }

    private static void Require(bool condition, string scenario)
    {
        if (!condition) throw new InvalidOperationException(scenario);
    }
}
