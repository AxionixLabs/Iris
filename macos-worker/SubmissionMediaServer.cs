using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;

namespace DeskFlow.Worker;

// Only explicitly registered media are served; URLs carry an unguessable per-process capability.
internal sealed class SubmissionMediaServer : IDisposable
{
    private readonly HttpListener _listener = new();
    private readonly ConcurrentDictionary<string, string> _files = new(StringComparer.Ordinal);
    private readonly string _token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
    private readonly string _base;
    private readonly CancellationTokenSource _stop = new();
    internal SubmissionMediaServer()
    {
        for (var attempt = 0; ; attempt++)
        {
            var socket = new TcpListener(IPAddress.Loopback, 0); socket.Start();
            var port = ((IPEndPoint)socket.LocalEndpoint).Port; socket.Stop();
            _base = $"http://127.0.0.1:{port}/";
            _listener.Prefixes.Clear(); _listener.Prefixes.Add(_base);
            try { _listener.Start(); break; } catch (HttpListenerException) when (attempt < 4) { }
        }
        _ = ListenAsync();
    }
    internal string Register(string path)
    {
        path = Path.GetFullPath(path);
        if (!File.Exists(path)) throw new IOException("预览文件不存在");
        var id = Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(path)));
        _files[id] = path;
        return _base + _token + "/" + id;
    }
    private async Task ListenAsync()
    {
        try { while (!_stop.IsCancellationRequested) { var context = await _listener.GetContextAsync(); _ = ServeAsync(context); } }
        catch (Exception) when (_stop.IsCancellationRequested) { }
    }
    private async Task ServeAsync(HttpListenerContext context)
    {
        var response = context.Response;
        try
        {
            response.Headers["Access-Control-Allow-Origin"] = "*";
            response.Headers["Access-Control-Expose-Headers"] = "Content-Length, Content-Range, Accept-Ranges";
            response.Headers["Cache-Control"] = "no-store";
            response.Headers["X-Content-Type-Options"] = "nosniff";
            var parts = context.Request.Url!.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length != 2 || parts[0] != _token || !_files.TryGetValue(parts[1], out var path)) { response.StatusCode = 404; return; }
            if (context.Request.HttpMethod is not ("GET" or "HEAD")) { response.StatusCode = 405; return; }
            await using var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 65536, true);
            var length = input.Length; long start = 0, end = length - 1;
            var range = context.Request.Headers["Range"];
            response.Headers["Accept-Ranges"] = "bytes";
            if (range is not null)
            {
                var match = System.Text.RegularExpressions.Regex.Match(range, @"^bytes=(\d*)-(\d*)$");
                bool valid = match.Success && (match.Groups[1].Length > 0 || match.Groups[2].Length > 0);
                if (valid && match.Groups[1].Length > 0)
                {
                    valid = long.TryParse(match.Groups[1].Value, out start);
                    if (match.Groups[2].Length > 0) valid &= long.TryParse(match.Groups[2].Value, out end);
                }
                else if (valid) { valid = long.TryParse(match.Groups[2].Value, out var suffix) && suffix > 0; start = Math.Max(0, length - suffix); }
                end = Math.Min(end, length - 1);
                if (!valid || start < 0 || start >= length || end < start) { response.StatusCode = 416; response.Headers["Content-Range"] = $"bytes */{length}"; return; }
                response.StatusCode = 206; response.Headers["Content-Range"] = $"bytes {start}-{end}/{length}";
            }
            response.ContentType = Path.GetExtension(path).ToLowerInvariant() switch { ".mp4" => "video/mp4", ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", _ => "application/octet-stream" };
            var remaining = Math.Max(0, end - start + 1); response.ContentLength64 = remaining;
            if (context.Request.HttpMethod == "HEAD") return;
            input.Position = start; var buffer = new byte[65536];
            while (remaining > 0)
            {
                var count = await input.ReadAsync(buffer.AsMemory(0, (int)Math.Min(buffer.Length, remaining)), _stop.Token);
                if (count == 0) break;
                await response.OutputStream.WriteAsync(buffer.AsMemory(0, count), _stop.Token); remaining -= count;
            }
        }
        catch (Exception ex) when (ex is IOException or HttpListenerException or ObjectDisposedException or OperationCanceledException) { }
        finally { try { response.Close(); } catch (Exception ex) when (ex is HttpListenerException or ObjectDisposedException) { } }
    }
    public void Dispose() { _stop.Cancel(); _listener.Close(); }
}
