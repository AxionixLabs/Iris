using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Web.Script.Serialization;

internal static class IdleUpdateProbe
{
    private const string Version = "0.2.6";
    private const string PackageUrl = "https://github.com/AxionixLabs/Iris/releases/download/v0.2.6/Iris-0.2.6-ab1234.zip";
    private static readonly string Sha256 = new string('a', 64);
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
        Type release = host.GetType("Iris.Native.StableUpdateRelease", true);
        const uint ThreeHours = 3 * 60 * 60 * 1000;
        Require(!(bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours, 1u), "3 hours minus 1 ms");
        Require((bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours, 0u), "exactly 3 hours");
        Require(!(bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours, ThreeHours - 1u), "input resets idle time");
        Require((bool)Call(startup, "IsIdleForAutomaticRestart", ThreeHours - 1u, UInt32.MaxValue), "32-bit tick rollover");
        Require(!(bool)Call(startup, "IsIdleForAutomaticRestart", 1u, 2u), "future input timestamp");

        Require((string)Call(release, "GetMetadataUrl", Version, PackageUrl) ==
            "https://api.github.com/repos/AxionixLabs/Iris/releases/tags/v0.2.6", "canonical metadata URL");
        Reject(() => Call(release, "GetMetadataUrl", Version, PackageUrl.Replace("AxionixLabs", "other")));
        Reject(() => Call(release, "GetMetadataUrl", Version, PackageUrl.Replace("https:", "http:")));
        Reject(() => Call(release, "GetMetadataUrl", "0.2.6-debug", PackageUrl));
        var asset = new Dictionary<string, object>
        {
            { "state", "uploaded" }, { "browser_download_url", PackageUrl },
            { "size", Bytes }, { "digest", "sha256:" + Sha256 }
        };
        var metadata = new Dictionary<string, object>
        {
            { "tag_name", "v" + Version }, { "draft", false }, { "prerelease", false },
            { "assets", new[] { asset } }
        };
        Action verify = () => Call(release, "Verify", new JavaScriptSerializer().Serialize(metadata), Version, PackageUrl, Bytes, Sha256);
        verify();
        metadata["draft"] = true;
        Reject(verify);
        metadata["draft"] = false;
        metadata["prerelease"] = true;
        Reject(verify);
        metadata["prerelease"] = false;
        asset["state"] = "starter";
        Reject(verify);
        asset["state"] = "uploaded";
        asset["size"] = Bytes + 1;
        Reject(verify);
        asset["size"] = Bytes;
        asset["digest"] = "sha256:" + new string('b', 64);
        Reject(verify);
        Require((bool)Call(release, "IsDownloadRedirect", new Uri("https://release-assets.githubusercontent.com/path")), "GitHub CDN");
        Require(!(bool)Call(release, "IsDownloadRedirect", new Uri("http://release-assets.githubusercontent.com/path")), "HTTP redirect");
        Require(!(bool)Call(release, "IsDownloadRedirect", new Uri("https://github.com.example.org/path")), "foreign redirect");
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
