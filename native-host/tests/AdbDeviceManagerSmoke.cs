using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace DeskFlow.Native
{
    internal static class AdbDeviceManagerSmoke
    {
        private static string root;
        private static string executable;

        private static int Main(string[] args)
        {
            root = Environment.GetEnvironmentVariable("DESKFLOW_DEVICE_TEST_ROOT");
            if (args.Length > 0) return FakeAdb(args);
            root = Path.Combine(Path.GetTempPath(), "DeskFlow.AdbManager." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            executable = Process.GetCurrentProcess().MainModule.FileName;
            Environment.SetEnvironmentVariable("DESKFLOW_DEVICE_TEST_ROOT", root);
            NativeLog.Configure(root);
            try
            {
                TestFrames();
                TestColdStartup();
                DeviceConnectionNotificationSmoke.Run();
                TestDiscoveryAndRecovery();
                TestFallback();
                TestMissingAdb();
                TestSlowDetails();
                TestScrcpyStartupSerialization();
                TestExternalScrcpyRecovery();
                TestExternalScrcpyRetryLimit();
                TestTaskStateEvents();
                TestBusinessLifecycle();
                Console.WriteLine("PASS: device notification timing/stale events/recording readiness, framing, states, event deduplication, polling fallback, stale-query race, listener recovery, shutdown, serialized scrcpy startup, scrcpy failure retry/three-retry limit/reconnect/user close/stale callbacks/cancellation, capture startup/disconnect race, native automatic capture/reconnect, concurrent frozen reports, idempotent startup");
                return 0;
            }
            catch (Exception exception) { Console.Error.WriteLine(exception); return 1; }
            finally
            {
                Environment.SetEnvironmentVariable("DESKFLOW_DEVICE_TEST_ROOT", null);
                try { Directory.Delete(root, true); } catch { }
            }
        }

        private static void TestFrames()
        {
            string payload = "phone\tdevice model:测试手机\n";
            using (MemoryStream bytes = new MemoryStream())
            {
                WriteFrame(bytes, payload);
                WriteFrame(bytes, "");
                WriteFrame(bytes, "phone\toffline\n");
                bytes.Position = 0;
                using (Stream fragmented = new FragmentedStream(bytes))
                {
                    Require(AdbDeviceManager.ReadSnapshot(fragmented) == payload, "Fragmented UTF-8 frame was lost");
                    Require(AdbDeviceManager.ReadSnapshot(fragmented) == "", "Empty snapshot was lost");
                    Require(AdbDeviceManager.ReadSnapshot(fragmented).Contains("offline"), "Adjacent frames were mixed");
                }
            }
            foreach (bool windowsText in new[] { false, true })
            {
                string first = "alpha\tdevice model:测试手机\nbeta\tunauthorized\n";
                string second = "alpha\toffline\nbeta\tdevice model:Second\n";
                using (MemoryStream bytes = new MemoryStream())
                {
                    WriteCliFrame(bytes, first, windowsText);
                    WriteCliFrame(bytes, "", windowsText);
                    WriteCliFrame(bytes, second, windowsText);
                    bytes.Position = 0;
                    using (Stream stream = new AdbTrackingStream(new FragmentedStream(bytes)))
                    {
                        Require(AdbDeviceManager.ReadSnapshot(stream) == first, "CLI UTF-8/multi-device frame was corrupted");
                        Require(AdbDeviceManager.ReadSnapshot(stream) == "", "CLI empty frame was lost");
                        Require(AdbDeviceManager.ReadSnapshot(stream) == second, "CLI CRLF expansion corrupted adjacent frames");
                    }
                }
            }
            foreach (string malformed in new[] { "zzzz", "0010short", "00" })
            {
                bool rejected = false;
                try { AdbDeviceManager.ReadSnapshot(new MemoryStream(Encoding.ASCII.GetBytes(malformed))); }
                catch (InvalidDataException) { rejected = true; }
                catch (IOException) { rejected = true; }
                Require(rejected, "Malformed/truncated frame accepted");
            }
            Dictionary<string, object>[] parsed = AdbDeviceManager.ParseDevices(
                "List of devices attached\r\na device model:Phone\r\nb unauthorized\r\nc offline\r\n" +
                "d authorizing\r\ne recovery\r\nf no permissions (missing rules)\r\n");
            Require(parsed.Length == 6, "Device list parsing failed");
            Require((string)parsed[3]["state"] == "connecting", "Authorizing must wait for initialization");
            Require((string)parsed[4]["state"] == "error" && (string)parsed[5]["state"] == "error", "Unsupported/permission states must block capture");
        }

        private static void TestColdStartup()
        {
            WriteState("alpha\tdevice model:Preconnected\n");
            Flag("require-server"); Flag("hold-server");
            int queries = QueryCount(), trackers = Directory.GetFiles(root, "tracker-*").Length;
            int preparations = Directory.GetFiles(root, "prepare-*").Length;
            try
            {
                var owned = new List<string>();
                using (var manager = new AdbDeviceManager(() => executable, process => { lock (owned) owned.Add(process.StartInfo.Arguments); }, 60000, 80))
                {
                    manager.Start();
                    Wait(() => Directory.GetFiles(root, "prepare-*").Length > preparations, "server preparation begins");
                    Task<AdbDeviceSnapshot> firstReader = Task.Run(() => manager.GetSnapshot());
                    Thread.Sleep(120);
                    Require(QueryCount() == queries && Directory.GetFiles(root, "tracker-*").Length == trackers,
                        "Discovery raced ADB server startup");
                    Unflag("hold-server");
                    Wait(() => manager.Current.Tracking && manager.Current.IsOnline("alpha"), "preconnected phone after server readiness");
                    Require(firstReader.Wait(3000) && firstReader.Result.IsOnline("alpha"), "First reader lost preconnected phone");
                    Require(Directory.GetFiles(root, "prepare-*").Length == preparations + 1, "Startup launched competing start-server commands");
                    lock (owned) Require(!owned.Contains("start-server"), "Shared ADB daemon inherited the kill-on-close job");
                    int baseline = QueryCount();
                    Require(manager.GetSnapshot().IsOnline("alpha") && QueryCount() == baseline,
                        "Late subscriber could not read initial cached devices");
                }
                Unflag("server-ready"); Flag("fail-server");
                using (var manager = new AdbDeviceManager(() => executable, null, 60000, 80))
                {
                    manager.Start();
                    Wait(() => manager.Current.Error.Length > 0 || manager.Current.TrackingError.Length > 0, "startup failure is observable");
                    Unflag("fail-server");
                    Wait(() => manager.Current.Tracking && manager.Current.IsOnline("alpha") && manager.Current.Error.Length == 0 && manager.Current.TrackingError.Length == 0,
                        "startup failure recovers without manual refresh");
                }
                Flag("hold-server");
                var closing = new AdbDeviceManager(() => executable, null, 60000, 80);
                int beforeClose = Directory.GetFiles(root, "prepare-*").Length;
                closing.Start();
                Wait(() => Directory.GetFiles(root, "prepare-*").Length > beforeClose, "shutdown during preparation");
                var elapsed = Stopwatch.StartNew(); closing.Dispose();
                Require(elapsed.ElapsedMilliseconds < 3000, "Shutdown leaked a blocked startup process");
                Console.WriteLine("PASS cold discovery: serialized server readiness, preconnected phone, late reader, failed startup recovery and shutdown");
            }
            finally { Unflag("hold-server"); Unflag("require-server"); Unflag("fail-server"); }
        }

        private static void TestSlowDetails()
        {
            WriteState("alpha\tdevice model:Basic\n");
            Flag("slow-details");
            try
            {
                using (var service = new AndroidDeviceService(PhoneMonitorService.LocalSubmissionEndpoint, new FakePlatform()))
                {
                    var manager = (AdbDeviceManager)typeof(AndroidDeviceService).GetField("deviceManager", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                    Wait(() => manager.Current.IsOnline("alpha"), "basic list before slow getprop");
                    var watch = Stopwatch.StartNew();
                    var result = (Dictionary<string, object>)service.GetDevices();
                    Require(((Dictionary<string, object>[])result["devices"]).Length == 1 && watch.ElapsedMilliseconds < 500,
                        "Initial device list waited for slow shell details");
                    Wait(() => File.Exists(Path.Combine(root, "details-started")), "details queued in background");
                    bool enriched = false;
                    service.DevicesChanged += state => {
                        if (((Dictionary<string, object>[])state["devices"]).Any(device => Convert.ToString(device["model"]) == "Detailed Phone")) enriched = true;
                    };
                    Unflag("slow-details");
                    Wait(() => enriched, "background details pushed to late UI");
                    Console.WriteLine("PASS initial device list returns before slow details and pushes enrichment afterward");
                }
            }
            finally { Unflag("slow-details"); Unflag("details-started"); }
        }

        private static void TestDiscoveryAndRecovery()
        {
            WriteState("alpha\tunauthorized\nbeta\tdevice model:Phone\n");
            List<Process> children = new List<Process>();
            List<AdbDeviceSnapshot> updates = new List<AdbDeviceSnapshot>();
            using (AdbDeviceManager manager = new AdbDeviceManager(() => executable,
                process => { lock (children) children.Add(process); }, 60000, 80))
            {
                manager.Changed += update => { lock (updates) updates.Add(update); };
                manager.Start();
                Wait(() => manager.Current.Tracking && manager.Current.StateOf("alpha") == "unauthorized", "initial tracking");
                Require(manager.Current.IsOnline("beta") && !manager.Current.IsOnline("alpha"), "Unauthorized phone allowed capture");
                Thread.Sleep(200); // Let the initial fallback complete before measuring idle work.
                int queries = QueryCount();
                int stableTrackers = Directory.GetFiles(root, "tracker-*").Length;
                long revision = manager.Current.Revision;
                long betaConnection = manager.Current.ConnectionRevisionOf("beta");
                for (int index = 0; index < 20; index++) manager.GetSnapshot();
                Thread.Sleep(300);
                Require(QueryCount() == queries, "Cached reads or idle tracking launched extra adb devices processes");
                Require(manager.Current.Revision == revision, "Unchanged devices generated duplicate events");

                WriteState("alpha\tconnecting\nbeta\tdevice model:Phone\n");
                Wait(() => manager.Current.StateOf("alpha") == "connecting", "connecting state");
                Require(manager.Current.ConnectionRevisionOf("beta") == betaConnection,
                    "Unrelated device changes invalidated an existing connection");
                WriteState("alpha\tdevice model:Ready\nbeta\toffline\n");
                Wait(() => manager.Current.IsOnline("alpha") && manager.Current.StateOf("beta") == "offline", "authorization and offline");
                Require(manager.Current.ConnectionRevisionOf("beta") == 0, "Offline device retained an active connection token");
                Dictionary<string, object>[] copy = manager.Current.Devices;
                copy[0]["state"] = "offline";
                Require(manager.Current.IsOnline("alpha"), "Consumer mutated the shared state cache");

                WriteState("alpha\tdevice model:Ready\n");
                Wait(() => manager.Current.StateOf("beta") == "disconnected", "device removal");
                lock (updates) Require(updates.Any(update => ((Dictionary<string, object>[])update.ToDictionary()["changes"])
                    .Any(change => (string)change["serial"] == "beta" && (string)change["state"] == "disconnected")), "Disconnect transition was not delivered");

                // Pause a manual query after it captured the old state. The newer
                // tracker event must survive when the stale command completes.
                Flag("hold-query");
                Task<AdbDeviceSnapshot> oldQuery = Task.Run(() => manager.GetSnapshot(true));
                Wait(() => File.Exists(Path.Combine(root, "query-started")), "delayed query");
                WriteState("alpha\toffline\n");
                Wait(() => manager.Current.StateOf("alpha") == "offline", "event during query");
                Unflag("hold-query");
                Require(oldQuery.Wait(3000), "Delayed query did not complete");
                Require(manager.Current.StateOf("alpha") == "offline", "Stale query overwrote a newer tracker event");
                Require(Directory.GetFiles(root, "tracker-*").Length == stableTrackers,
                    "Normal Windows CLI device transitions restarted the tracker");

                int trackers = Directory.GetFiles(root, "tracker-*").Length;
                Flag("crash-track");
                Wait(() => Directory.GetFiles(root, "tracker-*").Length > trackers && manager.Current.Tracking, "listener restart");
                Require(manager.Current.StateOf("alpha") == "offline", "Listener restart changed device connectivity");
            }
            lock (children) foreach (Process child in children)
            {
                try { Require(child.HasExited, "Manager leaked an adb child process"); }
                catch (InvalidOperationException) { } // A disposed Process has already been reaped.
            }
        }

        private static void TestFallback()
        {
            Unflag("query-started");
            WriteState("alpha\tdevice model:Phone\n");
            using (AdbDeviceManager manager = new AdbDeviceManager(() => executable, null, 200, 80))
            {
                manager.Start();
                Wait(() => manager.Current.Tracking && manager.Current.IsOnline("alpha"), "fallback startup");
                Flag("hold-events");
                WriteState("alpha\tunauthorized\n");
                Wait(() => manager.Current.StateOf("alpha") == "unauthorized", "fallback repairs missed event");
                Flag("query-fail");
                manager.GetSnapshot(true);
                Require(manager.Current.StateOf("alpha") == "error" && manager.Current.Error.Length > 0,
                    "Failed ADB query was mistaken for a physical disconnect");
                Unflag("query-fail");
                WriteState("alpha\tdevice model:Recovered\n");
                manager.GetSnapshot(true);
                Require(manager.Current.IsOnline("alpha"), "Fallback did not recover from ADB failure");
                Unflag("hold-events");
                WriteState("");
                Wait(() => manager.Current.Devices.Length == 0, "empty snapshot removes final device");
            }
        }

        private static void TestMissingAdb()
        {
            using (AdbDeviceManager manager = new AdbDeviceManager(() => "", null, 60000, 80))
            {
                AdbDeviceSnapshot snapshot = manager.GetSnapshot();
                Require(snapshot.Initialized && !snapshot.Available && !snapshot.IsOnline("alpha") && snapshot.Error.Length > 0,
                    "Missing adb must report an environment error");
            }
        }

        private static void TestScrcpyStartupSerialization()
        {
            WriteState("alpha\tdevice model:Phone\n");
            Flag("hold-external-ready");
            using (Process display = new Process { StartInfo = new ProcessStartInfo(executable, "--serial=alpha")
                { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true } })
            using (Process recorder = new Process { StartInfo = new ProcessStartInfo(executable, "--serial=alpha --record=fixture")
                { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true } })
            {
                Task first = Task.Run(() => ScrcpyProcessStarter.Start(display, "alpha", null));
                Wait(() => File.Exists(Path.Combine(root, "external-started")), "first scrcpy startup");
                int recorders = Directory.GetFiles(root, "monitor-recorder-*").Length;
                Task second = Task.Run(() => ScrcpyProcessStarter.Start(recorder, "alpha", null));
                try
                {
                    Thread.Sleep(250);
                    Require(!second.IsCompleted && Directory.GetFiles(root, "monitor-recorder-*").Length == recorders,
                        "Recorder uploaded its server while the display was still starting");
                    Unflag("hold-external-ready");
                    Require(Task.WaitAll(new[] { first, second }, 3000), "Serialized scrcpy startup did not complete");
                    Require(Directory.GetFiles(root, "monitor-recorder-*").Length == recorders + 1,
                        "Recorder did not start after the display became ready");
                }
                finally
                {
                    Unflag("hold-external-ready");
                    foreach (Process process in new[] { display, recorder })
                        try { if (!process.HasExited) { process.Kill(); process.WaitForExit(1000); } } catch { }
                }
            }
            Unflag("external-started");
        }

        private static void TestExternalScrcpyRecovery()
        {
            WriteState("alpha\tdevice model:Phone\n");
            using (AndroidDeviceService service = new AndroidDeviceService(PhoneMonitorService.LocalSubmissionEndpoint, new FakePlatform()))
            {
                AdbDeviceManager manager = (AdbDeviceManager)typeof(AndroidDeviceService)
                    .GetField("deviceManager", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                Wait(() => manager.Current.IsOnline("alpha"), "scrcpy recovery device discovery");
                Flag("external-fail");
                int starts = Directory.GetFiles(root, "external-instance-*").Length;
                Dictionary<string, object> failedStart = service.StartExternalScrcpy("alpha", "Phone");
                Require(!Convert.ToBoolean(failedStart["ok"]) && Convert.ToBoolean(failedStart["retrying"]) &&
                    Convert.ToInt32(failedStart["retry_attempt"]) == 1,
                    "Failed scrcpy startup did not report its pending native retry");
                Wait(() => Convert.ToBoolean(service.GetExternalScrcpyState()["retrying"]), "failed server connection schedules retry");
                Unflag("external-fail");
                Wait(() => Directory.GetFiles(root, "external-instance-*").Length >= starts + 2 &&
                    Convert.ToBoolean(service.GetExternalScrcpyState()["active"]), "native scrcpy retry without frontend RPC");
                Require(!Convert.ToBoolean(service.GetExternalScrcpyState()["retrying"]) &&
                    Convert.ToInt32(service.GetExternalScrcpyState()["retry_attempt"]) == 0,
                    "Recovered scrcpy session still reported a pending failure");

                Flag("external-exit");
                Wait(() => !Convert.ToBoolean(service.GetExternalScrcpyState()["active"]) &&
                    !Convert.ToBoolean(service.GetExternalScrcpyState()["retrying"]), "normal scrcpy user close");
                starts = Directory.GetFiles(root, "external-instance-*").Length;
                typeof(AndroidDeviceService).GetMethod("QueueDeviceReconciliation", BindingFlags.Instance | BindingFlags.NonPublic)
                    .Invoke(service, null);
                Thread.Sleep(250);
                Require(Directory.GetFiles(root, "external-instance-*").Length == starts,
                    "Reconciliation reopened a normally closed window");

                WriteState("");
                Wait(() => !manager.Current.IsOnline("alpha"), "scrcpy unplug");
                Unflag("external-exit");
                // Wait until the native disconnect reconciliation has consumed
                // this frame, then reconnect without any frontend start request.
                Wait(() => !(bool)typeof(AndroidDeviceService).GetField("externalScrcpyClosedByUser",
                    BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service), "scrcpy disconnect resets user close");
                WriteState("alpha\tdevice model:Phone\n");
                Wait(() => manager.Current.IsOnline("alpha") && Convert.ToBoolean(service.GetExternalScrcpyState()["active"]),
                    "scrcpy reconnect without frontend RPC");

                ExternalScrcpySession oldSession = (ExternalScrcpySession)typeof(AndroidDeviceService)
                    .GetField("externalScrcpySession", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                service.StopExternalScrcpy();
                service.StartExternalScrcpy("alpha", "Phone");
                int newPid = Convert.ToInt32(service.GetExternalScrcpyState()["pid"]);
                typeof(AndroidDeviceService).GetMethod("OnExternalScrcpyExited", BindingFlags.Instance | BindingFlags.NonPublic)
                    .Invoke(service, new object[] { oldSession, 1 });
                Thread.Sleep(250);
                Require(Convert.ToInt32(service.GetExternalScrcpyState()["pid"]) == newPid &&
                    !Convert.ToBoolean(service.GetExternalScrcpyState()["retrying"]), "Stale exit callback affected a new session");

                service.StopExternalScrcpy();
                Flag("external-fail");
                service.StartExternalScrcpy("alpha", "Phone");
                Wait(() => Convert.ToBoolean(service.GetExternalScrcpyState()["retrying"]), "scrcpy cancellation pending retry");
                service.StopExternalScrcpy();
                starts = Directory.GetFiles(root, "external-instance-*").Length;
                Unflag("external-fail");
                Thread.Sleep(1250);
                Require(!Convert.ToBoolean(service.GetExternalScrcpyState()["active"]) &&
                    Directory.GetFiles(root, "external-instance-*").Length == starts, "Explicit stop failed to cancel retry");
            }
        }

        private static void TestExternalScrcpyRetryLimit()
        {
            WriteState("alpha\tdevice model:Phone\n");
            using (AndroidDeviceService service = new AndroidDeviceService(PhoneMonitorService.LocalSubmissionEndpoint, new FakePlatform()))
            {
                AdbDeviceManager manager = (AdbDeviceManager)typeof(AndroidDeviceService)
                    .GetField("deviceManager", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                Wait(() => manager.Current.IsOnline("alpha"), "bounded retry device discovery");
                Flag("external-fail");
                int starts = Directory.GetFiles(root, "external-instance-*").Length;
                int exhaustedNotifications = 0;
                service.DeviceTasksChanged += delegate(Dictionary<string, object> state)
                {
                    if (Convert.ToBoolean(((Dictionary<string, object>)state["external_scrcpy"])["retry_exhausted"]))
                        Interlocked.Increment(ref exhaustedNotifications);
                };
                Stopwatch elapsed = Stopwatch.StartNew();
                service.StartExternalScrcpy("alpha", "Phone");
                Wait(() => Convert.ToBoolean(service.GetExternalScrcpyState()["retry_exhausted"]),
                    "three failed retries reach the limit", 15000);
                Dictionary<string, object> exhausted = service.GetExternalScrcpyState();
                Require(elapsed.ElapsedMilliseconds >= 6900 &&
                    Directory.GetFiles(root, "external-instance-*").Length == starts + 4,
                    "Expected initial startup plus exactly three retries after waiting 1, 2, and 4 seconds");
                Require(!Convert.ToBoolean(exhausted["ok"]) && !Convert.ToBoolean(exhausted["active"]) &&
                    !Convert.ToBoolean(exhausted["retrying"]) && Convert.ToInt32(exhausted["retry_attempt"]) == 3 &&
                    Convert.ToString(exhausted["message"]).Contains("已停止重试"),
                    "Retry limit did not expose a terminal failure");
                Wait(() => Volatile.Read(ref exhaustedNotifications) > 0, "final failure task notification");

                // Even if the underlying problem has cleared, neither the health
                // check nor repeated React startup requests may bypass the cap.
                Unflag("external-fail");
                int previousNotifications = Volatile.Read(ref exhaustedNotifications);
                typeof(AndroidDeviceService).GetMethod("QueueDeviceReconciliation", BindingFlags.Instance | BindingFlags.NonPublic)
                    .Invoke(service, null);
                WaitForTaskEvents(service);
                Require(Volatile.Read(ref exhaustedNotifications) == previousNotifications,
                    "An unchanged health check repeated the exhausted-retry event");
                Require(Convert.ToBoolean(service.StartExternalScrcpy("alpha", "Renamed Phone")["retry_exhausted"]),
                    "Repeated startup reset the failed device's retry budget");
                Require(Directory.GetFiles(root, "external-instance-*").Length == starts + 4,
                    "Health check or repeated startup created a fourth automatic retry");

                WriteState("");
                Wait(() => !manager.Current.IsOnline("alpha") &&
                    !Convert.ToBoolean(service.GetExternalScrcpyState()["retry_exhausted"]), "disconnect resets retry limit");
                WriteState("alpha\tdevice model:Phone\n");
                Wait(() => manager.Current.IsOnline("alpha") && Convert.ToBoolean(service.GetExternalScrcpyState()["active"]),
                    "reconnect starts a new retry cycle");
                Require(Convert.ToInt32(service.GetExternalScrcpyState()["retry_attempt"]) == 0,
                    "Reconnected device retained the old failure count");
            }
        }

        private static void WaitForTaskEvents(AndroidDeviceService service)
        {
            Wait(() => (int)typeof(AndroidDeviceService).GetField("deviceReconciliationQueued", BindingFlags.Instance | BindingFlags.NonPublic)
                .GetValue(service) == 0, "device reconciliation completes");
            object publisher = typeof(AndroidDeviceService).GetField("taskStatePublisher", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
            Wait(() => (int)publisher.GetType().GetField("queued", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(publisher) == 0,
                "task event queue drains");
        }

        private static void TestTaskStateEvents()
        {
            WriteState("alpha\tdevice model:Phone\n");
            using (AndroidDeviceService service = new AndroidDeviceService(PhoneMonitorService.LocalSubmissionEndpoint, new FakePlatform()))
            {
                var events = new System.Collections.Concurrent.ConcurrentQueue<Dictionary<string, object>>();
                service.DeviceTasksChanged += state => events.Enqueue(state);
                Wait(() => service.CurrentDeviceSnapshot.IsOnline("alpha"), "event test device discovery");
                Require(Convert.ToBoolean(service.StartLog("alpha", "")["ok"]), "event test log startup");
                Wait(() => events.Any(state => Convert.ToBoolean(((Dictionary<string, object>)state["log"])["active"])), "log start pushed without a state query");
                Process log = (Process)typeof(AndroidDeviceService).GetField("logProcess", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                log.Kill();
                Wait(() => events.Any(state => !Convert.ToBoolean(((Dictionary<string, object>)state["log"])["active"]) &&
                    !String.IsNullOrEmpty(Convert.ToString(((Dictionary<string, object>)state["log"])["path"]))), "log exit pushed without polling");
                Require(Convert.ToBoolean(service.StartRecording("alpha")["ok"]), "event test manual recording startup");
                Wait(() => events.Any(state => Convert.ToBoolean(((Dictionary<string, object>)state["recording"])["running"])), "manual recorder running pushed");
                Process recorder = (Process)typeof(AndroidDeviceService).GetField("recordingProcess", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                recorder.Kill();
                Wait(() => events.Any(state => Convert.ToBoolean(((Dictionary<string, object>)state["recording"])["awaiting_save"])), "manual recorder interruption pushed");
                long beforeStop = Convert.ToInt64(events.Last()["revision"]);
                service.StopRecording();
                Wait(() => events.Any(state => !Convert.ToBoolean(((Dictionary<string, object>)state["recording"])["active"]) &&
                    Convert.ToInt64(state["revision"]) > beforeStop), "manual recorder cleanup pushed");
                Require(Convert.ToBoolean(service.StartMonitor("alpha", "Phone", new string[0])["ok"]), "event test monitor startup");
                Wait(() => events.Any(state => Convert.ToBoolean(((Dictionary<string, object>)state["monitor"])["recording_ready"])), "monitor recorder ready pushed");
                PhoneMonitorService monitor = (PhoneMonitorService)typeof(AndroidDeviceService).GetField("phoneMonitor", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                FieldInfo monitorGate = typeof(PhoneMonitorService).GetField("gate", BindingFlags.Instance | BindingFlags.NonPublic);
                FieldInfo writerField = typeof(PhoneMonitorService).GetField("logWriter", BindingFlags.Instance | BindingFlags.NonPublic);
                lock (monitorGate.GetValue(monitor)) ((StreamWriter)writerField.GetValue(monitor)).Dispose();
                Wait(() => events.Any(state => !String.IsNullOrEmpty(Convert.ToString(((Dictionary<string, object>)state["monitor"])["log_error"])) &&
                    !Convert.ToBoolean(((Dictionary<string, object>)state["monitor"])["capture_healthy"])), "monitor log write failure pushed");
                long logErrorRevision = Convert.ToInt64(events.Last()["revision"]);
                lock (monitorGate.GetValue(monitor))
                    writerField.SetValue(monitor, new StreamWriter(Path.Combine(root, "recovered-monitor.log")) { AutoFlush = true });
                Wait(() => events.Any(state => Convert.ToInt64(state["revision"]) > logErrorRevision &&
                    String.IsNullOrEmpty(Convert.ToString(((Dictionary<string, object>)state["monitor"])["log_error"])) &&
                    Convert.ToBoolean(((Dictionary<string, object>)state["monitor"])["capture_healthy"])), "monitor log recovery pushed");
                Process video = (Process)typeof(PhoneMonitorService).GetField("videoProcess", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(monitor);
                video.Kill();
                Wait(() => events.Any(state => !String.IsNullOrEmpty(Convert.ToString(((Dictionary<string, object>)state["monitor"])["video_error"]))), "segment failure pushed");
                long errorRevision = Convert.ToInt64(events.Last(state => !String.IsNullOrEmpty(Convert.ToString(((Dictionary<string, object>)state["monitor"])["video_error"])))["revision"]);
                Wait(() => events.Any(state => Convert.ToInt64(state["revision"]) > errorRevision &&
                    Convert.ToBoolean(((Dictionary<string, object>)state["monitor"])["recording_ready"]) &&
                    String.IsNullOrEmpty(Convert.ToString(((Dictionary<string, object>)state["monitor"])["video_error"]))), "recorder recovery clears stale error");
                WriteState("");
                Wait(() => events.Any(state => Convert.ToInt64(state["revision"]) > errorRevision &&
                    !Convert.ToBoolean(((Dictionary<string, object>)state["monitor"])["active"]) &&
                    !Convert.ToBoolean(((Dictionary<string, object>)state["monitor"])["stopping"])), "disconnect cleanup pushed");
                WaitForTaskEvents(service);
                long previous = 0;
                foreach (Dictionary<string, object> state in events)
                {
                    long revision = Convert.ToInt64(state["revision"]);
                    Require(revision > previous, "Task events were not ordered by revision");
                    previous = revision;
                }
                int before = events.Count;
                typeof(AndroidDeviceService).GetMethod("QueueTaskStateChanged", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(service, null);
                WaitForTaskEvents(service);
                Require(events.Count == before, "Unchanged task state emitted a duplicate event");
                Console.WriteLine("PASS task events=log start/exit, manual recorder start/interruption/cleanup, monitor ready/failure/recovery/disconnect, ordered full snapshots and deduplication");
            }
        }

        private static void TestBusinessLifecycle()
        {
            WriteState("alpha\tdevice model:Phone\n");
            using (AndroidDeviceService service = new AndroidDeviceService(PhoneMonitorService.LocalSubmissionEndpoint, new FakePlatform()))
            {
                AdbDeviceManager manager = (AdbDeviceManager)typeof(AndroidDeviceService)
                    .GetField("deviceManager", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                Wait(() => manager.Current.Tracking && manager.Current.IsOnline("alpha"), "business device discovery");
                Require(!service.IsRecording("alpha"), "An online device without a recorder was reported recording");
                int disconnectNotified = 0;
                int recorderNotified = 0;
                service.DeviceConnectionChanged += snapshot =>
                {
                    if (!snapshot.IsOnline("alpha")) Interlocked.Increment(ref disconnectNotified);
                };
                service.DeviceRecordingStarted += (serial, name, revision) =>
                {
                    if (serial == "alpha" && revision > 0) Interlocked.Increment(ref recorderNotified);
                };
                Require(Convert.ToBoolean(service.StartExternalScrcpy("alpha", "Phone")["ok"]), "scrcpy did not start");
                Wait(() => File.Exists(Path.Combine(root, "external-started")), "fake scrcpy process");
                Require(File.ReadAllText(Path.Combine(root, "external-started")).Contains("--no-audio"), "scrcpy audio flag regressed");
                Flag("external-exit");
                Wait(() => !Convert.ToBoolean(service.GetExternalScrcpyState()["active"]), "independent scrcpy exit detection");
                Require(manager.Current.IsOnline("alpha"), "scrcpy failure must not change ADB connection state");

                // Hold process registration while startup owns the lifecycle lock.
                // An offline event must still be consumed, then stop the new task.
                Flag("hold-log-start");
                Task<Dictionary<string, object>> starting = Task.Run(() => service.StartLog("alpha", ""));
                Wait(() => File.Exists(Path.Combine(root, "log-start-reached")), "capture startup barrier");
                WriteState("alpha\toffline\n");
                Wait(() => manager.Current.StateOf("alpha") == "offline", "tracker remains responsive during capture startup");
                Wait(() => Volatile.Read(ref disconnectNotified) > 0, "disconnect notification bypasses the busy capture lifecycle");
                Unflag("hold-log-start");
                Require(starting.Wait(3000) && Convert.ToBoolean(starting.Result["ok"]), "Log startup failed before cleanup");
                Wait(() => !Convert.ToBoolean(((Dictionary<string, object>)((Dictionary<string, object>)service.GetState())["log"])["active"]), "offline capture cleanup");
                Require(File.Exists(Convert.ToString(starting.Result["path"])), "Disconnect cleanup deleted captured logs");
                Require(!Convert.ToBoolean(service.StartLog("alpha", "")["ok"]), "Offline device started a capture");

                WriteState("alpha\tunauthorized\n");
                Wait(() => manager.Current.StateOf("alpha") == "unauthorized", "business authorization gate");
                Require(Convert.ToString(service.StartExternalScrcpy("alpha", "Phone")["message"]).Contains("授权"), "Authorization prompt was lost");

                // The reconnect reconciler can resume the requested projection
                // before this test's explicit call. Do not leave the previous
                // synthetic user-close signal active across that reconnect.
                Unflag("external-exit");
                WriteState("alpha\tdevice model:Phone\n");
                Wait(() => manager.Current.IsOnline("alpha"), "monitor reconnection setup");
                int recorderCount = Directory.GetFiles(root, "monitor-recorder-*").Length;
                Dictionary<string, object> firstCapture = service.StartMonitor("alpha", "Phone", new string[0]);
                Require(Convert.ToBoolean(firstCapture["ok"]), "Initial automatic capture failed");
                string firstPath = Convert.ToString(firstCapture["session_path"]);
                Wait(() => Directory.GetFiles(root, "monitor-recorder-*").Length > recorderCount, "monitor recorder startup");
                Wait(() => Volatile.Read(ref recorderNotified) > 0, "recording-ready event follows actual recorder startup");
                Require(service.IsRecording("alpha") && !service.IsRecording("beta"), "Recording feedback used the wrong device");
                PhoneMonitorService monitor = (PhoneMonitorService)typeof(AndroidDeviceService)
                    .GetField("phoneMonitor", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(service);
                Process recorder = (Process)typeof(PhoneMonitorService)
                    .GetField("videoProcess", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(monitor);
                long closedConnection = 0;
                service.ExternalScrcpyExited += (serial, online, revision) =>
                {
                    if (serial == "alpha" && online) Interlocked.Exchange(ref closedConnection, revision);
                };
                Unflag("external-exit");
                Dictionary<string, object> projection = service.StartExternalScrcpy("alpha", "Phone");
                Require(Convert.ToBoolean(projection["ok"]), "Projection did not start during recording: " + JsonUtil.CreateSerializer().Serialize(projection));
                Flag("external-exit");
                Wait(() => Interlocked.Read(ref closedConnection) == manager.Current.ConnectionRevisionOf("alpha"), "projection close feedback connection token");
                Require(service.IsRecording("alpha") && !recorder.HasExited &&
                    Object.ReferenceEquals(recorder, typeof(PhoneMonitorService)
                        .GetField("videoProcess", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(monitor)) &&
                    Convert.ToString(MonitorState(service)["session_path"]) == firstPath,
                    "Closing the projection stopped or replaced the background recording");
                WriteState("alpha\toffline\n");
                Wait(() => !service.IsRecording("alpha"), "offline device cannot claim continuing recording");
                Wait(() => manager.Current.StateOf("alpha") == "offline" && !Convert.ToBoolean(MonitorState(service)["active"]) &&
                    !Convert.ToBoolean(MonitorState(service)["stopping"]) && !Convert.ToBoolean(MonitorState(service)["pending"]), "disconnect automatically archives capture");
                Require(Directory.Exists(firstPath) && File.Exists(Path.Combine(firstPath, "confirmed-bug.txt")), "Disconnected capture was not retained in history");

                service.ConfigureAutomaticMonitor(new string[0]);
                WriteState("alpha\tdevice model:Phone\n");
                Wait(() => manager.Current.IsOnline("alpha") && Convert.ToBoolean(MonitorState(service)["active"]), "native automatic capture on reconnect without frontend RPC");
                string resumedId = Convert.ToString(MonitorState(service)["session_id"]);
                Dictionary<string, object> duplicate = service.StartMonitor("alpha", "Phone", new string[0]);
                Require(Convert.ToBoolean(duplicate["ok"]) && Convert.ToString(duplicate["session_id"]) == resumedId,
                    "Repeated startup replaced the live session");
                Flag("finish-recorders");
                Dictionary<string, object> manualStop = service.StopMonitor();
                Require(Convert.ToBoolean(manualStop["ok"]) && Convert.ToBoolean(MonitorState(service)["pending"]) &&
                    Convert.ToBoolean(MonitorState(service)["active"]), "Frozen report paused background capture");
                string reportId = Convert.ToString(manualStop["session_id"]);
                string reportPath = Convert.ToString(manualStop["session_path"]);
                Require(Convert.ToString(MonitorState(service)["session_id"]) != reportId, "Frozen and live capture share a session");
                Dictionary<string, object> secondReport = service.StopMonitor();
                string secondId = Convert.ToString(secondReport["session_id"]);
                string secondPath = Convert.ToString(secondReport["session_path"]);
                Require(Convert.ToBoolean(secondReport["ok"]) && secondId != reportId &&
                    secondId != Convert.ToString(MonitorState(service)["session_id"]), "Rapid stops reused a session directory");
                Require(Convert.ToBoolean(service.ConfirmMonitorBug(reportId)["ok"]) &&
                    Convert.ToBoolean(service.ConfirmMonitorBug(secondId)["ok"]), "A new capture overwrote a frozen report");
                WriteState("alpha\toffline\n");
                Wait(() => manager.Current.StateOf("alpha") == "offline" && !Convert.ToBoolean(MonitorState(service)["active"]), "frozen report disconnect");
                Unflag("finish-recorders");
                WriteState("alpha\tdevice model:Phone\n");
                Wait(() => manager.Current.IsOnline("alpha") && Convert.ToBoolean(MonitorState(service)["active"]), "reconnect while two reports are pending");
                Require(Convert.ToBoolean(MonitorState(service)["pending"]) && Convert.ToBoolean(service.KeepMonitor(reportId)["ok"]),
                    "Reconnect lost the first frozen report");
                string livePath = Convert.ToString(MonitorState(service)["session_path"]);
                Require(Convert.ToBoolean(service.DiscardMonitor(secondId)["ok"]) && !Directory.Exists(secondPath) &&
                    Directory.Exists(reportPath) && Directory.Exists(livePath) && Convert.ToBoolean(MonitorState(service)["active"]),
                    "Discarding one report affected another report or the live capture");
                Require(!Convert.ToBoolean(MonitorState(service)["pending"]), "Completed reports left a pending reference");
            }
            Unflag("external-exit");
        }

        private static Dictionary<string, object> MonitorState(AndroidDeviceService service)
        {
            return (Dictionary<string, object>)((Dictionary<string, object>)service.GetState())["monitor"];
        }

        // The test executable doubles as an isolated ADB transport. It never
        // connects to a phone or touches the user's running ADB server.
        private static int FakeAdb(string[] args)
        {
            string command = args[0];
            int pid = Process.GetCurrentProcess().Id;
            if (command == "start-server")
            {
                File.WriteAllText(Path.Combine(root, "prepare-" + pid), "");
                while (File.Exists(Path.Combine(root, "hold-server"))) Thread.Sleep(10);
                if (File.Exists(Path.Combine(root, "fail-server"))) { Console.Error.WriteLine("could not start daemon"); return 1; }
                Flag("server-ready");
                return 0;
            }
            if ((command == "devices" || command == "track-devices") && File.Exists(Path.Combine(root, "require-server")) &&
                !File.Exists(Path.Combine(root, "server-ready"))) { Console.Error.WriteLine("server was not ready"); return 1; }
            if (command.StartsWith("--serial="))
            {
                if (args.Any(arg => arg.StartsWith("--record=")))
                {
                    File.WriteAllText(Path.Combine(root, "monitor-recorder-" + pid), "");
                    Console.WriteLine("INFO: Recording started to mp4 file");
                    while (ReadState().Contains("\tdevice") && !File.Exists(Path.Combine(root, "finish-recorders"))) Thread.Sleep(10);
                    return 0;
                }
                File.WriteAllText(Path.Combine(root, "external-instance-" + pid), String.Join(" ", args));
                File.WriteAllText(Path.Combine(root, "external-started"), String.Join(" ", args));
                if (File.Exists(Path.Combine(root, "external-fail")))
                {
                    Console.Error.WriteLine("ERROR: Server connection failed");
                    return 1;
                }
                while (File.Exists(Path.Combine(root, "hold-external-ready"))) Thread.Sleep(10);
                Console.WriteLine("INFO: Texture: 1080x1920");
                while (!File.Exists(Path.Combine(root, "external-exit"))) Thread.Sleep(10);
                return 0;
            }
            if (command == "-s")
            {
                if (args.Contains("getprop") && File.Exists(Path.Combine(root, "slow-details")))
                {
                    Flag("details-started");
                    while (File.Exists(Path.Combine(root, "slow-details"))) Thread.Sleep(10);
                    Console.WriteLine("[ro.product.model]: [Detailed Phone]");
                    return 0;
                }
                if (!args.Contains("logcat")) return 0;
                while (true) { Console.WriteLine(DateTime.Now.ToString("MM-dd HH:mm:ss.fff") + " 1 1 I test: log line"); Thread.Sleep(20); }
            }
            if (command == "devices")
            {
                File.WriteAllText(Path.Combine(root, "query-" + pid), "");
                string state = ReadState();
                if (File.Exists(Path.Combine(root, "hold-query")))
                {
                    Flag("query-started");
                    while (File.Exists(Path.Combine(root, "hold-query"))) Thread.Sleep(10);
                }
                if (File.Exists(Path.Combine(root, "query-fail"))) { Console.Error.WriteLine("fake adb unavailable"); return 1; }
                Console.WriteLine("List of devices attached");
                Console.Write(state);
                return 0;
            }
            if (command != "track-devices") return 2;
            File.WriteAllText(Path.Combine(root, "tracker-" + pid), "");
            string previous = null;
            using (Stream stdout = Console.OpenStandardOutput())
            {
                while (true)
                {
                    if (File.Exists(Path.Combine(root, "crash-track"))) { Unflag("crash-track"); return 3; }
                    string current = ReadState();
                    if (!File.Exists(Path.Combine(root, "hold-events")) && current != previous)
                    {
                        WriteCliFrame(stdout, current, true);
                        stdout.Flush();
                        previous = current;
                    }
                    Thread.Sleep(10);
                }
            }
        }

        private static void WriteFrame(Stream output, string payload)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(payload);
            byte[] header = Encoding.ASCII.GetBytes(bytes.Length.ToString("x4", CultureInfo.InvariantCulture));
            output.Write(header, 0, header.Length);
            output.Write(bytes, 0, bytes.Length);
        }
        private static void WriteCliFrame(Stream output, string payload, bool windowsText)
        {
            byte[] header = Encoding.ASCII.GetBytes(Encoding.UTF8.GetByteCount(payload).ToString("x4", CultureInfo.InvariantCulture));
            byte[] bytes = Encoding.UTF8.GetBytes(windowsText ? payload.Replace("\n", "\r\n") : payload);
            output.Write(header, 0, header.Length);
            output.Write(bytes, 0, bytes.Length);
        }
        private static int QueryCount() { return Directory.GetFiles(root, "query-*").Length; }
        private static string ReadState()
        {
            using (FileStream stream = new FileStream(Path.Combine(root, "snapshot"), FileMode.Open,
                FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (StreamReader reader = new StreamReader(stream, Encoding.UTF8)) return reader.ReadToEnd();
        }
        private static void WriteState(string state)
        {
            string pending = Path.Combine(root, "snapshot-new");
            File.WriteAllText(pending, state, new UTF8Encoding(false));
            string path = Path.Combine(root, "snapshot");
            if (File.Exists(path)) File.Replace(pending, path, null);
            else File.Move(pending, path);
        }
        private static void Flag(string name) { File.WriteAllText(Path.Combine(root, name), ""); }
        private static void Unflag(string name) { string path = Path.Combine(root, name); if (File.Exists(path)) File.Delete(path); }
        private static void Require(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
        private static void Wait(Func<bool> condition, string label, int timeoutMilliseconds = 5000)
        {
            Stopwatch timer = Stopwatch.StartNew();
            while (!condition())
            {
                if (timer.ElapsedMilliseconds > timeoutMilliseconds) throw new TimeoutException(label);
                Thread.Sleep(15);
            }
        }

        private sealed class FragmentedStream : Stream
        {
            private readonly Stream inner;
            internal FragmentedStream(Stream inner) { this.inner = inner; }
            public override int Read(byte[] buffer, int offset, int count) { return inner.Read(buffer, offset, Math.Min(1, count)); }
            public override bool CanRead { get { return true; } }
            public override bool CanSeek { get { return false; } }
            public override bool CanWrite { get { return false; } }
            public override long Length { get { return inner.Length; } }
            public override long Position { get { return inner.Position; } set { throw new NotSupportedException(); } }
            public override void Flush() { }
            public override long Seek(long offset, SeekOrigin origin) { throw new NotSupportedException(); }
            public override void SetLength(long value) { throw new NotSupportedException(); }
            public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
        }

        private sealed class FakePlatform : IPlatformServices, IPlatformPaths, IDesktopIntegration,
            IGlobalHotkeyService, IDeviceToolProvider, IProcessSupervisor
        {
            private readonly List<Process> children = new List<Process>();
            public IPlatformPaths Paths { get { return this; } }
            public IDesktopIntegration Desktop { get { return this; } }
            public IGlobalHotkeyService Hotkeys { get { return this; } }
            public IDeviceToolProvider DeviceTools { get { return this; } }
            public IProcessSupervisor CreateProcessSupervisor() { return this; }
            public IDesktopNotificationService CreateNotificationService() { throw new NotSupportedException(); }
            public string UserDataDirectory { get { return root; } }
            public string LocalDataDirectory { get { return root; } }
            public string DeviceToolsDirectory { get { return Path.Combine(root, "capture"); } }
            public string DefaultScreenshotDirectory { get { return root; } }
            public string WebViewDataDirectory { get { return root; } }
            public string PackagedApplicationDirectory { get { return root; } }
            public string ApplicationInstallDirectory { get { return root; } }
            public string UpdateCacheDirectory { get { return root; } }
            public string StableLauncherPath { get { return ""; } }
            public string ExecutablePath { get { return executable; } }
            public IEnumerable<string> LauncherRoots { get { return new string[0]; } }
            public string DownloadsDirectory { get { return root; } }
            public string DesktopDirectory { get { return root; } }
            public bool IsStartupEnabled() { return false; }
            public void SetStartupEnabled(bool enabled) { }
            public void OpenTarget(string target) { throw new NotSupportedException(); }
            public void OpenCustomUri(string uri) { throw new NotSupportedException(); }
            public bool IsLaunchableFile(string path) { return false; }
            public bool Register(IntPtr window, int id, string expression) { return true; }
            public void Unregister(IntPtr window, int id) { }
            public string FindAdb() { return executable; }
            public string FindAapt() { return ""; }
            public string FindScrcpy() { return executable; }
            public string FindFfmpeg() { return ""; }
            public bool InstallerAvailable { get { return false; } }
            public string InstallerUnavailableMessage { get { return "isolated test"; } }
            public string PackageName(string tool) { return ""; }
            public Process LaunchInstaller(string tool, string workingDirectory) { throw new NotSupportedException(); }
            public bool Track(Process process)
            {
                lock (children) children.Add(process);
                if (process.StartInfo.Arguments.Contains("logcat") && File.Exists(Path.Combine(root, "hold-log-start")))
                {
                    Flag("log-start-reached");
                    while (File.Exists(Path.Combine(root, "hold-log-start"))) Thread.Sleep(10);
                }
                return true;
            }
            public void Dispose()
            {
                lock (children) foreach (Process process in children)
                    try { if (!process.HasExited) { process.Kill(); process.WaitForExit(1000); } } catch { }
            }
        }
    }
}
