using System;
using System.Drawing;
using System.IO;
using System.Reflection;

internal static class DisplayScaleProbe
{
    private static void Main(string[] args)
    {
        if (args.Length != 1) throw new ArgumentException("Usage: DisplayScaleProbe <buildDir>");
        string build = Path.GetFullPath(args[0]);
        var host = Assembly.LoadFrom(Path.Combine(build, "Iris.Native.exe"));
        Type scale = host.GetType("Iris.Native.DisplayScale", true);
        Type geometry = host.GetType("Iris.Native.MainWindowGeometry", true);

        RequireEqual("auto", (string)Call(scale, "NormalizeUiScaleSetting", (object)null), "null -> auto");
        RequireEqual("auto", (string)Call(scale, "NormalizeUiScaleSetting", ""), "empty -> auto");
        RequireEqual("auto", (string)Call(scale, "NormalizeUiScaleSetting", "AUTO"), "AUTO -> auto");
        RequireEqual("0.9", (string)Call(scale, "NormalizeUiScaleSetting", "90%"), "90% -> 0.9");
        RequireEqual("1", (string)Call(scale, "NormalizeUiScaleSetting", "1.00"), "1.00 -> 1");
        RequireEqual("1.1", (string)Call(scale, "NormalizeUiScaleSetting", "110"), "110 -> 1.1");
        RequireEqual("1.25", (string)Call(scale, "NormalizeUiScaleSetting", "125%"), "125% -> 1.25");
        RequireEqual("auto", (string)Call(scale, "NormalizeUiScaleSetting", "999"), "unknown -> auto");

        RequireClose(1.0, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 1920, 1040), 1.0), "1080p@100%");
        RequireClose(1.0, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 2560, 1392), 1.25), "2K@125%");
        RequireClose(1.12, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 2560, 1400), 1.0), "2K@100%");
        RequireClose(1.25, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 3840, 2112), 1.0), "4K@100%");
        RequireClose(1.12, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 3840, 2112), 1.5), "4K@150%");
        RequireClose(1.0, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 3840, 2112), 2.0), "4K@200%");
        RequireClose(1.0, (double)Call(scale, "ResolveZoomFactor", "auto", new Rectangle(0, 0, 3440, 1400), 1.25), "ultrawide@125%");
        RequireClose(1.25, (double)Call(scale, "ResolveZoomFactor", "1.25", new Rectangle(0, 0, 1920, 1040), 1.0), "manual 1.25");
        RequireClose(0.9, (double)Call(scale, "ResolveZoomFactor", "0.9", new Rectangle(0, 0, 3840, 2112), 1.0), "manual 0.9");

        RequireEqual(1988, (int)Call(geometry, "ScaleWidth", 1325, 1.5), "ScaleWidth 1325*1.5");
        RequireEqual(1325, (int)Call(geometry, "UnscaleWidth", 1988, 1.5), "UnscaleWidth 1988/1.5");

        Rectangle area2k = new Rectangle(0, 0, 2560, 1400);
        Size fitted2k = (Size)Call(geometry, "FitLogicalSize", 1325, area2k, 1.25);
        RequireEqual(1656, fitted2k.Width, "FitLogicalSize 1325 @ 1.25");
        RequireEqual(1035, fitted2k.Height, "FitLogicalSize height 8:5");

        Size min2k = (Size)Call(geometry, "MinimumFor", area2k, 1.25);
        RequireEqual(1040, min2k.Width, "MinimumFor 832 @ 1.25");

        Rectangle resized = (Rectangle)Call(geometry, "Resize", new Rectangle(100, 100, 600, 375), 2, area2k, 1.25);
        RequireEqual(1040, resized.Width, "Resize clamped to scaled min width");

        Console.WriteLine("PASS DisplayScale and MainWindowGeometry DPI scaling checks");
    }

    private static object Call(Type type, string name, params object[] args)
    {
        Type[] types = new Type[args.Length];
        for (int i = 0; i < args.Length; i++) types[i] = args[i] == null ? typeof(string) : args[i].GetType();
        MethodInfo method = type.GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public, null, types, null);
        if (method == null) throw new MissingMethodException(type.FullName, name);
        return method.Invoke(null, args);
    }

    private static void RequireEqual<T>(T expected, T actual, string label)
    {
        if (!object.Equals(expected, actual))
            throw new InvalidOperationException(label + ": expected=" + expected + " actual=" + actual);
    }

    private static void RequireClose(double expected, double actual, string label)
    {
        if (Math.Abs(expected - actual) > 0.001)
            throw new InvalidOperationException(label + ": expected=" + expected + " actual=" + actual);
    }
}
