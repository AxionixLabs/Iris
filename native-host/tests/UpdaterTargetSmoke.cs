using System;
using System.IO;

internal static class UpdaterTargetSmoke
{
    private static void Main(string[] args)
    {
        File.WriteAllText(
            Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "launched.txt"),
            String.Join(" ", args));
    }
}
