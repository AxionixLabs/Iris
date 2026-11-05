using System;
using System.Collections;
using System.IO;
using System.Reflection;

internal static class PlatformAbstractionSmoke
{
    private static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("Usage: PlatformAbstractionSmoke <host-assembly>");
            return 2;
        }

        object supervisor = null;
        try
        {
            Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
            Type platformType = host.GetType("DeskFlow.Native.WindowsPlatformServices", true);
            object platform = Activator.CreateInstance(platformType, true);
            object paths = Property(platformType, platform, "Paths");
            object desktop = Property(platformType, platform, "Desktop");
            object hotkeys = Property(platformType, platform, "Hotkeys");
            object deviceTools = Property(platformType, platform, "DeviceTools");
            supervisor = platformType.GetMethod("CreateProcessSupervisor").Invoke(platform, null);

            string userData = Convert.ToString(paths.GetType().GetProperty("UserDataDirectory").GetValue(paths, null));
            string localData = Convert.ToString(paths.GetType().GetProperty("LocalDataDirectory").GetValue(paths, null));
            IEnumerable roots = (IEnumerable)paths.GetType().GetProperty("LauncherRoots").GetValue(paths, null);
            if (String.IsNullOrWhiteSpace(userData) || String.IsNullOrWhiteSpace(localData))
                throw new InvalidOperationException("Platform paths were not initialized");
            if (roots == null || desktop == null || hotkeys == null || deviceTools == null || supervisor == null)
                throw new InvalidOperationException("Platform service container is incomplete");

            Console.WriteLine("PLATFORM=windows");
            Console.WriteLine("USER_DATA=" + userData);
            Console.WriteLine("LOCAL_DATA=" + localData);
            Console.WriteLine("PLATFORM_SERVICES=paths,desktop,hotkeys,device-tools,process-supervisor");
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
            IDisposable disposable = supervisor as IDisposable;
            if (disposable != null) disposable.Dispose();
        }
    }

    private static object Property(Type type, object instance, string name)
    {
        PropertyInfo property = type.GetProperty(name);
        if (property == null) throw new MissingMemberException(type.FullName, name);
        return property.GetValue(instance, null);
    }
}
