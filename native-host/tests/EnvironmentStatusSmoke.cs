using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;

internal static class EnvironmentStatusSmoke
{
    private static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("Usage: EnvironmentStatusSmoke <host-assembly>");
            return 2;
        }

        object service = null;
        try
        {
            Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
            Type serviceType = host.GetType("DeskFlow.Native.AndroidDeviceService", true);
            service = Activator.CreateInstance(serviceType, BindingFlags.Instance | BindingFlags.NonPublic,
                null, new object[] { "http://127.0.0.1:8011/submissions" }, null);
            MethodInfo getStatus = serviceType.GetMethod("GetEnvironmentStatus",
                BindingFlags.Instance | BindingFlags.NonPublic);
            IDictionary result = (IDictionary)getStatus.Invoke(service, null);
            if (!Convert.ToBoolean(result["ok"])) throw new InvalidOperationException("Environment status failed");
            IEnumerable tools = (IEnumerable)result["tools"];
            Dictionary<string, IDictionary> indexed = tools.Cast<object>()
                .Select(value => (IDictionary)value)
                .ToDictionary(value => Convert.ToString(value["key"]), StringComparer.OrdinalIgnoreCase);
            foreach (string key in new[] { "adb", "scrcpy", "ffmpeg" })
            {
                if (!indexed.ContainsKey(key)) throw new InvalidOperationException("Missing tool status: " + key);
                bool available = Convert.ToBoolean(indexed[key]["available"]);
                string path = Convert.ToString(indexed[key]["path"]);
                if (available && !File.Exists(path))
                    throw new FileNotFoundException("Detected tool path does not exist", path);
            }
            MethodInfo buildCommand = serviceType.GetMethod("BuildEnvironmentInstallCommand",
                BindingFlags.Static | BindingFlags.NonPublic);
            string command = Convert.ToString(buildCommand.Invoke(null,
                new object[] { @"C:\Program Files\WinGet\winget.exe", "Gyan.FFmpeg" }));
            if (!command.Contains("Gyan.FFmpeg") || !command.Contains("& pause") ||
                command.Contains("--silent"))
                throw new InvalidOperationException("Visible environment install command is invalid");
            MethodInfo buildVersionedCommand = serviceType.GetMethod("BuildEnvironmentInstallCommand",
                BindingFlags.Static | BindingFlags.NonPublic, null,
                new[] { typeof(string), typeof(string), typeof(string) }, null);
            string scrcpyCommand = Convert.ToString(buildVersionedCommand.Invoke(null,
                new object[] { @"C:\Program Files\WinGet\winget.exe", "Genymobile.scrcpy", "5.0.1" }));
            string ffmpegCommand = Convert.ToString(buildVersionedCommand.Invoke(null,
                new object[] { @"C:\Program Files\WinGet\winget.exe", "Gyan.FFmpeg", "9.0.2" }));
            if (!scrcpyCommand.Contains("--version 5.0.1") || !ffmpegCommand.Contains("--version 9.0.2"))
                throw new InvalidOperationException("Pinned environment tool versions are missing");
            Console.WriteLine("ENVIRONMENT_TOOLS=adb,scrcpy,ffmpeg");
            Console.WriteLine("WINGET_AVAILABLE=" + Convert.ToBoolean(result["winget_available"]));
            Console.WriteLine("ENVIRONMENT_INSTALL_UI=cmd+pause");
            return 0;
        }
        catch (Exception exception)
        {
            for (Exception current = exception; current != null; current = current.InnerException)
                Console.Error.WriteLine(current.GetType().FullName + ": " + current.Message);
            return 1;
        }
        finally
        {
            IDisposable disposable = service as IDisposable;
            if (disposable != null) disposable.Dispose();
        }
    }
}
