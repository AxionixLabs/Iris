using System;
using System.Collections;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;

internal static class SubmissionImageSmoke
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("Usage: SubmissionImageSmoke <host-assembly>");
            return 2;
        }

        object form = null;
        string stagedPath = "";
        try
        {
            Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
            Type formType = host.GetType("DeskFlow.Native.MainForm", true);
            form = Activator.CreateInstance(formType, BindingFlags.Instance | BindingFlags.NonPublic,
                null, new object[] { false, false, false }, null);
            string dataUrl;
            using (Bitmap source = new Bitmap(3, 2))
            using (Graphics graphics = Graphics.FromImage(source))
            using (MemoryStream output = new MemoryStream())
            {
                graphics.Clear(Color.CornflowerBlue);
                source.Save(output, ImageFormat.Png);
                dataUrl = "data:image/png;base64," + Convert.ToBase64String(output.ToArray());
            }

            MethodInfo stage = formType.GetMethod("StageSubmissionImage",
                BindingFlags.Instance | BindingFlags.NonPublic);
            IDictionary result = (IDictionary)stage.Invoke(form, new object[] { dataUrl, "clipboard.png" });
            if (!Convert.ToBoolean(result["ok"]))
                throw new InvalidOperationException(Convert.ToString(result["message"]));
            IDictionary item = (IDictionary)result["item"];
            stagedPath = Convert.ToString(item["path"]);
            if (!File.Exists(stagedPath)) throw new FileNotFoundException("Staged image was not written", stagedPath);
            if (Convert.ToInt32(item["width"]) != 3 || Convert.ToInt32(item["height"]) != 2)
                throw new InvalidOperationException("Staged image dimensions were not preserved");
            if (!Convert.ToString(item["preview_data"]).StartsWith("data:image/jpeg;base64,",
                StringComparison.Ordinal))
                throw new InvalidOperationException("Staged image preview was not generated");
            MethodInfo preview = formType.GetMethod("GetSubmissionImageData",
                BindingFlags.Instance | BindingFlags.NonPublic);
            IDictionary previewResult = (IDictionary)preview.Invoke(form, new object[] { stagedPath });
            if (!Convert.ToBoolean(previewResult["ok"]) ||
                !Convert.ToString(previewResult["data"]).StartsWith("data:image/png;base64,",
                    StringComparison.Ordinal))
                throw new InvalidOperationException("Full staged image preview was not returned");
            Console.WriteLine("SUBMISSION_IMAGE_STAGE=PASS");
            Console.WriteLine("SUBMISSION_IMAGE_PREVIEW=PASS");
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
            if (stagedPath.Length > 0) try { File.Delete(stagedPath); } catch { }
            IDisposable disposable = form as IDisposable;
            if (disposable != null) disposable.Dispose();
        }
    }
}
