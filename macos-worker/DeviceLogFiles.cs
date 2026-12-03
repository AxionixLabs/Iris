using System.Globalization;
using System.Text.RegularExpressions;

namespace DeskFlow.Worker;

// Ownership is stored separately because sanitized device identifiers can collide.
internal static class DeviceLogFiles
{
    internal static void RegisterOwner(string path, string device) => File.WriteAllText(path + ".device", device);

    internal static string? Resolve(string root, string id, string platform, string device)
    {
        if (string.IsNullOrWhiteSpace(device) || string.IsNullOrWhiteSpace(id) ||
            id.Contains('/') || id.Contains('\\') || Path.GetFileName(id) != id) return null;
        var path = Path.Combine(Path.GetFullPath(root), id);
        if (!File.Exists(path) || !IsPlainPath(path) || !IsOwned(path, platform, device)) return null;
        return path;
    }

    internal static bool IsOwned(string path, string platform, string device)
    {
        if (platform != "android" && platform != "ios") return false;
        var safe = string.Concat(device.Select(c => char.IsLetterOrDigit(c) || c is '.' or '-' or '_' ? c : '_'));
        var prefix = platform + "_log_" + safe + "_";
        var name = Path.GetFileName(path);
        if (!name.StartsWith(prefix, StringComparison.Ordinal) || !name.EndsWith(".txt", StringComparison.Ordinal)) return false;
        var stamp = name.Substring(prefix.Length, name.Length - prefix.Length - 4);
        if (!Regex.IsMatch(stamp, @"^\d{8}_\d{6}(?:_\d{3}_[a-f0-9]{32})?$")) return false;
        if (!DateTime.TryParseExact(stamp.Substring(0, 15), "yyyyMMdd_HHmmss", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out _)) return false;
        var owner = path + ".device";
        if (File.Exists(owner)) return IsPlainPath(owner) && File.ReadAllText(owner) == device;
        // A legacy underscore may represent a different device's colon/slash.
        return safe == device && !device.Contains('_');
    }

    internal static bool CanDelete(string path, IEnumerable<string> activePaths, Func<string, bool> canDelete)
        => IsPlainPath(path) && !activePaths.Contains(path, StringComparer.Ordinal) &&
            !File.Exists(path + ".submitted") && canDelete(path) && (!File.Exists(path + ".device") || (IsPlainPath(path + ".device") && canDelete(path + ".device")));

    internal static bool IsPlainPath(string path)
    {
        try
        {
            for (var current = Path.GetFullPath(path); !string.IsNullOrEmpty(current); current = Path.GetDirectoryName(current))
                if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) return false;
            return true;
        }
        // Listing and cleanup may race with an already completed deletion.
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (ArgumentException) { return false; }
    }
}

internal static class RollingDeviceLog
{
    internal sealed class Sink(FileStream initial, long maximumBytes = 32L * 1024 * 1024) : IDisposable
    {
        private readonly object gate = new();
        private readonly byte[] retained = new byte[(int)Math.Clamp(maximumBytes, 1, 64 * 1024)];
        private FileStream file = initial;
        private bool droppingLine;

        internal void Rotate(string path, string archived)
        {
            lock (gate)
            {
                var replacement = path + ".next-" + Guid.NewGuid().ToString("N");
                using (File.Create(replacement)) { }
                try
                {
                    File.Move(path, archived);
                    try { File.Move(replacement, path); }
                    catch { File.Move(archived, path); throw; }
                    var previous = file;
                    file = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.Read);
                    previous.Dispose();
                }
                finally { File.Delete(replacement); }
            }
        }

        internal void Append(byte[] buffer, int read)
        {
            lock (gate)
            {
                var offset = 0;
                if (file.Position + read > maximumBytes)
                {
                    var end = file.Position;
                    var cut = Math.Max(end / 2, end + read - maximumBytes);
                    file.Position = Math.Max(0, cut - 1);
                    var boundary = cut == 0 || file.ReadByte() == '\n';
                    file.Position = cut;
                    while (!boundary && file.Position < end)
                    {
                        if (file.ReadByte() == '\n') { boundary = true; break; }
                    }
                    var source = file.Position;
                    droppingLine = !boundary;
                    long destination = 0;
                    while (source < end)
                    {
                        file.Position = source;
                        var length = file.Read(retained, 0, (int)Math.Min(retained.Length, end - source));
                        if (length == 0) throw new EndOfStreamException();
                        file.Position = destination;
                        file.Write(retained, 0, length);
                        source += length;
                        destination += length;
                    }
                    file.SetLength(destination);
                    file.Position = destination;
                }
                if (droppingLine)
                {
                    var newline = Array.IndexOf(buffer, (byte)'\n', 0, read);
                    if (newline < 0) return;
                    offset = newline + 1;
                    droppingLine = false;
                }
                file.Write(buffer, offset, read - offset);
                file.Flush();
            }
        }

        internal void Flush(bool toDisk) { lock (gate) file.Flush(toDisk); }
        public void Dispose() { lock (gate) file.Dispose(); }
    }

    internal static Task CopyAsync(Stream input, FileStream file, long maximumBytes = 32L * 1024 * 1024)
        => CopyAsync(input, new Sink(file, maximumBytes), maximumBytes);

    internal static async Task CopyAsync(Stream input, Sink sink, long maximumBytes = 32L * 1024 * 1024)
    {
        if (maximumBytes < 1) throw new ArgumentOutOfRangeException(nameof(maximumBytes));
        var buffer = new byte[(int)Math.Min(64 * 1024, maximumBytes)];
        int read;
        while ((read = await input.ReadAsync(buffer)) > 0) sink.Append(buffer, read);
    }
}
