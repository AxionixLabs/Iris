using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace DeskFlow.Native
{
    internal static class SubmissionActualImagesSmoke
    {
        private static int Main(string[] args)
        {
            string root = Path.Combine(Path.GetTempPath(), "DeskFlow.ActualImages." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            NativeLog.Configure(root);
            TcpListener server = new TcpListener(IPAddress.Loopback, 0);
            server.Start();
            List<string> requests = new List<string>();
            Exception serverError = null;
            Thread receiver = new Thread(delegate()
            {
                try
                {
                    for (int index = 0; index < 3; index++)
                    using (TcpClient client = server.AcceptTcpClient())
                    using (NetworkStream stream = client.GetStream())
                    {
                        stream.ReadTimeout = 30000;
                        MemoryStream header = new MemoryStream();
                        while (true)
                        {
                            int value = stream.ReadByte();
                            if (value < 0) throw new EndOfStreamException();
                            header.WriteByte((byte)value);
                            if (Encoding.ASCII.GetString(header.ToArray()).EndsWith("\r\n\r\n")) break;
                        }
                        string headers = Encoding.ASCII.GetString(header.ToArray());
                        if (headers.IndexOf("100-continue", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            byte[] interim = Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n");
                            stream.Write(interim, 0, interim.Length);
                        }
                        int length = Int32.Parse(Regex.Match(headers, @"Content-Length:\s*(\d+)", RegexOptions.IgnoreCase).Groups[1].Value);
                        byte[] body = new byte[length];
                        int offset = 0;
                        while (offset < length)
                        {
                            int read = stream.Read(body, offset, length - offset);
                            if (read == 0) throw new EndOfStreamException();
                            offset += read;
                        }
                        lock (requests) requests.Add(Encoding.UTF8.GetString(body));
                        byte[] response = Encoding.UTF8.GetBytes("{\"status\":\"queued\",\"submissionId\":\"actual-image-fixture\"}");
                        byte[] responseHeaders = Encoding.ASCII.GetBytes("HTTP/1.1 202 Accepted\r\nContent-Type: application/json\r\nContent-Length: " + response.Length + "\r\nConnection: close\r\n\r\n");
                        stream.Write(responseHeaders, 0, responseHeaders.Length);
                        stream.Write(response, 0, response.Length);
                    }
                }
                catch (Exception exception) { serverError = exception; }
            });
            receiver.IsBackground = true;
            receiver.Start();
            try
            {
                string actual = Path.Combine(root, "replacement.png");
                string expected = Path.Combine(root, "expected.png");
                string defaultFrame = Path.Combine(root, "default.png");
                SaveImage(actual, Color.Red); SaveImage(expected, Color.Green); SaveImage(defaultFrame, Color.Blue);
                byte[] original = File.ReadAllBytes(actual);
                string frameData = "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(defaultFrame));
                string endpoint = "http://127.0.0.1:" + ((IPEndPoint)server.LocalEndpoint).Port + "/submissions";
                using (PhoneMonitorService service = new PhoneMonitorService(() => "", () => "", () => args[1], root, null, endpoint))
                {
                    DateTime start = DateTime.Now.AddSeconds(-2);
                    string session = Path.Combine(root, "PhoneMonitor", "fixture");
                    Directory.CreateDirectory(session);
                    string log = Path.Combine(session, "all.log");
                    File.WriteAllText(log, "# fixture log\n");
                    Type segmentType = typeof(PhoneMonitorService).GetNestedType("VideoSegment", BindingFlags.NonPublic);
                    IList segments = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(segmentType));
                    object segment = Activator.CreateInstance(segmentType, true);
                    segmentType.GetField("Path", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment, args[0]);
                    segmentType.GetField("StartedAt", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment, start);
                    segmentType.GetField("EndedAt", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment, start.AddSeconds(2));
                    segmentType.GetField("MediaDurationSeconds", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(segment, 2.0);
                    segments.Add(segment);
                    MethodInfo submit = typeof(PhoneMonitorService).GetMethod("SubmitAnalysisCore", BindingFlags.Instance | BindingFlags.NonPublic);
                    Func<string, bool, string, Dictionary<string, object>[], Dictionary<string, object>> invoke =
                        (id, includeFrame, imageData, images) => (Dictionary<string, object>)submit.Invoke(service, new object[]
                        {
                            id, "fixture", session, log, "", Path.Combine(session,"logs"), start, start.AddSeconds(2),
                            "Fixture", segments, false, 1.0, 5, id.StartsWith("ai") ? "ai_one_click" : "manual_review",
                            "", "fixture-token", "Fixture", "Fixture prompt", "", images, imageData, true, includeFrame
                        });
                    Func<string, string, Dictionary<string, object>> image = (path, role) => new Dictionary<string, object> { { "path", path }, { "role", role } };
                    foreach (string mode in new[] { "ai", "manual" })
                    {
                        Dictionary<string, object> missing = invoke(mode + "-missing", false, frameData, new Dictionary<string, object>[0]);
                        Require(!Convert.ToBoolean(missing["ok"]) && Convert.ToString(missing["message"]).Contains("至少一张实际结果图片"), "Deleted frame with no replacement was accepted");
                        Dictionary<string, object> expectedOnly = invoke(mode + "-expected", false, frameData, new[] { image(expected,"expected_screenshot") });
                        Require(!Convert.ToBoolean(expectedOnly["ok"]) && Convert.ToString(expectedOnly["message"]).Contains("至少一张实际结果图片"), "Expected image incorrectly satisfied actual-image requirement");
                    }
                    Require(!Directory.Exists(Path.Combine(session, "screenshots")), "Deleted frame was silently regenerated before validation");
                    var replacement = new[] { image(actual,"defect_screenshot"), image(expected,"expected_screenshot") };
                    Dictionary<string, object> manual = invoke("manual-replacement", false, frameData, replacement);
                    Require(Convert.ToBoolean(manual["ok"]), "Manual replacement failed: " + Convert.ToString(manual["message"]));
                    Dictionary<string, object> ai = invoke("ai-replacement", false, frameData, new[] { image(actual,"defect_screenshot") });
                    Require(Convert.ToBoolean(ai["ok"]), "AI replacement failed: " + Convert.ToString(ai["message"]));
                    Require(Convert.ToString(ai["screenshot_path"]) == actual && !Directory.Exists(Path.Combine(session, "screenshots")), "Replacement was ignored or a deleted frame was regenerated");
                    using (Image reference = Image.FromFile(Convert.ToString(ai["reference_screenshot_path"])))
                    {
                        Require(reference.Width == 240 && reference.Height == 533, "Reference dimensions changed");
                        using (Bitmap pixels = new Bitmap(reference)) Require(pixels.GetPixel(120,260).R > 200 && pixels.GetPixel(120,260).B < 30, "Reference did not use the replacement image");
                    }
                    Require(File.ReadAllBytes(actual).SequenceEqual(original), "Replacement original was modified");
                    Require(!Directory.GetFiles(root,"*_reference_*.jpg").Any(), "Reference image was written next to the user's original");
                    Dictionary<string, object> kept = invoke("manual-default", true, frameData, new Dictionary<string, object>[0]);
                    Require(Convert.ToBoolean(kept["ok"]) && Convert.ToString(kept["screenshot_path"]) != actual,
                        "Kept default frame no longer submits normally");
                    Require(receiver.Join(2000) && serverError == null, "Multipart fixture failed: " + serverError);
                    Require(requests.Count == 3, "A rejected submission reached the server");
                    Require(requests[0].Contains("actual_01_replacement.png") && requests[1].Contains("actual_01_replacement.png"), "Replacement was not sent as an actual image");
                    Require(!requests[0].Contains("_annotated.png") && !requests[1].Contains("_annotated.png"), "Deleted frame reached multipart upload");
                    foreach (string request in requests)
                        Require(Regex.Matches(request, "\r\n\r\ndefect_screenshot\r\n").Count == 1, "Actual image was duplicated in multipart roles");
                }
                Console.WriteLine("PASS actual images=AI/manual required validation, expected-only rejection, deleted frame omitted, replacement reference pixels, originals preserved, multipart roles/no duplication, retained frame unchanged");
                return 0;
            }
            catch (Exception exception) { Console.Error.WriteLine(exception); return 1; }
            finally
            {
                server.Stop();
                receiver.Join(1000);
                try { Directory.Delete(root, true); } catch { }
            }
        }

        private static void SaveImage(string path, Color color)
        {
            using (Bitmap bitmap = new Bitmap(40,80))
            using (Graphics graphics = Graphics.FromImage(bitmap)) { graphics.Clear(color); bitmap.Save(path,ImageFormat.Png); }
        }
        private static void Require(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
    }
}
