// 编译后传入宿主构建目录以及临时工作目录。无需真实桌面或系统剪贴板。
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

internal static class ScreenshotProbe
{
    private const BindingFlags Flags = BindingFlags.Instance | BindingFlags.NonPublic;

    private static object Create(Assembly host, string name, params object[] args)
    {
        return Activator.CreateInstance(host.GetType("Iris.Native." + name, true), Flags, null, args, null);
    }

    private static object Call(object target, string method, params object[] args)
    {
        return target.GetType().GetMethod(method, Flags).Invoke(target, args);
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    private static void Rejected(Action action)
    {
        try { action(); }
        catch (TargetInvocationException ex)
        {
            if (ex.InnerException is ArgumentException) return;
            throw;
        }
        throw new InvalidOperationException("Invalid input accepted");
    }

    private static void Main(string[] args)
    {
        var host = Assembly.LoadFrom(Path.GetFullPath(Path.Combine(args[0], "Iris.Native.exe")));
        var root = Path.GetFullPath(Path.Combine(args[1], Guid.NewGuid().ToString("N")));
        var config = Create(host, "ConfigStore", Path.Combine(root, "defaults.json"), root);
        var service = Create(host, "ScreenshotService", config, root);
        var area = new Rectangle(2, 1, 5, 3);
        var selection = new Dictionary<string, object> { {"x",2}, {"y",1}, {"w",5}, {"h",3} };
        var annotations = new object[] { new Dictionary<string,object> { {"type","rect"} } };
        for (int index = 0; index < 5; index++)
        {
            var image = new Bitmap(7, 4, PixelFormat.Format32bppRgb);
            for (int y = 0; y < image.Height; y++)
                for (int x = 0; x < image.Width; x++)
                    image.SetPixel(x, y, Color.FromArgb(25 * x, y * 60, index + 17));
            string id = Guid.NewGuid().ToString("N");
            using (var frame = (IDisposable)Create(host, "ScreenshotCapture", image, new Rectangle(-7,-2,7,4), 2, id))
            {
                using (var preview = new Bitmap(7, 4, PixelFormat.Format32bppRgb))
                {
                    using (var canvas = Graphics.FromImage(preview))
                    {
                        Call(frame, "DrawPreview", canvas, Color.FromArgb(128, 0, 0, 0));
                        Call(frame, "DrawSelection", canvas, area);
                    }
                    for (int y = 0; y < 4; y++)
                        for (int x = 0; x < 7; x++)
                        {
                            Color src = image.GetPixel(x,y), dst = preview.GetPixel(x,y);
                            if (area.Contains(x,y)) Check(src == dst, "Preview selection mismatch");
                            else Check(Math.Abs(dst.R * 2 - src.R) <= 1 && Math.Abs(dst.G * 2 - src.G) <= 1 &&
                                Math.Abs(dst.B * 2 - src.B) <= 1, "Preview mask mismatch");
                        }
                }
                byte[] bytes = new byte[54 + 7 * 4 * 4];
                IntPtr memory = Marshal.AllocHGlobal(bytes.Length);
                try
                {
                    Rejected(() => Call(frame, "WriteBitmap", memory, (ulong)bytes.Length - 1));
                    Call(frame, "WriteBitmap", memory, (ulong)bytes.Length);
                    Marshal.Copy(memory, bytes, 0, bytes.Length);
                }
                finally { Marshal.FreeHGlobal(memory); }
                using (var stream = new MemoryStream(bytes))
                using (var decoded = new Bitmap(stream))
                    for (int y = 0; y < 4; y++)
                        for (int x = 0; x < 7; x++)
                            Check(decoded.GetPixel(x,y) == image.GetPixel(x,y), "BMP pixel mismatch");
                Rejected(() => Call(frame, "Crop", new Rectangle(-1, 0, 1, 1)));
                Rejected(() => Call(frame, "Crop", new Rectangle(Int32.MaxValue, 0, 1, 1)));
                var png = (Task<Dictionary<string,object>>)Call(frame, "EncodePngAsync");
                Check(((string)png.Result["data"]).StartsWith("data:image/png;base64,"), "PNG fallback");
                var crop = (Bitmap)Call(frame, "Crop", area);
                Check(crop.GetPixel(4,2) == image.GetPixel(6,3), "Crop boundary");
                // 5 像素宽的 24 位行含一个填充字节，检查上下方向与 BGR 顺序。
                IntPtr dib = Marshal.AllocHGlobal(40 + 16 * 3);
                try
                {
                    service.GetType().GetMethod("WriteDib", BindingFlags.Static | BindingFlags.NonPublic)
                        .Invoke(null, new object[] {crop, dib, 16, 48});
                    for (int y = 0; y < 3; y++)
                        for (int x = 0; x < 5; x++)
                        {
                            int offset = 40 + (2 - y) * 16 + x * 3;
                            var pixel = crop.GetPixel(x,y);
                            Check(Marshal.ReadByte(dib, offset) == pixel.B &&
                                Marshal.ReadByte(dib, offset + 1) == pixel.G &&
                                Marshal.ReadByte(dib, offset + 2) == pixel.R, "DIB pixel mismatch");
                        }
                }
                finally { Marshal.FreeHGlobal(dib); }
                Call(service, "QueueHistory", Call(frame, "TakeBitmap"), crop, id, annotations, selection);
            }
        }
        var rows = (Dictionary<string,object>[])Call(service, "GetHistory");
        Check(rows.Length == 5, "Queued writes missing");
        var reopened = Create(host, "ScreenshotService", config, root);
        for (int i = 0; i < rows.Length; i++)
        {
            var item = (Dictionary<string, object>)Call(reopened, "GetHistoryItem", rows[i]["id"]);
            var box = (Dictionary<string, object>)item["selection"];
            Check(Convert.ToInt32(box["w"]) == 5 && ((object[])item["annotations"]).Length == 1, "Edit data");
            string source = (string)item["data"];
            using (var stream = new MemoryStream(Convert.FromBase64String(source.Split(',')[1])))
            using (var original = new Bitmap(stream))
                Check(original.GetPixel(6,3).B == 21 - i, "History order");
            Call(reopened, "DeleteHistory", rows[i]["id"]);
        }
        Check(Directory.GetFiles(root, "*.png").Length == 0, "File cleanup");
        Console.WriteLine("PASS: preview, selection, DIB, shared BMP, PNG fallback, crop bounds, history queue, reload and deletion");
    }
}
