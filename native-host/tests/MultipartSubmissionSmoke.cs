using System;
using System.Collections;
using System.Collections.Generic;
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
        string[] requestHeaders = new string[3];
        string[] requestBodies = new string[3];
        Exception serverError = null;
        Thread server = new Thread(delegate()
        {
            try
            {
                for (int requestIndex = 0; requestIndex < 3; requestIndex++)
                {
                    using (TcpClient client = listener.AcceptTcpClient())
                    using (NetworkStream stream = client.GetStream())
                    {
                        byte[] headerBytes = ReadHeaders(stream);
                        requestHeaders[requestIndex] = Encoding.ASCII.GetString(headerBytes);
                        int length = ContentLength(requestHeaders[requestIndex]);
                        byte[] body = ReadExactly(stream, length);
                        requestBodies[requestIndex] = Encoding.UTF8.GetString(body);
                        string responseId = requestIndex == 0 ? "multipart-smoke" :
                            requestIndex == 1 ? "ai-multipart-smoke" : "ai-echo-smoke";
                        string responseStatus = requestIndex == 2 ? "awaiting_confirmation" : "queued";
                        byte[] responseBody = Encoding.UTF8.GetBytes(
                            "{\"status\":\"" + responseStatus + "\",\"submissionId\":\"" + responseId + "\"," +
                            "\"attachments\":[{\"category\":\"log\"},{\"category\":\"screen_recording\"}," +
                            "{\"category\":\"screenshot\"}]}");
                        byte[] responseHeaders = Encoding.ASCII.GetBytes(
                            "HTTP/1.1 202 Accepted\r\nContent-Type: application/json\r\nContent-Length: " +
                            responseBody.Length.ToString(CultureInfo.InvariantCulture) + "\r\nConnection: close\r\n\r\n");
                        stream.Write(responseHeaders, 0, responseHeaders.Length);
                        stream.Write(responseBody, 0, responseBody.Length);
                    }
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
            Type routerType = host.GetType("DeskFlow.Native.ApiRouter", true);
            MethodInfo resolveEcho = routerType.GetMethod("SubmissionEchoEnabled",
                BindingFlags.Static | BindingFlags.NonPublic);
            if (!(bool)resolveEcho.Invoke(null, new object[] { new Dictionary<string, object>() }) ||
                (bool)resolveEcho.Invoke(null, new object[] { new Dictionary<string, object> { { "submission_echo", false } } }))
                throw new InvalidOperationException("Echo must default to true and retain explicit false");
            HashSet<string> allowedConfig = (HashSet<string>)routerType.GetField("AllowedConfig",
                BindingFlags.Static | BindingFlags.NonPublic).GetValue(null);
            if (!allowedConfig.Contains("submission_echo"))
                throw new InvalidOperationException("Echo setting is not allowed to persist");
            Type configType = host.GetType("DeskFlow.Native.ConfigStore", true);
            string defaultConfig = Path.Combine(work, "defaults.json");
            File.WriteAllText(defaultConfig, "{\"submission_echo\":true}");
            object configStore = Activator.CreateInstance(configType,
                BindingFlags.Instance | BindingFlags.NonPublic, null,
                new object[] { defaultConfig, Path.Combine(work, "config") }, null);
            configType.GetMethod("Update", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(configStore,
                new object[] { new Dictionary<string, object> { { "submission_echo", false } } });
            object reloadedConfig = Activator.CreateInstance(configType,
                BindingFlags.Instance | BindingFlags.NonPublic, null,
                new object[] { defaultConfig, Path.Combine(work, "config") }, null);
            IDictionary persisted = (IDictionary)configType.GetMethod("Get",
                BindingFlags.Instance | BindingFlags.NonPublic).Invoke(reloadedConfig, null);
            if ((bool)persisted["submission_echo"])
                throw new InvalidOperationException("Disabled echo was not persisted across config reload");
            MethodInfo normalizeTemplates = routerType.GetMethod("NormalizeAiPromptTemplates",
                BindingFlags.Static | BindingFlags.NonPublic);
            IList fallbackTemplates = (IList)normalizeTemplates.Invoke(null, new object[] { new object[0] });
            if (fallbackTemplates.Count != 1)
                throw new InvalidOperationException("Empty prompt templates did not restore the default");
            IDictionary fallbackTemplate = (IDictionary)fallbackTemplates[0];
            if (!String.Equals(Convert.ToString(fallbackTemplate["name"]), "Neewer Home", StringComparison.Ordinal) ||
                Convert.ToString(fallbackTemplate["prompt"]).IndexOf("项目上下文使用规则", StringComparison.Ordinal) < 0)
                throw new InvalidOperationException("The Neewer Home default prompt was not restored");
            ArrayList legacyTemplateInput = new ArrayList
            {
                new Dictionary<string, object>
                {
                    { "id", "default-mobile-bug" },
                    { "name", "通用移动端缺陷" },
                    { "prompt", "你是一名移动端软件缺陷分析助手。请结合日志、缺陷发生节点截图和录屏，识别最可能的故障现象与根因，并生成可直接提交到禅道的 Bug 信息，包括标题、复现步骤、实际结果、预期结果、影响范围和关键分析依据。不要编造附件中不存在的事实。" }
                }
            };
            IList migratedTemplates = (IList)normalizeTemplates.Invoke(null, new object[] { legacyTemplateInput });
            IDictionary migratedTemplate = (IDictionary)migratedTemplates[0];
            if (!String.Equals(Convert.ToString(migratedTemplate["name"]), "Neewer Home", StringComparison.Ordinal))
                throw new InvalidOperationException("The legacy default prompt was not migrated");
            ArrayList templateInput = new ArrayList
            {
                new Dictionary<string, object>
                {
                    { "id", "template-one" }, { "name", "Template one" }, { "prompt", "First prompt" }
                },
                new Dictionary<string, object>
                {
                    { "id", "template-two" }, { "name", "Template two" }, { "prompt", "Second prompt" }
                }
            };
            IList normalizedTemplates = (IList)normalizeTemplates.Invoke(null, new object[] { templateInput });
            if (normalizedTemplates.Count != 2)
                throw new InvalidOperationException("Valid prompt templates were not preserved");
            Type serviceType = host.GetType("DeskFlow.Native.PhoneMonitorService", true);
            Type attachmentType = host.GetType(
                "DeskFlow.Native.PhoneMonitorService+SubmissionAttachment", true);
            MethodInfo resolveSubmissionSource = serviceType.GetMethod("ResolveSubmissionSource",
                BindingFlags.Static | BindingFlags.NonPublic);
            if (!String.Equals(Convert.ToString(resolveSubmissionSource.Invoke(null, new object[] { "  " })),
                "ai_one_click", StringComparison.Ordinal))
                throw new InvalidOperationException("Empty additional context must use AI one-click submission");
            if (!String.Equals(Convert.ToString(resolveSubmissionSource.Invoke(null, new object[] { "复现时设备离线" })),
                "manual_review", StringComparison.Ordinal))
                throw new InvalidOperationException("Additional context must use manual review submission");
            service = Activator.CreateInstance(serviceType,
                BindingFlags.Instance | BindingFlags.NonPublic, null, new object[]
                {
                    new Func<string>(delegate { return ""; }),
                    new Func<string>(delegate { return ""; }),
                    work,
                    null,
                    "http://127.0.0.1:" + port + "/submissions"
                }, CultureInfo.InvariantCulture);

            IList attachments = (IList)Activator.CreateInstance(typeof(System.Collections.Generic.List<>)
                .MakeGenericType(attachmentType));
            attachments.Add(Attachment(attachmentType, log, "phone.log", "log", "text/plain"));
            attachments.Add(Attachment(attachmentType, video, "recording.mp4", "screen_recording", "video/mp4"));
            attachments.Add(Attachment(attachmentType, screenshot, "screenshot.jpg", "screenshot", "image/jpeg"));
            attachments.Add(Attachment(attachmentType, screenshot, "expected.jpg", "screenshot", "image/jpeg",
                "expected_screenshot"));
            attachments.Add(Attachment(attachmentType, screenshot, "reference-240x533.jpg", "screenshot",
                "image/jpeg", "reference_image"));
            MethodInfo post = serviceType.GetMethod("PostSubmission",
                BindingFlags.Instance | BindingFlags.NonPublic);
            MethodInfo buildAiPrompt = serviceType.GetMethod("BuildAiPrompt",
                BindingFlags.Static | BindingFlags.NonPublic);
            string manualPrompt = Convert.ToString(buildAiPrompt.Invoke(null, new object[]
            {
                new DateTime(2026, 11, 3, 10, 20, 5), "Google Pixel 9", "Android",
                "Neewer Home",
                "失败原因\n设备连接请求超时。\n\n日志中的操作步骤\n1. 打开设备列表\n2. 点击连接",
                "Manual review context"
            }));
            IDictionary result = (IDictionary)post.Invoke(service, new object[]
            {
                attachments, "multipart-smoke", "manual_review", "", "plain-token", manualPrompt, true
            });
            if (!Convert.ToBoolean(result["ok"]) || Convert.ToInt32(result["http_status"]) != 202)
                throw new InvalidOperationException("Multipart submission response was not accepted");
            if (!String.Equals(Convert.ToString(result["analysis_status"]), "queued",
                StringComparison.Ordinal))
                throw new InvalidOperationException("Accepted submission was not normalized to queued");
            if (!result.Contains("attachments"))
                throw new InvalidOperationException("Attachment metadata was not preserved");
            string expectedEndpoint = "http://127.0.0.1:" + port + "/submissions";
            if (!String.Equals(Convert.ToString(result["analysis_endpoint"]), expectedEndpoint,
                StringComparison.Ordinal))
                throw new InvalidOperationException("Submission did not retain its analysis endpoint");

            IList aiAttachments = (IList)Activator.CreateInstance(typeof(System.Collections.Generic.List<>)
                .MakeGenericType(attachmentType));
            aiAttachments.Add(Attachment(attachmentType, log, "phone.log", "log", "text/plain"));
            MethodInfo validateAttachments = serviceType.GetMethod("ValidateSubmissionAttachments",
                BindingFlags.Static | BindingFlags.NonPublic);
            string aiAttachmentError = Convert.ToString(validateAttachments.Invoke(null, new object[] { aiAttachments }));
            if (!String.IsNullOrEmpty(aiAttachmentError))
                throw new InvalidOperationException("AI log-only attachments were rejected: " + aiAttachmentError);
            IList roleAttachments = (IList)Activator.CreateInstance(typeof(System.Collections.Generic.List<>)
                .MakeGenericType(attachmentType));
            roleAttachments.Add(Attachment(attachmentType, log, "role-phone.log", "log", "text/plain", "source_log"));
            roleAttachments.Add(Attachment(attachmentType, screenshot, "expected.jpg", "screenshot", "image/jpeg",
                "expected_screenshot"));
            string roleError = Convert.ToString(validateAttachments.Invoke(null, new object[] { roleAttachments }));
            if (!String.IsNullOrEmpty(roleError))
                throw new InvalidOperationException("Valid attachment role mapping was rejected: " + roleError);
            string aiPrompt = Convert.ToString(buildAiPrompt.Invoke(null, new object[]
            {
                new DateTime(2026, 11, 3, 10, 30, 15), "Google Pixel 9", "Android",
                "Neewer Home",
                "目标应用：NEEWER Studio (com.neewer.neewerapp)\n请分析日志并生成提单内容。",
                "用户补充的缺陷现象"
            }));
            foreach (string expected in new[]
            {
                "缺陷发生时间：2026-11-03 10:30:15", "设备名称：Google Pixel 9", "平台：Android",
                "产品名称：Neewer Home", "影响版本：trunk",
                "补充说明：用户补充的缺陷现象"
            })
                if (!aiPrompt.Contains(expected))
                    throw new InvalidOperationException("AI prompt omitted context: " + expected);
            foreach (string prompt in new[] { manualPrompt, aiPrompt })
                if (prompt.Contains("附件用途") || prompt.Contains("用户补充图片是预期结果"))
                    throw new InvalidOperationException("Prompt included attachment semantics");

            IDictionary aiResult = (IDictionary)post.Invoke(service, new object[]
            {
                aiAttachments, "ai-multipart-smoke", "ai_one_click", "", "plain-token", aiPrompt, false
            });
            if (!Convert.ToBoolean(aiResult["ok"]) || Convert.ToInt32(aiResult["http_status"]) != 202)
                throw new InvalidOperationException("AI multipart submission response was not accepted");
            if (!String.Equals(Convert.ToString(aiResult["analysis_status"]), "queued",
                StringComparison.Ordinal))
                throw new InvalidOperationException("Accepted AI submission was not normalized to queued");
            if (!String.Equals(Convert.ToString(aiResult["analysis_endpoint"]), expectedEndpoint,
                StringComparison.Ordinal))
                throw new InvalidOperationException("AI submission did not retain its analysis endpoint");
            if ((bool)aiResult["echo"])
                throw new InvalidOperationException("Automatic submission lost its disabled echo mode");
            if (!(bool)post.GetParameters()[6].DefaultValue)
                throw new InvalidOperationException("Legacy callers must default to echo enabled");
            IDictionary echoResult = (IDictionary)post.Invoke(service, new object[]
            {
                aiAttachments, "ai-echo-smoke", "ai_one_click", "", "plain-token", aiPrompt, true
            });
            if (!(bool)echoResult["echo"] || !(bool)echoResult["ok"] ||
                Convert.ToString(echoResult["analysis_status"]) != "awaiting_confirmation" ||
                Convert.ToString(echoResult["decisionStatus"]) != "awaiting_confirmation")
                throw new InvalidOperationException("Echo response did not retain awaiting_confirmation");

            MethodInfo submissionResponse = serviceType.GetMethod("SubmissionResponse",
                BindingFlags.Static | BindingFlags.NonPublic);
            IDictionary creatingBug = (IDictionary)submissionResponse.Invoke(null, new object[]
            {
                HttpStatusCode.Accepted,
                "{\"submissionId\":\"status-smoke\",\"status\":\"creating_bug\"," +
                "\"duplicate\":false,\"sha256\":\"abc\",\"attachments\":[]}",
                "status-smoke"
            });
            if (!String.Equals(Convert.ToString(creatingBug["analysis_status"]), "creating_bug",
                StringComparison.Ordinal))
                throw new InvalidOperationException("creating_bug status was not preserved");
            if (!Convert.ToString(creatingBug["message"]).Contains("创建禅道 BUG"))
                throw new InvalidOperationException("creating_bug message was not normalized");

            IDictionary analyzed = (IDictionary)submissionResponse.Invoke(null, new object[]
            {
                HttpStatusCode.OK,
                "{\"submissionId\":\"status-smoke\",\"status\":\"analyzed\"," +
                "\"duplicate\":false,\"sha256\":\"abc\",\"attachments\":[]," +
                "\"outcome\":{\"action\":\"create_bug\",\"title\":\"Status smoke\"," +
                "\"bugId\":4588,\"bugUrl\":\"https://zentao.example/bug-view-4588.html\"," +
                "\"attachments\":[]}}",
                "status-smoke"
            });
            if (!String.Equals(Convert.ToString(analyzed["analysis_status"]), "analyzed",
                StringComparison.Ordinal) || !analyzed.Contains("outcome"))
                throw new InvalidOperationException("Analyzed response did not preserve its outcome");
        }
        finally
        {
            IDisposable disposable = service as IDisposable;
            if (disposable != null) disposable.Dispose();
            server.Join(5000);
            listener.Stop();
        }

        if (serverError != null) throw new InvalidOperationException("Test server failed", serverError);
        string manualBody = requestBodies[0] ?? "";
        string aiBody = requestBodies[1] ?? "";
        string echoBody = requestBodies[2] ?? "";
        foreach (string body in requestBodies)
            if (Count(body, "name=\"echo\"") + Count(body, "name=echo") != 1)
                throw new InvalidOperationException("Echo field must be written exactly once");
        if (!HasValue(manualBody, "echo", "true") || !HasValue(aiBody, "echo", "false") ||
            !HasValue(echoBody, "echo", "true"))
            throw new InvalidOperationException("Multipart echo did not use literal true/false");
        if (Count(manualBody, "name=\"files[]\"") != 5 ||
            Count(manualBody, "name=\"categories[]\"") != 5 ||
            Count(manualBody, "name=\"attachmentRoles[]\"") != 5 ||
            Count(aiBody, "name=\"files[]\"") != 1 ||
            Count(aiBody, "name=\"categories[]\"") != 1 ||
            Count(aiBody, "name=\"attachmentRoles[]\"") != 1)
            throw new InvalidOperationException("Attachment fields were not paired");
        foreach (string expected in new[]
        {
            "log", "screen_recording", "screenshot", "source_log", "defect_recording",
            "defect_screenshot", "expected_screenshot", "reference_image", "manual_review", "plain-token",
            "失败原因", "设备连接请求超时", "日志中的操作步骤", "打开设备列表", "点击连接",
            "Manual review context", "Google Pixel 9", "Android"
        })
            if (!manualBody.Contains(expected)) throw new InvalidOperationException("Missing multipart value: " + expected);
        if (Count(manualBody, "name=\"submissionSource\"") +
            Count(manualBody, "name=submissionSource") != 1)
            throw new InvalidOperationException("Submission source field was not written exactly once");
        if (HasField(manualBody, "previousSubmissionId"))
            throw new InvalidOperationException("Independent manual review unexpectedly included previousSubmissionId");
        if (HasField(aiBody, "previousSubmissionId"))
            throw new InvalidOperationException("AI one-click submission unexpectedly included previousSubmissionId");
        foreach (string expected in new[]
        {
            "ai_one_click", "plain-token", "Neewer Home", "NEEWER Studio", "com.neewer.neewerapp", "trunk",
            "Google Pixel 9", "Android"
        })
            if (!aiBody.Contains(expected)) throw new InvalidOperationException("Missing AI multipart value: " + expected);
        if (HasField(manualBody, "promptTitle") || HasField(aiBody, "promptTitle"))
            throw new InvalidOperationException("Submission unexpectedly included promptTitle");
        foreach (string optionalCategory in new[] { "screen_recording", "screenshot" })
            if (aiBody.Contains(optionalCategory))
                throw new InvalidOperationException("AI log-only submission unexpectedly included: " + optionalCategory);
        foreach (string body in new[] { manualBody, aiBody })
        {
            foreach (string forbiddenField in new[]
            {
                "productID", "assignedTo", "type", "project", "execution", "severity", "pri", "story",
                "targetApplication", "defectOccurredAt", "packageName", "openedBuild"
            })
                if (HasField(body, forbiddenField))
                    throw new InvalidOperationException("Prompt submission included forbidden field: " + forbiddenField);
            if (!HasField(body, "prompt"))
                throw new InvalidOperationException("Prompt submission omitted field: prompt");
            foreach (string legacyField in new[] { "systemPrompt", "additionalContext" })
                if (HasField(body, legacyField))
                    throw new InvalidOperationException("Submission included legacy field: " + legacyField);
        }
        if (manualBody.Contains("name=\"file\"") || aiBody.Contains("name=\"file\""))
            throw new InvalidOperationException("Legacy single-file field is still present");
        foreach (string headers in requestHeaders)
            if ((headers ?? "").IndexOf("Content-Type: multipart/form-data; boundary=",
                StringComparison.OrdinalIgnoreCase) < 0)
                throw new InvalidOperationException("Multipart boundary was not generated");

        Console.WriteLine("MANUAL_FILES=5");
        Console.WriteLine("AI_FILES=1");
        Console.WriteLine("AI_REQUIRED_CATEGORY=log");
        Console.WriteLine("AI_PROMPT_CONTEXT=device+platform");
        Console.WriteLine("SUBMISSION_STATUSES=queued,analyzing,creating_bug,analyzed,failed");
        Console.WriteLine("SUBMISSION_OUTCOME=preserved");
        Console.WriteLine("SUBMISSION_SOURCE=manual_review");
        Console.WriteLine("AI_SUBMISSION_SOURCE=ai_one_click");
        Console.WriteLine("AI_PROMPT_PRODUCT=Neewer Home");
        Console.WriteLine("SUBMISSION_ROUTING=empty:ai_one_click,filled:manual_review");
        Console.WriteLine("MANUAL_PREVIOUS_SUBMISSION=optional");
        Console.WriteLine("SUBMISSION_FIELDS=prompt");
        Console.WriteLine("PROMPT_TEMPLATES=default+multiple");
        Console.WriteLine("HTTP_STATUS=202");
        Console.WriteLine("ECHO=default_true,persisted_false,multipart_true_false,awaiting_confirmation");
        return 0;
    }

    private static object Attachment(Type type, string path, string name, string category, string contentType,
        string role = "")
    {
        object value = Activator.CreateInstance(type, true);
        Set(type, value, "Path", path);
        Set(type, value, "FileName", name);
        Set(type, value, "Category", category);
        Set(type, value, "Role", role);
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

    private static bool HasValue(string body, string field, string value)
    {
        int start = body.IndexOf("name=\"" + field + "\"", StringComparison.Ordinal);
        if (start < 0) start = body.IndexOf("name=" + field + "\r\n", StringComparison.Ordinal);
        if (start < 0) return false;
        int content = body.IndexOf("\r\n\r\n", start, StringComparison.Ordinal);
        return content >= 0 && body.Substring(content + 4).StartsWith(value + "\r\n", StringComparison.Ordinal);
    }

    private static bool HasField(string body, string field)
    {
        return body.Contains("name=\"" + field + "\"") || body.Contains("name=" + field + "\r\n");
    }
}
