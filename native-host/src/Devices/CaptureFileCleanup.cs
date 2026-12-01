using System;
using System.Collections.Generic;
using System.IO;

namespace DeskFlow.Native
{
    // Never recurse through links and never infer that a directory grants file deletion.
    internal static class CaptureFileCleanup
    {
        internal static int DeleteReleased(string directory, Func<string, bool> isProtected, Func<string, bool> canDelete)
        {
            if (!Directory.Exists(directory) || HasLink(directory) || isProtected(directory)) return 0;
            int deleted = 0;
            foreach (string entry in Directory.GetFileSystemEntries(directory))
            {
                if (HasLink(entry) || isProtected(entry)) continue;
                if (Directory.Exists(entry))
                {
                    deleted += DeleteReleased(entry, isProtected, canDelete);
                    if (!isProtected(entry) && Directory.GetFileSystemEntries(entry).Length == 0)
                        Directory.Delete(entry, false);
                }
                else if (canDelete(entry)) { File.Delete(entry); deleted++; }
            }
            return deleted;
        }

        internal static bool Discard(string directory, Action<IEnumerable<string>> release,
            Func<string, bool> isProtected, Func<string, bool> canDelete)
        {
            if (HasLink(directory)) return false;
            // The store refuses to release a directory containing any task pin.
            release(new[] { directory });
            if (isProtected(directory)) return false;
            if (!Directory.Exists(directory)) return true;
            ReleaseFiles(directory, release);
            DeleteReleased(directory, isProtected, canDelete);
            if (isProtected(directory) || Directory.GetFileSystemEntries(directory).Length != 0) return false;
            Directory.Delete(directory, false);
            return true;
        }

        private static void ReleaseFiles(string directory, Action<IEnumerable<string>> release)
        {
            foreach (string entry in Directory.GetFileSystemEntries(directory))
            {
                if (HasLink(entry)) continue;
                if (Directory.Exists(entry)) ReleaseFiles(entry, release);
                else release(new[] { entry });
            }
        }

        private static bool HasLink(string path)
        {
            for (string current = Path.GetFullPath(path); !String.IsNullOrEmpty(current); current = Path.GetDirectoryName(current) ?? "")
                if ((File.Exists(current) || Directory.Exists(current)) &&
                    (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) return true;
            return false;
        }
    }
}
