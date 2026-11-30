using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace DeskFlow.Native;

// Keep the Windows service's dictionary contract across the .NET Framework/.NET 8 boundary.
internal sealed class JavaScriptSerializer
{
    public string Serialize(object value) => JsonSerializer.Serialize(value);
    public T Deserialize<T>(string value) => (T)DeserializeObject(value);
    public object DeserializeObject(string value)
    {
        using var document = JsonDocument.Parse(value);
        return Convert(document.RootElement)!;
    }
    internal static object? Convert(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.Object => value.EnumerateObject().ToDictionary(p => p.Name, p => Convert(p.Value)),
        JsonValueKind.Array => value.EnumerateArray().Select(Convert).ToArray(),
        JsonValueKind.String => value.GetString(),
        JsonValueKind.Number => value.TryGetInt64(out var n) ? (object)n : value.GetDouble(),
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        _ => null,
    };
}
internal static class JsonUtil
{
    internal static JavaScriptSerializer CreateSerializer() => new();
    internal static Dictionary<string, object?> AsDictionary(object? value) => value as Dictionary<string, object?> ?? new();
    internal static string StringValue(object? value, string fallback) => value?.ToString() ?? fallback;
    internal static bool BoolValue(object? value, bool fallback) => bool.TryParse(value?.ToString(), out var b) ? b : fallback;
}
internal static class MacMedia
{
    internal static Func<string, string> FindTool = name => new[] { "/opt/homebrew/bin/", "/usr/local/bin/", "/usr/bin/" }
        .Select(p => p + name).FirstOrDefault(File.Exists) ?? "";
    [DllImport("libc", SetLastError = true)] private static extern int kill(int pid, int signal);
    internal static bool Interrupt(Process process)
    {
        try { return !process.HasExited && kill(process.Id, 2) == 0; } catch { return false; }
    }
    private static string Run(string name, params string[] args)
    {
        var tool = FindTool(name);
        if (tool.Length == 0) throw new IOException($"未找到 {name}，请安装 FFmpeg 后重试");
        var info = new ProcessStartInfo(tool) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var arg in args) info.ArgumentList.Add(arg);
        using var process = Process.Start(info) ?? throw new IOException($"无法启动 {name}");
        var output = process.StandardOutput.ReadToEndAsync();
        var error = process.StandardError.ReadToEndAsync();
        if (!process.WaitForExit(30000)) { process.Kill(true); throw new IOException($"{name} 处理超时"); }
        Task.WaitAll(output, error);
        if (process.ExitCode != 0) throw new IOException($"{name} 无法读取或转换媒体文件");
        return output.Result;
    }
    internal static void ValidateImage(string path)
    {
        using var data = JsonDocument.Parse(Run("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height", "-of", "json", path));
        var streams = data.RootElement.GetProperty("streams");
        if (streams.GetArrayLength() != 1) throw new IOException("图片无效");
        var stream = streams[0];
        var codec = stream.GetProperty("codec_name").GetString();
        if (codec is not ("png" or "mjpeg") || stream.GetProperty("width").GetInt32() <= 0 || stream.GetProperty("height").GetInt32() <= 0)
            throw new IOException("只支持有效的 PNG/JPEG 图片");
    }
    internal static string CreateReference(string source, string? destination = null)
    {
        ValidateImage(source);
        destination ??= Path.Combine(Path.GetDirectoryName(source)!, Path.GetFileNameWithoutExtension(source) + "_reference.jpg");
        Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
        Run("ffmpeg", "-y", "-v", "error", "-i", source, "-vf", "scale=240:533", "-frames:v", "1", destination);
        ValidateImage(destination);
        return destination;
    }
}

// The config contains only authenticated ciphertext. The encryption key lives in login Keychain.
internal static class MacCredentialProtection
{
    private const string Security = "/System/Library/Frameworks/Security.framework/Security";
    [DllImport(Security)] private static extern int SecKeychainFindGenericPassword(IntPtr keychain, uint serviceLength, byte[] service, uint accountLength, byte[] account, out uint length, out IntPtr data, IntPtr item);
    [DllImport(Security)] private static extern int SecKeychainAddGenericPassword(IntPtr keychain, uint serviceLength, byte[] service, uint accountLength, byte[] account, uint length, byte[] data, IntPtr item);
    [DllImport(Security)] private static extern int SecKeychainItemFreeContent(IntPtr attributes, IntPtr data);
    private static readonly object Gate = new();
    private static byte[] Key(string path)
    {
        lock (Gate)
        {
            var service = Encoding.UTF8.GetBytes("com.deskflow.zentao");
            var account = Encoding.UTF8.GetBytes(Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(path)))));
            var status = SecKeychainFindGenericPassword(IntPtr.Zero, (uint)service.Length, service, (uint)account.Length, account, out var length, out var data, IntPtr.Zero);
            if (status == 0)
            {
                try { if (length != 32) throw new CryptographicException("钥匙串密钥无效"); var key = new byte[32]; Marshal.Copy(data, key, 0, 32); return key; }
                finally { SecKeychainItemFreeContent(IntPtr.Zero, data); }
            }
            if (status != -25300) throw new CryptographicException($"无法访问 macOS 钥匙串 ({status})，请解锁登录钥匙串");
            var created = RandomNumberGenerator.GetBytes(32);
            status = SecKeychainAddGenericPassword(IntPtr.Zero, (uint)service.Length, service, (uint)account.Length, account, 32, created, IntPtr.Zero);
            if (status == -25299) return Key(path); // Another worker created it concurrently.
            if (status != 0) throw new CryptographicException($"无法保存到 macOS 钥匙串 ({status})");
            return created;
        }
    }
    internal static string Protect(string value, string path, string purpose)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var key = Key(path);
        try
        {
            var bytes = Encoding.UTF8.GetBytes(value);
            var nonce = RandomNumberGenerator.GetBytes(12); var tag = new byte[16]; var ciphertext = new byte[bytes.Length];
            using var aes = new AesGcm(key, 16);
            aes.Encrypt(nonce, bytes, ciphertext, tag, Encoding.UTF8.GetBytes(purpose));
            CryptographicOperations.ZeroMemory(bytes);
            return "mac-v1:" + Convert.ToBase64String(nonce.Concat(tag).Concat(ciphertext).ToArray());
        }
        finally { CryptographicOperations.ZeroMemory(key); }
    }
    internal static string Unprotect(string value, string path, string purpose)
    {
        if (string.IsNullOrEmpty(value)) return "";
        if (!value.StartsWith("mac-v1:", StringComparison.Ordinal)) throw new CryptographicException("凭据来自其他平台，请重新保存禅道账号");
        var bytes = Convert.FromBase64String(value[7..]);
        if (bytes.Length < 28) throw new CryptographicException("凭据损坏，请重新保存禅道账号");
        var key = Key(path);
        try
        {
            var plaintext = new byte[bytes.Length - 28]; using var aes = new AesGcm(key, 16);
            aes.Decrypt(bytes.AsSpan(0, 12), bytes.AsSpan(28), bytes.AsSpan(12, 16), plaintext, Encoding.UTF8.GetBytes(purpose));
            var result = Encoding.UTF8.GetString(plaintext); CryptographicOperations.ZeroMemory(plaintext); return result;
        }
        finally { CryptographicOperations.ZeroMemory(key); }
    }
}
