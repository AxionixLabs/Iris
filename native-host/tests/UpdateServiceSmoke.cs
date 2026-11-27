using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    internal static class UpdateServiceSmoke
    {
        private sealed class TestPaths : IPlatformPaths
        {
            private readonly string root;
            internal TestPaths(string value) { root = value; }
            public string UserDataDirectory { get { return Path.Combine(root, "user"); } }
            public string LocalDataDirectory { get { return Path.Combine(root, "local"); } }
            public string DeviceToolsDirectory { get { return Path.Combine(root, "devices"); } }
            public string DefaultScreenshotDirectory { get { return Path.Combine(root, "screenshots"); } }
            public string WebViewDataDirectory { get { return Path.Combine(root, "webview"); } }
            public string PackagedApplicationDirectory { get { return Path.Combine(root, "legacy-app"); } }
            public string ApplicationInstallDirectory { get { return Path.Combine(root, "install"); } }
            public string UpdateCacheDirectory { get { return Path.Combine(root, "updates"); } }
            public string StableLauncherPath { get { return Path.Combine(root, "install", "DeskFlow.exe"); } }
            public string ExecutablePath { get { return Process.GetCurrentProcess().MainModule.FileName; } }
            public IEnumerable<string> LauncherRoots { get { return new string[0]; } }
            public string DownloadsDirectory { get { return Path.Combine(root, "downloads"); } }
            public string DesktopDirectory { get { return Path.Combine(root, "desktop"); } }
        }

        private static int Main()
        {
            string root = Path.Combine(Path.GetTempPath(), "DeskFlow.UpdateSmoke." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            try
            {
                string packageRoot = Path.Combine(root, "package");
                Directory.CreateDirectory(packageRoot);
                File.WriteAllText(Path.Combine(packageRoot, "DeskFlow.Native.exe"), "smoke-native");
                File.WriteAllText(Path.Combine(packageRoot, "DeskFlow.Updater.exe"), "smoke-updater");
                File.WriteAllText(Path.Combine(packageRoot, "version.json"), "{\"version\":\"0.2.1\",\"channel\":\"stable\"}");
                string archive = Path.Combine(root, "DeskFlow-0.2.1-win-x64.zip");
                ZipFile.CreateFromDirectory(packageRoot, archive, CompressionLevel.Optimal, false);
                string hash = Hash(archive);
                long size = new FileInfo(archive).Length;
                string endpointResponse = Path.Combine(root, "Version.json");
                File.WriteAllText(endpointResponse, new JavaScriptSerializer().Serialize(new Dictionary<string, object>
                {
                    { "updateAvailable", true }, { "latestVersion", "0.2.1" },
                    { "downloadUrl", archive }, { "sha256", hash }, { "size", size },
                    { "mandatory", false },
                    { "releaseNotes", new[] { "更新服务烟测" } },
                }));
                TestPaths paths = new TestPaths(root);
                NativeLog.Configure(paths.LocalDataDirectory);
                VerifyUtf8HttpManifest(paths, archive, hash, size);
                VerifyDiagnosticFailures(paths);
                VerifyHttpDownload(paths, archive, hash);
                UpdateService service = new UpdateService(paths, delegate { return endpointResponse; });
                Require(UpdateService.ResolveEndpoint("http://127.0.0.1:8011/submissions") ==
                    "http://127.0.0.1:8011/deskflow/Version", "local update endpoint resolution failed");
                Require(UpdateService.ResolveEndpoint("https://updates.example.test/api/submissions") ==
                    "https://updates.example.test/deskflow/Version", "online update endpoint resolution failed");
                Dictionary<string, object> checkedState = service.CheckForUpdate();
                Require(Value(checkedState, "status") == "available", "update was not detected");
                service.StartDownload();
                Dictionary<string, object> state = null;
                for (int index = 0; index < 100; index++)
                {
                    state = service.GetState();
                    if (Value(state, "status") == "ready" || Value(state, "status") == "failed") break;
                    Thread.Sleep(50);
                }
                Require(state != null && Value(state, "status") == "ready", "update did not become ready: " + Value(state, "message"));
                string[] applications = Directory.GetDirectories(paths.ApplicationInstallDirectory + Path.DirectorySeparatorChar + "App");
                Require(applications.Length == 1, "staged version directory missing");
                Require(File.Exists(Path.Combine(applications[0], "DeskFlow.Native.exe")), "staged application missing");
                Require(UpdateService.CompareVersions("0.2.0", "0.1.9") > 0, "version comparison failed");
                state = service.ScheduleApply();
                Require(Value(state, "status") == "scheduled", "deferred update was not scheduled");
                Dictionary<string, object> pointer = new JavaScriptSerializer()
                    .Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(paths.ApplicationInstallDirectory, "current.json")));
                Require(Value(pointer, "version") == "0.2.1", "scheduled update version is invalid");
                Require(Path.GetFullPath(Value(pointer, "path")) == Path.GetFullPath(applications[0]), "scheduled update path is invalid");
                string log = File.ReadAllText(NativeLog.PathName);
                foreach (string phase in new[] { "update.check.start", "update.http.request", "update.http.response", "update.manifest.body", "update.check.complete", "update.download.start", "update.download.progress", "update.download.hash", "update.extract.entry", "update.download.ready", "update.schedule.saved" })
                    Require(log.Contains(phase), "Missing update diagnostic phase: " + phase);
                Require(log.Contains("currentVersion=") && log.Contains("elapsed_ms") && log.Contains("更新机制测试版本"),
                    "Request version, timing or UTF-8 response body was lost");
                Console.WriteLine(new JavaScriptSerializer().Serialize(state));
                Console.WriteLine("PASS update diagnostics: HTTP success/503, encoded query secrets, cookies, invalid JSON/manifest, download/hash/extraction/schedule and full error details");
                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine(exception);
                return 1;
            }
            finally
            {
                try { Directory.Delete(root, true); } catch { }
            }
        }

        private static void VerifyUtf8HttpManifest(TestPaths paths, string archive, string hash, long size)
        {
            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            string note = "更新机制测试版本 0.2.1。";
            string response = new JavaScriptSerializer().Serialize(new Dictionary<string, object>
            {
                { "updateAvailable", true }, { "latestVersion", "0.2.1" },
                { "downloadUrl", archive }, { "sha256", hash }, { "size", size },
                { "mandatory", false }, { "releaseNotes", new[] { note } }
            });
            Thread server = new Thread(delegate()
            {
                try
                {
                    using (TcpClient client = listener.AcceptTcpClient())
                    using (NetworkStream stream = client.GetStream())
                    {
                        byte[] request = new byte[4096];
                        stream.Read(request, 0, request.Length);
                        byte[] body = Encoding.UTF8.GetBytes(response);
                        byte[] header = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n");
                        stream.Write(header, 0, header.Length);
                        stream.Write(body, 0, body.Length);
                    }
                }
                finally { listener.Stop(); }
            });
            server.IsBackground = true;
            server.Start();
            UpdateService service = new UpdateService(paths,
                delegate { return "http://127.0.0.1:" + port + "/deskflow/Version"; });
            Dictionary<string, object> state = service.CheckForUpdate();
            object raw;
            string[] notes = state.TryGetValue("release_notes", out raw) ? raw as string[] : null;
            Require(Value(state, "status") == "available", "UTF-8 HTTP manifest was not accepted");
            Require(notes != null && notes.Length == 1 && notes[0] == note,
                "UTF-8 release notes were decoded incorrectly");
            server.Join(2000);
        }

        private static void VerifyDiagnosticFailures(TestPaths paths)
        {
            WithHttpFixture("503 Service Unavailable", Encoding.UTF8.GetBytes(
                "{\"message\":\"fixture service unavailable\",\"password\":\"update-fixture-password\",\"nested\":{\"token\":\"update-fixture-token\"}}"), delegate(string url)
            {
                UpdateService service = new UpdateService(paths, () => url + "?access%5Ftoken=update-fixture-query");
                Require(Value(service.CheckForUpdate(), "status") == "failed", "HTTP error unexpectedly succeeded");
            });
            WithHttpFixture("200 OK", Encoding.UTF8.GetBytes("invalid-json password='update-fixture-inline'"), delegate(string url)
            {
                Require(Value(new UpdateService(paths, () => url).CheckForUpdate(), "status") == "failed", "Invalid JSON unexpectedly succeeded");
            });
            WithHttpFixture("200 OK", Encoding.UTF8.GetBytes("{\"updateAvailable\":true}"), delegate(string url)
            {
                Require(Value(new UpdateService(paths, () => url).CheckForUpdate(), "status") == "failed", "Missing manifest fields unexpectedly succeeded");
            });
            WithHttpFixture("200 OK", Encoding.UTF8.GetBytes("{\"updateAvailable\":false}"), delegate(string url)
            {
                Require(Value(new UpdateService(paths, () => url).CheckForUpdate(), "status") == "up_to_date", "No-update response regressed");
            });
            string log = File.ReadAllText(NativeLog.PathName);
            Require(log.Contains("503") && log.Contains("fixture service unavailable") && log.Contains("update.http.failed") &&
                log.Contains("WebException") && log.Contains("update.check.failed"), "HTTP error body/status/stack trace was not recorded");
            foreach (string secret in new[] { "update-fixture-password", "update-fixture-token", "update-fixture-query", "update-fixture-cookie", "update-fixture-inline" })
                Require(!log.Contains(secret), "Update diagnostics leaked a sensitive fixture value");
        }

        private static void VerifyHttpDownload(TestPaths paths, string archive, string hash)
        {
            WithHttpFixture("200 OK", File.ReadAllBytes(archive), delegate(string url)
            {
                string manifest = Path.Combine(paths.LocalDataDirectory, "http-download.json");
                File.WriteAllText(manifest, new JavaScriptSerializer().Serialize(new Dictionary<string, object>
                {
                    { "updateAvailable", true }, { "latestVersion", "0.2.1" }, { "downloadUrl", url },
                    { "sha256", hash }, { "size", new FileInfo(archive).Length }
                }));
                UpdateService service = new UpdateService(paths, () => manifest);
                Require(Value(service.CheckForUpdate(), "status") == "available", "HTTP download manifest failed");
                service.StartDownload();
                Stopwatch timer = Stopwatch.StartNew();
                while (Value(service.GetState(), "status") == "downloading" && timer.ElapsedMilliseconds < 10000) Thread.Sleep(20);
                Require(Value(service.GetState(), "status") == "ready", "HTTP package download failed");
            });
        }

        private static void WithHttpFixture(string status, byte[] body, Action<string> test)
        {
            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            Exception serverError = null;
            Thread server = new Thread(delegate()
            {
                try
                {
                    using (TcpClient client = listener.AcceptTcpClient())
                    using (NetworkStream stream = client.GetStream())
                    {
                        stream.ReadTimeout = 10000;
                        using (StreamReader reader = new StreamReader(stream, Encoding.ASCII, false, 4096, true))
                        {
                            string line;
                            while (!String.IsNullOrEmpty(line = reader.ReadLine())) { }
                        }
                        byte[] header = Encoding.ASCII.GetBytes("HTTP/1.1 " + status +
                            "\r\nContent-Type: application/json; charset=utf-8\r\nSet-Cookie: session=update-fixture-cookie\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n");
                        stream.Write(header, 0, header.Length);
                        stream.Write(body, 0, body.Length);
                    }
                }
                catch (Exception exception) { serverError = exception; }
                finally { listener.Stop(); }
            });
            server.IsBackground = true;
            server.Start();
            try { test("http://127.0.0.1:" + port + "/fixture"); }
            finally
            {
                listener.Stop();
                Require(server.Join(2000), "HTTP fixture did not stop");
            }
            Require(serverError == null, "HTTP fixture failed: " + serverError);
        }

        private static string Hash(string path)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream stream = File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }

        private static string Value(Dictionary<string, object> value, string key)
        {
            object raw;
            return value != null && value.TryGetValue(key, out raw) ? Convert.ToString(raw) : "";
        }

        private static void Require(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }
    }
}
