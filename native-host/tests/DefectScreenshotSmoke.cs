using System;
using System.Collections;
using System.Drawing;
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

        MethodInfo createReference = service.GetMethod("WriteReferenceScreenshot",
            BindingFlags.Static | BindingFlags.NonPublic);
        string referencePath = Path.Combine(Path.GetDirectoryName(output),
            Path.GetFileNameWithoutExtension(output) + "_reference_240x533.jpg");
        string referenceOutput = Convert.ToString(createReference.Invoke(null, new object[] { output, referencePath }));
        if (!File.Exists(referenceOutput))
            throw new InvalidOperationException("Reference screenshot was not created");
        using (Image reference = Image.FromFile(referenceOutput))
        {
            if (reference.Width != 240 || reference.Height != 533)
                throw new InvalidOperationException("Reference screenshot dimensions are not 240 x 533");
        }
        Console.WriteLine("REFERENCE_SCREENSHOT=" + referenceOutput);
        Console.WriteLine("REFERENCE_SIZE=240x533");

        MethodInfo extractWithFallback = service.GetMethod("TryWindowsMediaFrameWithFallback",
            BindingFlags.Static | BindingFlags.NonPublic);
        string endBoundaryOutput = Path.Combine(Path.GetDirectoryName(output), "defect-end-boundary.jpg");
        bool endBoundaryScreenshot = Convert.ToBoolean(extractWithFallback.Invoke(null, new object[]
        {
            Path.GetFullPath(args[1]), endBoundaryOutput, 30.0
        }));
        if (!endBoundaryScreenshot || !File.Exists(endBoundaryOutput) ||
            new FileInfo(endBoundaryOutput).Length <= 128)
            throw new InvalidOperationException("End-boundary screenshot fallback was not created");
        Console.WriteLine("END_BOUNDARY_SCREENSHOT=" + endBoundaryOutput);
        Console.WriteLine("END_BOUNDARY_BYTES=" + new FileInfo(endBoundaryOutput).Length);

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
        MethodInfo selectScreenshotSegment = service.GetMethod("SelectScreenshotSegment",
            BindingFlags.Static | BindingFlags.NonPublic);
        object selectedAtEndBoundary = selectScreenshotSegment.Invoke(null, new object[]
        {
            segments, startedAt.AddSeconds(31)
        });
        if (!Object.ReferenceEquals(selectedAtEndBoundary, segment))
            throw new InvalidOperationException("Nearest video segment was not selected at the end boundary");
        Console.WriteLine("END_BOUNDARY_SEGMENT=nearest");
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
