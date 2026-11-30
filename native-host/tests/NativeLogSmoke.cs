using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    internal static class NativeLogSmoke
    {
        private static int Main(string[] args)
        {
            if (args.Length == 3 && args[0] == "--writer")
            {
                NativeLog.Configure(args[1]);
                for (int index = 0; index < 50; index++) NativeLog.Write("child-record-" + args[2] + "-" + index);
                return 0;
            }
            string root = Path.Combine(Path.GetTempPath(), "DeskFlow.LogSmoke." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            try
            {
                NativeLog.Configure(root);
                Dictionary<string, object> payload = new Dictionary<string, object>
                {
                    { "password", "fixture-password" }, { "accessToken", "fixture-token" },
                    { "headers", new Dictionary<string, object> { { "Set-Cookie", "session=fixture-cookie" }, { "X-Trace", "trace-keep" } } },
                    { "nested", new object[] { new Dictionary<string, object> { { "client_secret", "fixture-secret" } } } },
                    { "downloadUrl", "https://fixture-user:fixture-pass@updates.example.test/file?token=fixture-query&currentVersion=0.2.3&X-Amz-Signature=fixture-signature" },
                    { "body", "{\"password\":\"fixture-body\",\"error\":\"keep response details\"}" },
                    { "image", "data:image/png;base64,QUJDREVGR0g=" },
                    { "status", 503 }
                };
                NativeLog.Event("test.event", payload);
                NativeLog.Write("request failed password='fixture-inline secret' Authorization: Bearer fixture-bearer");
                NativeLog.Write("command --password \"fixture-cli secret\" --host localhost");
                NativeLog.Write("response <password>fixture-xml</password> <status>error</status>");
                NativeLog.Write("exception: Cookie: session=fixture-raw-cookie; other=fixture-other-cookie");
                NativeLog.Event("rpc.start", LogRedactor.RpcArguments("save_zentao_config", new object[] { "https://zentao.example.test", "fixture-account", "fixture-rpc-password" }));
                NativeLog.Event("rpc.complete", LogRedactor.Sanitize(new Dictionary<string, object> { { "text", "fixture-clipboard" }, { "id", "keep-id" } }, true));
                string text = File.ReadAllText(NativeLog.PathName);
                foreach (string secret in new[] { "fixture-password", "fixture-token", "fixture-cookie", "fixture-secret", "fixture-user", "fixture-pass", "fixture-query", "fixture-signature", "fixture-body", "QUJDREVGR0g=", "fixture-inline", "fixture-bearer", "fixture-cli", "fixture-xml", "fixture-raw-cookie", "fixture-other-cookie", "fixture-account", "fixture-rpc-password", "fixture-clipboard" })
                    Require(!text.Contains(secret), "Sensitive fixture value reached the log: " + secret);
                Require(text.Contains("trace-keep") && text.Contains("keep response details") && text.Contains("keep-id") &&
                    text.Contains("currentVersion=0.2.3") && text.Contains("503"), "Useful diagnostics were lost during redaction");
                string line = File.ReadAllLines(NativeLog.PathName)[0];
                new JavaScriptSerializer().DeserializeObject(line.Substring(line.IndexOf('{')));

                NativeLog.Write("over-one-megabyte " + new string('x', 1024 * 1024 + 100));
                NativeLog.Write("retained-after-old-limit");
                text = File.ReadAllText(NativeLog.PathName);
                Require(text.Contains("test.event") && text.Contains("retained-after-old-limit"), "The old one-MiB limit discarded history");
                using (FileStream file = new FileStream(NativeLog.PathName, FileMode.Open, FileAccess.Write, FileShare.Read))
                    file.SetLength(DiagnosticLog.ArchiveBytes);
                NativeLog.Write("after-archive");
                string[] archives = Directory.GetFiles(Path.Combine(root, "Logs"), "*.log");
                Require(archives.Length == 1 && File.ReadAllText(archives[0]).Contains("test.event"), "Archive lost earlier records");
                NativeLog.Configure(root);
                NativeLog.Write("after-restart");
                List<Process> writers = new List<Process>();
                for (int index = 0; index < 3; index++)
                    writers.Add(Process.Start(new ProcessStartInfo
                    {
                        FileName = Process.GetCurrentProcess().MainModule.FileName,
                        Arguments = "--writer \"" + root + "\" " + index,
                        UseShellExecute = false, CreateNoWindow = true
                    }));
                Thread[] threads = Enumerable.Range(0, 4).Select(index => new Thread(() =>
                {
                    for (int count = 0; count < 50; count++) NativeLog.Write("thread-record-" + index + "-" + count);
                })).ToArray();
                foreach (Thread thread in threads) thread.Start();
                foreach (Thread thread in threads) thread.Join();
                foreach (Process writer in writers)
                {
                    Require(writer.WaitForExit(10000) && writer.ExitCode == 0, "Concurrent log writer failed");
                    writer.Dispose();
                }
                string[] lines = File.ReadAllLines(NativeLog.PathName);
                Require(lines.Count(item => item.Contains("child-record-")) == 150 &&
                    lines.Count(item => item.Contains("thread-record-")) == 200 &&
                    lines.Any(item => item.Contains("after-archive")) && lines.Any(item => item.Contains("after-restart")),
                    "Concurrent writers or restart lost log records");
                Console.WriteLine("PASS logging: structured/plain/URL/header/CLI/XML redaction, RPC privacy, one-MiB retention, archival, restart, 350 concurrent records");
                return 0;
            }
            catch (Exception exception) { Console.Error.WriteLine(exception); return 1; }
            finally { try { Directory.Delete(root, true); } catch { } }
        }

        private static void Require(bool value, string message)
        {
            if (!value) throw new InvalidOperationException(message);
        }
    }
}
