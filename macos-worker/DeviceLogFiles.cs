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
        private readonly Queue<(DateTime Time, long End)> writes = new();
        private FileStream file = initial;
        private bool droppingLine;

        internal bool Rotate(string path, string archived, DateTime? cutoff = null)
        {
            lock (gate)
            {
                long end = file.Position;
                long split = end;
                if (cutoff is DateTime before &&
                    (writes.TryPeek(out _) ? writes.Last().Time > before : File.GetLastWriteTimeUtc(path) > before))
                {
                    split = writes.Where(write => write.Time <= before).Select(write => write.End).LastOrDefault();
                    // Keep any line that straddles the cutoff.
                    while (split > 0)
                    {
                        file.Position = split - 1;
                        if (file.ReadByte() == '\n') break;
                        split--;
                    }
                    file.Position = end;
                }
                if (split == 0) return false;
                var replacement = path + ".next-" + Guid.NewGuid().ToString("N");
                FileStream? next = null;
                bool archivedCreated = false;
                try
                {
                    next = new FileStream(replacement, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read | FileShare.Delete);
                    file.Position = split;
                    file.CopyTo(next);
                    next.Flush(true);
                    using (var history = new FileStream(archived, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
                    {
                        archivedCreated = true;
                        file.Position = 0;
                        long remaining = split;
                        while (remaining > 0)
                        {
                            int length = file.Read(retained, 0, (int)Math.Min(retained.Length, remaining));
                            if (length == 0) throw new EndOfStreamException();
                            history.Write(retained, 0, length);
                            remaining -= length;
                        }
                        history.Flush(true);
                    }
                    if (cutoff is DateTime confirmed) File.SetLastWriteTimeUtc(archived, confirmed.AddMilliseconds(-1));
                    File.Move(replacement, path, overwrite: true);
                    var previous = file;
                    file = next;
                    next = null;
                    var kept = writes.Where(write => write.End > split).ToArray();
                    writes.Clear();
                    foreach (var write in kept) writes.Enqueue((write.Time, write.End - split));
                    previous.Dispose();
                    return true;
                }
                catch
                {
                    if (next != null)
                    {
                        file.Position = end;
                        if (archivedCreated) File.Delete(archived);
                    }
                    throw;
                }
                finally
                {
                    next?.Dispose();
                    File.Delete(replacement);
                }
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
                    var kept = writes.Where(write => write.End > source - destination).ToArray();
                    writes.Clear();
                    foreach (var write in kept) writes.Enqueue((write.Time, write.End - (source - destination)));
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
                writes.Enqueue((DateTime.UtcNow, file.Position));
                if (writes.Count > 2048) writes.Dequeue();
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
