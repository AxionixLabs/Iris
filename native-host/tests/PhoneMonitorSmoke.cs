using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;

namespace DeskFlow.Native
{
    internal static class PhoneMonitorSmoke
    {
        private static int Main(string[] args)
        {
            if (args.Length < 4)
            {
                Console.Error.WriteLine("Usage: PhoneMonitorSmoke <adb> <scrcpy> <serial> <device-name>");
                return 2;
            }

            DateTime logBoundary = new DateTime(2026, 10, 31, 18, 30, 0, 125);
            if (LogcatTimeFilter.IsAtOrAfter("10-31 18:30:00.124  100  101 I Test: old", logBoundary) ||
                !LogcatTimeFilter.IsAtOrAfter("10-31 18:30:00.125  100  101 I Test: current", logBoundary))
                throw new InvalidOperationException("Log timestamp boundary filtering is invalid");

            string output = Path.Combine(Path.GetTempPath(), "DeskFlowPhoneMonitorSmoke", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(output);
            using (PhoneMonitorService service = new PhoneMonitorService(
                delegate { return args[0]; }, delegate { return args[1]; }, output, null))
            {
                Dictionary<string, object> started = service.Start(args[2], args[3], new[]
                {
                    "com.neewer.neewerapp", "com.neewer.neewervideo", "com.neewer.teleprompter_x17"
                });
                if (!Convert.ToBoolean(started["ok"])) throw new InvalidOperationException(Convert.ToString(started["message"]));
                Dictionary<string, object> activeState = service.GetState();
                if (Convert.ToInt64(activeState["max_log_bytes"]) != 32L * 1024L * 1024L)
                    throw new InvalidOperationException("Monitor log retention is not 32 MiB");
                if (Convert.ToInt32(activeState["max_recording_seconds"]) != 30 * 60)
                    throw new InvalidOperationException("Monitor video retention is not 30 minutes");
                Thread.Sleep(7000);

                Dictionary<string, object> stopped = service.Stop();
                if (!Convert.ToBoolean(stopped["ok"])) throw new InvalidOperationException(Convert.ToString(stopped["message"]));
                string session = Convert.ToString(stopped["session_path"]);
                string sessionId = Convert.ToString(stopped["session_id"]);
                string log = Path.Combine(session, "logs", "all.log");
                string videos = Path.Combine(session, "videos");
                if (!File.Exists(log) || new FileInfo(log).Length == 0) throw new InvalidOperationException("Log file was not created");
                string[] videoFiles = Directory.Exists(videos) ? Directory.GetFiles(videos, "*.mp4") : new string[0];
                if (!videoFiles.Any(path => new FileInfo(path).Length >= 1024)) throw new InvalidOperationException("Playable video segment was not created");
                object[] previewSegments = stopped["preview_segments"] as object[];
                if (previewSegments == null || previewSegments.Length == 0)
                    throw new InvalidOperationException("Preview metadata was not created");
                Dictionary<string, object> preview = previewSegments[0] as Dictionary<string, object>;
                if (preview == null || !Convert.ToString(preview["url"]).StartsWith("https://deskflow-device.local/"))
                    throw new InvalidOperationException("Preview URL is invalid");
                if (Convert.ToInt32(preview["duration_seconds"]) < 1)
                    throw new InvalidOperationException("Preview duration is invalid");

                Console.WriteLine("SESSION=" + session);
                Console.WriteLine("LOG_BYTES=" + new FileInfo(log).Length);
                Console.WriteLine("VIDEO_COUNT=" + videoFiles.Length);
                Console.WriteLine("VIDEO_BYTES=" + videoFiles.Sum(path => new FileInfo(path).Length));

                Dictionary<string, object> discarded = service.Discard(sessionId);
                if (!Convert.ToBoolean(discarded["ok"]) || Directory.Exists(session))
                    throw new InvalidOperationException("Discard did not delete the session");
                Console.WriteLine("DISCARDED=true");

                started = service.Start(args[2], args[3], new[]
                {
                    "com.neewer.neewerapp", "com.neewer.neewervideo", "com.neewer.teleprompter_x17"
                });
                if (!Convert.ToBoolean(started["ok"])) throw new InvalidOperationException(Convert.ToString(started["message"]));
                Thread.Sleep(5000);
                stopped = service.Stop();
                if (!Convert.ToBoolean(stopped["ok"])) throw new InvalidOperationException(Convert.ToString(stopped["message"]));
                Dictionary<string, object> submission = service.SubmitAiAnalysis(
                    Convert.ToString(stopped["session_id"]), 3.1, 15,
                    "Neewer Home", "AI one-click system prompt", "", "",
                    new Dictionary<string, object>[0], "test-zentao-token");
                if (!Convert.ToBoolean(submission["ok"]))
                    throw new InvalidOperationException(Convert.ToString(submission["message"]));
                string submittedLog = Convert.ToString(submission["log_path"]);
                if (!File.Exists(submittedLog)) throw new InvalidOperationException("Submitted log was not preserved");
                string defectScreenshot = Convert.ToString(submission["screenshot_path"]);
                if (!File.Exists(defectScreenshot) || new FileInfo(defectScreenshot).Length <= 128)
                    throw new InvalidOperationException("Defect screenshot was not preserved");
                string defectVideo = Convert.ToString(submission["video_path"]);
                if (!File.Exists(defectVideo) || new FileInfo(defectVideo).Length < 1024)
                    throw new InvalidOperationException("Defect video was not preserved");
                if (Convert.ToInt32(submission["attachment_count"]) != 3)
                    throw new InvalidOperationException("Submission attachment count is invalid");
                string submittedText = File.ReadAllText(submittedLog);
                if (!submittedText.Contains("Defect position: +3.1s") ||
                    !submittedText.Contains("Submission source: manual_review"))
                    throw new InvalidOperationException("Submission metadata was not preserved");
                if (Directory.GetFiles(session, "*.zip", SearchOption.AllDirectories).Length > 0)
                    throw new InvalidOperationException("Submission unexpectedly created an archive");
                Console.WriteLine("SUBMISSION_ID=" + Convert.ToString(submission["submission_id"]));
                Console.WriteLine("SUBMITTED_LOG_BYTES=" + new FileInfo(submittedLog).Length);
                Console.WriteLine("DEFECT_SCREENSHOT=" + defectScreenshot);
                Console.WriteLine("DEFECT_VIDEO=" + defectVideo);
            }
            if (Directory.Exists(output)) Directory.Delete(output, true);
            return 0;
        }
    }
}
