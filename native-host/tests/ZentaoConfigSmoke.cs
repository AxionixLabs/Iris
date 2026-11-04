using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace DeskFlow.Native
{
    internal static class ZentaoConfigSmoke
    {
        private static int Main()
        {
            string directory = Path.Combine(Path.GetTempPath(), "DeskFlow.ZentaoConfigSmoke." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(directory);
            TcpListener listener = null;
            Thread server = null;
            Exception serverError = null;
            try
            {
                listener = new TcpListener(IPAddress.Loopback, 0);
                listener.Start();
                int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                server = new Thread(new ThreadStart(delegate
                {
                    try { Serve(listener, 6); }
                    catch (Exception exception) { serverError = exception; }
                }));
                server.IsBackground = true;
                server.Start();

                string obsoleteCatalogPath = Path.Combine(directory, "zentao_catalog.json");
                File.WriteAllText(obsoleteCatalogPath, "{}", new UTF8Encoding(false));
                ZentaoConfigService service = new ZentaoConfigService(directory);
                Assert(!File.Exists(obsoleteCatalogPath), "obsolete catalog cache must be removed");
                Dictionary<string, object> missing = service.Save("", "tester", "secret-value");
                Assert(!JsonUtil.BoolValue(missing["ok"], true), "required fields must be rejected");

                string address = "http://127.0.0.1:" + port;
                Dictionary<string, object> saved = service.Save(address + "/", "tester", "secret-value");
                Assert(JsonUtil.BoolValue(saved["ok"], false), "valid configuration must be saved");

                Dictionary<string, object> expired = service.CheckSession();
                Assert(JsonUtil.StringValue(expired["status"], "") == "expired", "missing token must be expired");
                Dictionary<string, object> connected = service.ReconnectSession();
                Assert(JsonUtil.StringValue(connected["status"], "") == "online", "login must establish a session");
                Assert(JsonUtil.StringValue(connected["display_name"], "") == "测试用户", "real name must come from users API");
                Dictionary<string, object> checkedSession = service.CheckSession();
                Assert(JsonUtil.StringValue(checkedSession["status"], "") == "online", "stored token must remain valid");
                Dictionary<string, object> tokenExpired = service.CheckSession();
                Assert(JsonUtil.StringValue(tokenExpired["status"], "") == "expired", "HTTP 401 must expire the token");
                Dictionary<string, object> refreshed = service.ReconnectSession();
                Assert(JsonUtil.StringValue(refreshed["status"], "") == "online", "expired token must be refreshed");

                string raw = File.ReadAllText(Path.Combine(directory, "zentao_config.json"));
                Assert(!raw.Contains("secret-value"), "password must not be stored as plaintext");
                Assert(!raw.Contains("token-secret"), "token must not be stored as plaintext");
                Assert(!raw.Contains("token-refreshed"), "refreshed token must not be stored as plaintext");
                Assert(raw.Contains("password_protected"), "encrypted password field must be present");
                Assert(raw.Contains("token_protected"), "encrypted token field must be present");

                Dictionary<string, object> loaded = service.Get();
                Assert(JsonUtil.BoolValue(loaded["ok"], false), "saved configuration must be readable");
                Assert(JsonUtil.StringValue(loaded["address"], "") == address, "address must be normalized");
                Assert(JsonUtil.StringValue(loaded["username"], "") == "tester", "username must round-trip");
                Assert(JsonUtil.StringValue(loaded["password"], "") == "secret-value", "password must decrypt for the current user");
                server.Join(5000);
                if (serverError != null) throw serverError;
                Console.WriteLine("ZentaoConfigSmoke: PASS");
                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine("ZentaoConfigSmoke: FAIL - " + exception.Message);
                return 1;
            }
            finally
            {
                try { if (listener != null) listener.Stop(); }
                catch { }
                try { Directory.Delete(directory, true); }
                catch { }
            }
        }

        private static void Serve(TcpListener listener, int requestCount)
        {
            int loginCount = 0;
            int usersCount = 0;
            for (int index = 0; index < requestCount; index++)
            {
                using (TcpClient client = listener.AcceptTcpClient())
                using (NetworkStream stream = client.GetStream())
                using (StreamReader reader = new StreamReader(stream, Encoding.ASCII, false, 1024, true))
                {
                    string requestLine = reader.ReadLine() ?? "";
                    Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    string line;
                    while (!String.IsNullOrEmpty(line = reader.ReadLine()))
                    {
                        int separator = line.IndexOf(':');
                        if (separator > 0) headers[line.Substring(0, separator).Trim()] = line.Substring(separator + 1).Trim();
                    }
                    ReadRequestBody(reader, headers);
                    string body;
                    int statusCode = 200;
                    string statusText = "OK";
                    string contentType = "application/json; charset=utf-8";
                    if (requestLine.StartsWith("POST /api.php/v2/users/login ", StringComparison.Ordinal))
                    {
                        loginCount++;
                        body = "{\"token\":\"" + (loginCount == 1 ? "token-secret" : "token-refreshed") + "\"}";
                    }
                    else
                    {
                        string token;
                        string expectedToken = loginCount <= 1 ? "token-secret" : "token-refreshed";
                        Assert(headers.TryGetValue("Token", out token) && token == expectedToken, "users request must carry the current token header");
                        if (requestLine.StartsWith("GET /api.php/v2/users?", StringComparison.Ordinal))
                        {
                            usersCount++;
                            if (usersCount == 3)
                            {
                                statusCode = 401;
                                statusText = "Unauthorized";
                                body = "{\"message\":\"token expired\"}";
                            }
                            else body = "{\"users\":[{\"id\":1,\"account\":\"tester\",\"realname\":\"测试用户\"},{\"id\":2,\"account\":\"dev1\",\"realname\":\"开发一号\",\"role\":\"dev\"}]}";
                        }
                        else throw new InvalidOperationException("Unexpected request: " + requestLine);
                    }
                    byte[] payload = Encoding.UTF8.GetBytes(body);
                    byte[] header = Encoding.ASCII.GetBytes("HTTP/1.1 " + statusCode + " " + statusText + "\r\nContent-Type: " + contentType + "\r\nContent-Length: " + payload.Length + "\r\nConnection: close\r\n\r\n");
                    stream.Write(header, 0, header.Length);
                    stream.Write(payload, 0, payload.Length);
                    stream.Flush();
                }
            }
        }

        private static void ReadRequestBody(StreamReader reader, Dictionary<string, string> headers)
        {
            string value;
            int remaining;
            if (!headers.TryGetValue("Content-Length", out value) ||
                !Int32.TryParse(value, out remaining) || remaining <= 0)
                return;

            char[] buffer = new char[Math.Min(remaining, 1024)];
            while (remaining > 0)
            {
                int read = reader.Read(buffer, 0, Math.Min(buffer.Length, remaining));
                if (read <= 0) throw new EndOfStreamException("Unexpected end of request body");
                remaining -= read;
            }
        }

        private static void Assert(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }
    }
}
