using System;
using System.Collections;
using System.IO;
using System.Reflection;

internal static class DefectScreenshotSmoke
{
    private static int Main(string[] args)
    {
        if (args.Length < 3)
        {
            Console.Error.WriteLine("Usage: DefectScreenshotSmoke <host-assembly> <video> <output>");
            return 2;
        }

        Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
        Type service = host.GetType("DeskFlow.Native.PhoneMonitorService", true);
        MethodInfo extract = service.GetMethod("TryWindowsMediaFrame",
            BindingFlags.Static | BindingFlags.NonPublic);
        if (extract == null) throw new MissingMethodException(service.FullName, "TryWindowsMediaFrame");

        string output = Path.GetFullPath(args[2]);
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        bool ok = Convert.ToBoolean(extract.Invoke(null, new object[]
        {
            Path.GetFullPath(args[1]), output, 1.0
        }));
        if (!ok || !File.Exists(output) || new FileInfo(output).Length <= 128)
            throw new InvalidOperationException("Defect screenshot was not created");

        Console.WriteLine("SCREENSHOT=" + output);
        Console.WriteLine("BYTES=" + new FileInfo(output).Length);

        Type segmentType = host.GetType("DeskFlow.Native.PhoneMonitorService+VideoSegment", true);
        IList segments = (IList)Activator.CreateInstance(typeof(System.Collections.Generic.List<>)
            .MakeGenericType(segmentType));
        object segment = Activator.CreateInstance(segmentType, true);
        DateTime startedAt = DateTime.Now;
        segmentType.GetField("Path", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment,
            Path.GetFullPath(args[1]));
        segmentType.GetField("StartedAt", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment, startedAt);
        segmentType.GetField("EndedAt", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment,
            startedAt.AddSeconds(30));
        segments.Add(segment);
        MethodInfo clip = service.GetMethod("TryWindowsMediaClip",
            BindingFlags.Static | BindingFlags.NonPublic);
        string clipDirectory = Path.GetDirectoryName(output);
        bool clipped = Convert.ToBoolean(clip.Invoke(null, new object[]
        {
            segments, clipDirectory, startedAt.AddSeconds(.5), startedAt.AddSeconds(2.5)
        }));
        string clipPath = Path.Combine(clipDirectory, "defect_clip.mp4");
        if (!clipped || !File.Exists(clipPath) || new FileInfo(clipPath).Length < 1024)
            throw new InvalidOperationException("Defect video clip was not created");
        Console.WriteLine("VIDEO=" + clipPath);
        Console.WriteLine("VIDEO_BYTES=" + new FileInfo(clipPath).Length);
        return 0;
    }
}
