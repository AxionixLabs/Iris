using System;
using System.Collections;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;

internal static class MultipartSubmissionSmoke
{
    private static int Main(string[] args)
    {
        try { return Run(args); }
        catch (Exception exception)
        {
            for (Exception current = exception; current != null; current = current.InnerException)
                Console.Error.WriteLine(current.GetType().FullName + ": " + current.Message);
            return 1;
        }
    }

    private static int Run(string[] args)
    {
        if (args.Length < 2)
        {
            Console.Error.WriteLine("Usage: MultipartSubmissionSmoke <host-assembly> <work-directory>");
            return 2;
        }

        string work = Path.GetFullPath(args[1]);
        Directory.CreateDirectory(work);
        string log = Path.Combine(work, "phone.log");
        string video = Path.Combine(work, "recording.mp4");
        string screenshot = Path.Combine(work, "screenshot.jpg");
        File.WriteAllText(log, "test log", new UTF8Encoding(false));
        File.WriteAllBytes(video, new byte[] { 0, 1, 2, 3 });
        File.WriteAllBytes(screenshot, new byte[] { 4, 5, 6, 7 });

        TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;
        string requestHeaders = "";
        string requestBody = "";
        Exception serverError = null;
        Thread server = new Thread(delegate()
        {
            try
            {
                using (TcpClient client = listener.AcceptTcpClient())
                using (NetworkStream stream = client.GetStream())
                {
                    byte[] headerBytes = ReadHeaders(stream);
                    requestHeaders = Encoding.ASCII.GetString(headerBytes);
                    int length = ContentLength(requestHeaders);
                    byte[] body = ReadExactly(stream, length);
                    requestBody = Encoding.UTF8.GetString(body);
                    byte[] responseBody = Encoding.UTF8.GetBytes(
                        "{\"status\":\"queued\",\"submissionId\":\"multipart-smoke\"," +
                        "\"attachments\":[{\"category\":\"log\"},{\"category\":\"screen_recording\"}," +
                        "{\"category\":\"screenshot\"}]}");
                    byte[] responseHeaders = Encoding.ASCII.GetBytes(
                        "HTTP/1.1 202 Accepted\r\nContent-Type: application/json\r\nContent-Length: " +
                        responseBody.Length.ToString(CultureInfo.InvariantCulture) + "\r\nConnection: close\r\n\r\n");
                    stream.Write(responseHeaders, 0, responseHeaders.Length);
                    stream.Write(responseBody, 0, responseBody.Length);
                }
            }
            catch (Exception exception) { serverError = exception; }
        });
        server.IsBackground = true;
        server.Start();

        object service = null;
        try
        {
            Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
            Type serviceType = host.GetType("DeskFlow.Native.PhoneMonitorService", true);
            Type attachmentType = host.GetType(
                "DeskFlow.Native.PhoneMonitorService+SubmissionAttachment", true);
            service = Activator.CreateInstance(serviceType,
                BindingFlags.Instance | BindingFlags.NonPublic, null, new object[]
                {
                    new Func<string>(delegate { return ""; }),
                    new Func<string>(delegate { return ""; }),
                    work,
                    null,
                    "http://127.0.0.1:" + port + "/api/v1/zentao-bugs-events/submissions"
                }, CultureInfo.InvariantCulture);

            IList attachments = (IList)Activator.CreateInstance(typeof(System.Collections.Generic.List<>)
                .MakeGenericType(attachmentType));
            attachments.Add(Attachment(attachmentType, log, "phone.log", "log", "text/plain"));
            attachments.Add(Attachment(attachmentType, video, "recording.mp4", "screen_recording", "video/mp4"));
            attachments.Add(Attachment(attachmentType, screenshot, "screenshot.jpg", "screenshot", "image/jpeg"));
            MethodInfo post = serviceType.GetMethod("PostSubmission",
                BindingFlags.Instance | BindingFlags.NonPublic);
            IDictionary result = (IDictionary)post.Invoke(service, new object[]
            {
                attachments, "multipart-smoke", 26, "chenshiq", "codeerror", "manual_review", "plain-token"
            });
            if (!Convert.ToBoolean(result["ok"]) || Convert.ToInt32(result["http_status"]) != 202)
                throw new InvalidOperationException("Multipart submission response was not accepted");
            if (!String.Equals(Convert.ToString(result["analysis_status"]), "queued",
                StringComparison.Ordinal))
                throw new InvalidOperationException("Accepted submission was not normalized to queued");
            if (!result.Contains("attachments"))
                throw new InvalidOperationException("Attachment metadata was not preserved");
        }
        finally
        {
            IDisposable disposable = service as IDisposable;
            if (disposable != null) disposable.Dispose();
            server.Join(5000);
            listener.Stop();
        }

        if (serverError != null) throw new InvalidOperationException("Test server failed", serverError);
        if (Count(requestBody, "name=\"files[]\"") != 3 ||
            Count(requestBody, "name=\"categories[]\"") != 3)
            throw new InvalidOperationException("Attachment fields were not paired");
        foreach (string expected in new[]
        {
            "log", "screen_recording", "screenshot", "manual_review", "plain-token"
        })
            if (!requestBody.Contains(expected)) throw new InvalidOperationException("Missing multipart value: " + expected);
        if (Count(requestBody, "name=\"submissionSource\"") +
            Count(requestBody, "name=submissionSource") != 1)
            throw new InvalidOperationException("Submission source field was not written exactly once");
        if (requestBody.Contains("name=\"file\""))
            throw new InvalidOperationException("Legacy single-file field is still present");
        if (requestHeaders.IndexOf("Content-Type: multipart/form-data; boundary=", StringComparison.OrdinalIgnoreCase) < 0)
            throw new InvalidOperationException("Multipart boundary was not generated");

        Console.WriteLine("FILES=3");
        Console.WriteLine("CATEGORIES=log,screen_recording,screenshot");
        Console.WriteLine("SUBMISSION_SOURCE=manual_review");
        Console.WriteLine("HTTP_STATUS=202");
        return 0;
    }

    private static object Attachment(Type type, string path, string name, string category, string contentType)
    {
        object value = Activator.CreateInstance(type, true);
        Set(type, value, "Path", path);
        Set(type, value, "FileName", name);
        Set(type, value, "Category", category);
        Set(type, value, "ContentType", contentType);
        return value;
    }

    private static void Set(Type type, object target, string name, string value)
    {
        type.GetField(name, BindingFlags.Instance | BindingFlags.NonPublic).SetValue(target, value);
    }

    private static byte[] ReadHeaders(Stream stream)
    {
        MemoryStream buffer = new MemoryStream();
        int state = 0;
        while (state < 4)
        {
            int value = stream.ReadByte();
            if (value < 0) throw new EndOfStreamException("HTTP headers ended early");
            buffer.WriteByte((byte)value);
            state = state == 0 && value == '\r' ? 1 :
                state == 1 && value == '\n' ? 2 :
                state == 2 && value == '\r' ? 3 :
                state == 3 && value == '\n' ? 4 : 0;
        }
        return buffer.ToArray();
    }

    private static int ContentLength(string headers)
    {
        foreach (string line in headers.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries))
        {
            if (!line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) continue;
            return Int32.Parse(line.Substring(line.IndexOf(':') + 1).Trim(), CultureInfo.InvariantCulture);
        }
        throw new InvalidOperationException("Content-Length header is missing");
    }

    private static byte[] ReadExactly(Stream stream, int length)
    {
        byte[] result = new byte[length];
        int offset = 0;
        while (offset < length)
        {
            int read = stream.Read(result, offset, length - offset);
            if (read <= 0) throw new EndOfStreamException("HTTP body ended early");
            offset += read;
        }
        return result;
    }

    private static int Count(string value, string expected)
    {
        int count = 0;
        int offset = 0;
        while ((offset = value.IndexOf(expected, offset, StringComparison.Ordinal)) >= 0)
        {
            count++;
            offset += expected.Length;
        }
        return count;
    }
}
