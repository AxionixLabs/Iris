using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace DeskFlow.Native
{
    internal sealed class LauncherService
    {
        private readonly string[] roots;

        internal LauncherService()
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            roots = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu),
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                Path.Combine(home, "Downloads")
            };
        }

        internal object Search(string query)
        {
            query = (query ?? "").Trim();
            if (query.Length == 0) return Popular();
            string lower = query.ToLowerInvariant();
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            if (lower.StartsWith("http://") || lower.StartsWith("https://") ||
                (lower.Contains(".") && !lower.Contains(" ") && !lower.Contains("\\")))
            {
                string url = lower.StartsWith("http://") || lower.StartsWith("https://") ? query : "https://" + query;
                result.Add(Item("打开网页：" + query, url, "web", "在默认浏览器中打开"));
            }
            foreach (string root in roots.Where(Directory.Exists))
            {
                SearchDirectory(root, root, lower, result, 0);
                if (result.Count >= 40) break;
            }
            if (result.Count == 0) result.Add(Item("没有找到匹配项", "", "empty", "尝试更短的关键词"));
            return result.Take(40).ToArray();
        }

        internal Dictionary<string, object> Launch(string target)
        {
            if (String.IsNullOrWhiteSpace(target)) return Result(false, "目标为空");
            try
            {
                if (!target.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                    !target.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
                    !File.Exists(target) && !Directory.Exists(target) &&
                    !target.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) &&
                    !target.EndsWith(".url", StringComparison.OrdinalIgnoreCase))
                    return Result(false, "文件不存在");
                Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
                return Result(true, "已启动");
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        private void SearchDirectory(string root, string current, string query, List<Dictionary<string, object>> result, int depth)
        {
            if (depth > 2 || result.Count >= 40) return;
            try
            {
                foreach (string file in Directory.EnumerateFiles(current))
                {
                    if (result.Count >= 40) return;
                    string name = Path.GetFileName(file);
                    if (!name.ToLowerInvariant().Contains(query)) continue;
                    string extension = Path.GetExtension(file).ToLowerInvariant();
                    bool executable = new[] { ".lnk", ".url", ".exe", ".bat", ".cmd", ".ps1" }.Contains(extension);
                    bool userFile = root.EndsWith("Desktop", StringComparison.OrdinalIgnoreCase) ||
                                    root.EndsWith("Documents", StringComparison.OrdinalIgnoreCase) ||
                                    root.EndsWith("Downloads", StringComparison.OrdinalIgnoreCase);
                    if (executable || userFile)
                        result.Add(Item(Path.GetFileNameWithoutExtension(file), file,
                            executable ? "app" : "file", Path.GetDirectoryName(file)));
                }
                if (depth >= 2) return;
                foreach (string directory in Directory.EnumerateDirectories(current).Take(40))
                {
                    SearchDirectory(root, directory, query, result, depth + 1);
                    if (result.Count >= 40) return;
                }
            }
            catch { }
        }

        private object Popular()
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return new[]
            {
                Item("打开下载文件夹", Path.Combine(home, "Downloads"), "folder", "常用位置"),
                Item("打开桌面", Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "folder", "常用位置"),
                Item("打开 ChatGPT", "https://chatgpt.com", "web", "网页"),
                Item("打开 GitHub", "https://github.com", "web", "网页")
            };
        }

        private static Dictionary<string, object> Item(string name, string path, string kind, string detail)
        {
            return new Dictionary<string, object> { { "name", name }, { "path", path }, { "kind", kind }, { "detail", detail } };
        }

        private static Dictionary<string, object> Result(bool ok, string message)
        {
            return new Dictionary<string, object> { { "ok", ok }, { "message", message } };
        }
    }
}
