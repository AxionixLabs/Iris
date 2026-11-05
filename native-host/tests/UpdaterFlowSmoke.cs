using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Web.Script.Serialization;

internal static class UpdaterFlowSmoke
{
    private static int Main(string[] args)
    {
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.UpdaterSmoke." + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            string target = Path.Combine(root, "target");
            Directory.CreateDirectory(target);
            File.Copy(RequiredArgument(args, 1), Path.Combine(target, "DeskFlow.Native.exe"));
            string current = Path.Combine(root, "current.json");
            string launcher = Path.Combine(root, "missing-launcher.exe");
            Process updater = Process.Start(new ProcessStartInfo
            {
                FileName = RequiredArgument(args, 0),
                Arguments = "--pid 2147483000" +
                    " --target " + Quote(target) +
                    " --version 0.2.1" +
                    " --current " + Quote(current) +
                    " --launcher " + Quote(launcher) +
                    " --previous-version 0.2.0" +
                    " --previous-path " + Quote(root),
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true
            });
            if (updater == null || !updater.WaitForExit(10000))
                throw new InvalidOperationException("updater did not exit");
            string marker = Path.Combine(target, "launched.txt");
            for (int index = 0; index < 50 && !File.Exists(marker); index++) Thread.Sleep(100);
            Require(File.Exists(marker), "updated application was not launched");
            Dictionary<string, object> pointer = new JavaScriptSerializer()
                .Deserialize<Dictionary<string, object>>(File.ReadAllText(current));
            Require(Value(pointer, "version") == "0.2.1", "current version was not switched");
            Require(Path.GetFullPath(Value(pointer, "path")) == Path.GetFullPath(target), "current path was not switched");
            Console.WriteLine(File.ReadAllText(current));
            return 0;
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine(exception);
            return 1;
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { }
        }
    }

    private static string RequiredArgument(string[] args, int index)
    {
        if (args == null || args.Length <= index || String.IsNullOrWhiteSpace(args[index]))
            throw new ArgumentException("missing test argument " + index);
        return Path.GetFullPath(args[index]);
    }

    private static string Value(Dictionary<string, object> value, string key)
    {
        object raw;
        return value != null && value.TryGetValue(key, out raw) ? Convert.ToString(raw) : "";
    }

    private static string Quote(string value)
    {
        return "\"" + value.Replace("\"", "\\\"") + "\"";
    }

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }
}
