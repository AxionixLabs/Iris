using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;

namespace DeskFlow.Native
{
    internal static class MonitorPreviewSmoke
    {
        private static void Require(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }

        private static string Hash(string path)
        {
            using (var hash = SHA256.Create())
            using (var input = File.OpenRead(path)) return Convert.ToBase64String(hash.ComputeHash(input));
        }

        private static void Main(string[] args)
        {
            string source = Path.GetFullPath(args[0]), ffmpeg = args[1];
            string root = Path.GetDirectoryName(source);
            NativeLog.Configure(root);
            string original = Hash(source);
            string legacy = Path.Combine(root, "preview", Path.GetFileNameWithoutExtension(source) + ".mp4");
            Directory.CreateDirectory(Path.GetDirectoryName(legacy));
            File.Copy(source, legacy, true);
            File.SetLastWriteTimeUtc(legacy, DateTime.UtcNow.AddMinutes(1));
            using (var service = new PhoneMonitorService(() => "", () => "", () => ffmpeg, root, null))
            {
                var prepare = typeof(PhoneMonitorService).GetMethod("PreparePreviewVideo", BindingFlags.Instance | BindingFlags.NonPublic);
                string preview = (string)prepare.Invoke(service, new object[] { source });
                Require(preview != source && preview.EndsWith(".contain.mp4"), "Preview reused a stretching cache or fell back to the original");
                DateTime cached = File.GetLastWriteTimeUtc(preview);
                Require((string)prepare.Invoke(service, new object[] { source }) == preview && File.GetLastWriteTimeUtc(preview) == cached,
                    "Preview did not reuse its valid contain cache");
                for (int index = 0; index < 3; index++)
                {
                    string frame = Path.Combine(root, "frame-" + index + ".png");
                    var start = new ProcessStartInfo(ffmpeg, "-hide_banner -loglevel error -y -i \"" + preview +
                        "\" -ss " + (index * 2 + .5).ToString(CultureInfo.InvariantCulture) + " -frames:v 1 \"" + frame + "\"")
                    { UseShellExecute = false, CreateNoWindow = true };
                    using (var process = Process.Start(start))
                    {
                        Require(process.WaitForExit(15000) && process.ExitCode == 0, "Cannot extract preview frame");
                    }
                    using (var image = new Bitmap(frame))
                    {
                        Require(image.Width == 320 && image.Height == 640, "Rotation changed preview encoding dimensions: " + image.Size);
                        int left = image.Width, top = image.Height, right = -1, bottom = -1;
                        int colorTop = image.Height, colorBottom = -1;
                        for (int y = 0; y < image.Height; y++)
                        for (int x = 0; x < image.Width; x++)
                        {
                            Color pixel = image.GetPixel(x, y);
                            if (pixel.R > 160 && pixel.G < 70 && pixel.B < 70)
                            { left = Math.Min(left, x); right = Math.Max(right, x); top = Math.Min(top, y); bottom = Math.Max(bottom, y); }
                            if (pixel.B > 100)
                            { colorTop = Math.Min(colorTop, y); colorBottom = Math.Max(colorBottom, y); }
                        }
                        Require(right > left && Math.Abs((right - left) - (bottom - top)) <= 3,
                            "Rotation stretched the square marker: " + (right - left + 1) + "x" + (bottom - top + 1));
                        if (index == 1) Require(colorTop >= 238 && colorBottom <= 401, "Landscape frame was not centered with letterboxing");
                        else Require(colorTop <= 1 && colorBottom >= 638, "Portrait frame no longer fills its original canvas");
                        Console.WriteLine("PASS preview frame " + index + ": square=" + (right - left + 1) + "x" + (bottom - top + 1) +
                            " colored rows=" + colorTop + ".." + colorBottom);
                    }
                }
                Require(Hash(source) == original, "Preview modified the source recording");
                Console.WriteLine("PASS portrait -> landscape -> portrait in one recording; contain cache replaces legacy; source unchanged");
            }
        }
    }
}
