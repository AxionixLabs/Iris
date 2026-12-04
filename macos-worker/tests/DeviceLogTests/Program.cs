using System.Text;
using DeskFlow.Worker;
using DeskFlow.Native;

var root = Path.Combine(OperatingSystem.IsMacOS() ? "/private/tmp" : Path.GetTempPath(), "deskflow-device-log-tests-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
var checks = 0;
void Check(bool pass, string message) { if (!pass) throw new Exception(message); checks++; }
string Fixture(string name) { var path = Path.Combine(root, name); File.WriteAllText(path, "fixture\n"); return path; }
try
{
    var missing = Path.Combine(root, "missing", "absent.txt");
    Check(!DeviceLogFiles.IsPlainPath(missing), "missing path fails closed without throwing");
    Check(!DeviceLogFiles.CanDelete(missing, Array.Empty<string>(), _ => true), "missing delete target fails closed");
    var a = Fixture("android_log_device-A_20261201_120000.txt");
    var b = Fixture("android_log_device-B_20261201_120000.txt");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(a), "android", "device-A") == a, "own legacy log");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(b), "android", "device-A") is null, "cross-device log");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(a), "ios", "device-A") is null, "cross-platform log");
    Check(DeviceLogFiles.Resolve(root, "../" + Path.GetFileName(a), "android", "device-A") is null, "traversal");
    Check(DeviceLogFiles.Resolve(root, a, "android", "device-A") is null, "absolute path");
    var arbitrary = Fixture("android_log_device-A_config.txt");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(arbitrary), "android", "device-A") is null, "non-log suffix");
    var collision = Fixture("android_log_host_5555_20261201_120000.txt");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(collision), "android", "host_5555") is null, "ambiguous legacy identity");
    DeviceLogFiles.RegisterOwner(collision, "host:5555");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(collision), "android", "host:5555") == collision, "exact metadata identity");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(collision), "android", "host_5555") is null, "sanitized collision");
    var modern = Fixture("ios_log_device-A_20261201_120000_123_" + Guid.NewGuid().ToString("N") + ".txt");
    DeviceLogFiles.RegisterOwner(modern, "device-A");
    Check(DeviceLogFiles.Resolve(root, Path.GetFileName(modern), "ios", "device-A") == modern, "unique session name");
    Check(!DeviceLogFiles.CanDelete(a, new[] { a }, _ => true), "active attachment deletion");
    Check(!DeviceLogFiles.CanDelete(a, Array.Empty<string>(), _ => false), "pending/unknown task attachment deletion");
    DeviceLogFiles.RegisterOwner(a, "device-A");
    Check(!DeviceLogFiles.CanDelete(a, Array.Empty<string>(), p => p != a + ".device"), "protected ownership sidecar");
    File.WriteAllText(a + ".submitted", "");
    Check(!DeviceLogFiles.CanDelete(a, Array.Empty<string>(), _ => true), "submitted marker protection");
    File.Delete(a + ".submitted");
    var releasePair = new HashSet<string>();
    foreach (var p in new[] { a, a + ".device" }) releasePair.Add(p);
    Check(DeviceLogFiles.CanDelete(a, Array.Empty<string>(), releasePair.Contains), "discard releases both log and ownership file");
    releasePair.Remove(a + ".device");
    Check(!DeviceLogFiles.CanDelete(a, Array.Empty<string>(), releasePair.Contains), "log release alone cannot delete protected owner file");
    Check(DeviceLogFiles.CanDelete(a, Array.Empty<string>(), _ => true), "unprotected closed log deletion");
    if (!OperatingSystem.IsWindows())
    {
        var link = Path.Combine(root, "ios_log_link_20261201_120000.txt");
        File.CreateSymbolicLink(link, b);
        Check(DeviceLogFiles.Resolve(root, Path.GetFileName(link), "ios", "link") is null, "file symlink");
        var linkedRoot = Path.Combine(root, "linked");
        Directory.CreateSymbolicLink(linkedRoot, root);
        Check(DeviceLogFiles.Resolve(linkedRoot, Path.GetFileName(b), "android", "device-B") is null, "ancestor symlink");
        File.Delete(collision + ".device");
        File.CreateSymbolicLink(collision + ".device", b);
        Check(DeviceLogFiles.Resolve(root, Path.GetFileName(collision), "android", "host:5555") is null, "owner symlink");
        Directory.Delete(linkedRoot);
    }

    // Model the store's exact-file release contract: directories never grant deletion.
    var cleanup = Path.Combine(root, "cleanup");
    Directory.CreateDirectory(cleanup);
    string Cache(string name) { var p = Path.Combine(cleanup, name); Directory.CreateDirectory(Path.GetDirectoryName(p)!); File.WriteAllText(p, "keep"); return p; }
    var released = new HashSet<string>(StringComparer.Ordinal);
    var protectedPaths = new HashSet<string>(StringComparer.Ordinal);
    bool Protected(string p) => protectedPaths.Any(x => x == p || x.StartsWith(p + Path.DirectorySeparatorChar, StringComparison.Ordinal) || p.StartsWith(x + Path.DirectorySeparatorChar, StringComparison.Ordinal));
    bool Allowed(string p) => released.Contains(p) && !Protected(p);
    void Release(IEnumerable<string> paths) { foreach (var p in paths) if (!Protected(p) && File.Exists(p)) released.Add(p); }
    var activeFile = Cache("active/current.mp4");
    var pinnedFile = Cache("unknown-task/log.txt");
    var oldFile = Cache("closed/expired.mp4");
    var unknownFile = Cache("closed/unregistered.txt");
    protectedPaths.UnionWith(new[] { activeFile, pinnedFile });
    released.Add(oldFile);
    Check(CaptureFileCleanup.DeleteReleased(Path.GetDirectoryName(activeFile)!, Protected, Allowed) == 0 && File.Exists(activeFile), "active directory preserved");
    Check(!CaptureFileCleanup.Discard(Path.GetDirectoryName(pinnedFile)!, Release, Protected, Allowed) && File.Exists(pinnedFile), "unknown task directory discard refused");
    Check(CaptureFileCleanup.DeleteReleased(Path.GetDirectoryName(oldFile)!, Protected, Allowed) == 1 && !File.Exists(oldFile) && File.Exists(unknownFile), "cleanup deletes only individually released files");
    Check(CaptureFileCleanup.Discard(Path.GetDirectoryName(unknownFile)!, Release, Protected, Allowed) && !File.Exists(unknownFile), "explicit discard releases each file despite directory not being deletable");
    var stopped = Cache("stopped/writer.txt");
    Check(!DeviceLogFiles.CanDelete(stopped, new[] { stopped }, _ => true), "stopping writer remains active until closed");
    if (!OperatingSystem.IsWindows())
    {
        var linkRoot = Path.Combine(cleanup, "linked-cache");
        Directory.CreateSymbolicLink(linkRoot, Path.GetDirectoryName(activeFile)!);
        Check(CaptureFileCleanup.DeleteReleased(linkRoot, _ => false, _ => true) == 0 && File.Exists(activeFile), "cache cleanup does not traverse linked directory");
        Check(!CaptureFileCleanup.Discard(linkRoot, Release, _ => false, _ => true) && File.Exists(activeFile), "discard refuses linked directory");
        Directory.Delete(linkRoot);
    }

    foreach (var cap in new[] { 1, 7, 32, 1024, 65536 })
    foreach (var chunk in new[] { 1, 3, 17, 65536 })
    {
        var input = string.Concat(Enumerable.Range(0, 2000).Select(i => $"{i:D4} 设备日志\n")) + "9999 END\n";
        var filePath = Path.Combine(root, "rolling.txt");
        await using (var file = new FileStream(filePath, FileMode.Create, FileAccess.ReadWrite, FileShare.Read))
        await using (var source = new ChunkStream(Encoding.UTF8.GetBytes(input), chunk))
        {
            await RollingDeviceLog.CopyAsync(source, file, cap);
            Check(file.Length <= cap, $"cap {cap}, chunk {chunk}");
        }
        var bytes = await File.ReadAllBytesAsync(filePath);
        var result = new UTF8Encoding(false, true).GetString(bytes);
        Check(input.EndsWith(result, StringComparison.Ordinal), "retained chronological suffix");
        if (cap >= 32) Check(result.EndsWith("9999 END\n"), "newest full line retained");
        if (result.Length > 0 && cap >= 32) Check(char.IsDigit(result[0]), "complete line boundary");
    }
    await using (var file = new FileStream(Path.Combine(root, "long.txt"), FileMode.Create, FileAccess.ReadWrite))
    {
        await RollingDeviceLog.CopyAsync(new ChunkStream(Encoding.UTF8.GetBytes(new string('x', 10000) + "\nOK\n"), 13), file, 32);
        file.Position = 0;
        Check(new StreamReader(file, leaveOpen: true).ReadToEnd() == "OK\n", "oversized line does not leak partial tail");
    }
    var activeLog=Path.Combine(root,"live-log.txt");
    var closedLog=Path.Combine(root,"previous-cycle.txt");
    using (var sink=new RollingDeviceLog.Sink(new FileStream(activeLog,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read)))
    {
        var before=Encoding.UTF8.GetBytes("pre-boundary\nline-");
        var after=Encoding.UTF8.GetBytes("that-crosses\npost-boundary\n");
        sink.Append(before,before.Length);
        var cutoff = DateTime.UtcNow;
        await Task.Delay(10);
        sink.Append(after,after.Length);
        Check(sink.Rotate(activeLog,closedLog,cutoff),"cutoff rotates historical bytes even while new bytes arrive");
        var continued=Encoding.UTF8.GetBytes("continue\n");
        sink.Append(continued,continued.Length);
        Check(File.ReadAllText(closedLog)=="pre-boundary\n","rotate detaches the previous cycle");
        Check(File.ReadAllText(activeLog)=="line-that-crosses\npost-boundary\ncontinue\n","live sink keeps the crossing line and every newer line");
    }
    var reference = new DateTime(2027, 1, 1, 0, 0, 5);
    Check(LogcatTimeFilter.TryParse("12-31 23:59:59.999 123 456 I event", reference, out var android) && android.Year == 2026, "Android year rollover");
    Check(LogcatTimeFilter.TryParseIos("Dec 31 23:59:59.123 device event", reference, out var ios) && ios.Year == 2026 && ios.Millisecond == 123, "iOS year/milliseconds");
    Check(LogcatTimeFilter.TryParseIos("Jan  1 00:00:01 device event", reference, out ios) && ios.Year == 2027, "iOS padded day");
    Check(!LogcatTimeFilter.TryParse("02-31 12:00:00.000 invalid", reference, out _), "invalid date");
    Console.WriteLine($"PASS: {checks} device log boundary checks");
}
finally { Directory.Delete(root, true); }

sealed class ChunkStream(byte[] bytes, int chunk) : MemoryStream(bytes)
{
    public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        => base.ReadAsync(buffer[..Math.Min(buffer.Length, chunk)], cancellationToken);
}
