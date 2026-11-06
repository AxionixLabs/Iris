using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;

internal static class SubmissionLogExcerptSmoke
{
    private const int MaximumLines = 10000;

    private static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("Usage: SubmissionLogExcerptSmoke <host-assembly>");
            return 2;
        }
        try
        {
            Assembly host = Assembly.LoadFrom(System.IO.Path.GetFullPath(args[0]));
            Type serviceType = host.GetType("DeskFlow.Native.PhoneMonitorService", true);
            MethodInfo select = serviceType.GetMethod("SelectSubmissionLogWindow",
                BindingFlags.Static | BindingFlags.NonPublic);
            DateTime defect = new DateTime(2026, 11, 4, 16, 2, 0, 500);
            List<string> source = new List<string>();
            source.Add(Line(defect.AddSeconds(-31), "outside-before"));
            for (int index = 0; index < MaximumLines + 19; index++)
                source.Add(Line(defect.AddSeconds(-29).AddTicks(index * 38000L), "inside-" + index));
            source.Add(Line(defect.AddSeconds(9.9), "inside-after"));
            source.Add("continuation-for-last-line");
            source.Add(Line(defect.AddSeconds(10.001), "outside-after"));

            object value = select.Invoke(null, new object[]
            {
                source, defect.AddSeconds(-30), defect.AddSeconds(10), MaximumLines
            });
            List<string> result = ((IEnumerable)value).Cast<string>().ToList();
            if (result.Count != MaximumLines)
                throw new InvalidOperationException("Excerpt did not cap at 10000 lines");
            if (result.Any(line => line.Contains("outside-before") || line.Contains("outside-after")))
                throw new InvalidOperationException("Excerpt crossed the requested time window");
            if (!result.Last().Contains("continuation-for-last-line"))
                throw new InvalidOperationException("Timestamp continuation line was not preserved");
            if (!result.Any(line => line.Contains("inside-after")))
                throw new InvalidOperationException("Post-defect context was not preserved");
            if (result.Any(line => line.Contains("inside-0")))
                throw new InvalidOperationException("Excerpt did not retain the most recent 10000 lines");
            Console.WriteLine("SUBMISSION_LOG_WINDOW_SECONDS=30");
            Console.WriteLine("SUBMISSION_LOG_AFTER_SECONDS=10");
            Console.WriteLine("SUBMISSION_LOG_MAX_LINES=" + MaximumLines);
            Console.WriteLine("SUBMISSION_LOG_DIRECTION=around-defect");
            return 0;
        }
        catch (Exception exception)
        {
            for (Exception current = exception; current != null; current = current.InnerException)
                Console.Error.WriteLine(current.GetType().FullName + ": " + current.Message);
            return 1;
        }
    }

    private static string Line(DateTime time, string text)
    {
        return time.ToString("MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture) +
            "  100  101 I Smoke: " + text;
    }
}
