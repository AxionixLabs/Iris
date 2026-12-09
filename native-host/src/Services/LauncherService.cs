using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace DeskFlow.Native
{
    /// <summary>
    /// 快捷启动检索与执行服务，负责搜索本地常用路径、可执行程序及网页目标并交由桌面集成层打开。
    /// </summary>
    internal sealed class LauncherService
    {
        private readonly string[] roots;
        private readonly IPlatformPaths paths;
        private readonly IDesktopIntegration desktop;

        internal LauncherService()
            : this(new WindowsPlatformServices())
        {
        }

        internal LauncherService(IPlatformServices platform)
        {
            paths = platform.Paths;
            desktop = platform.Desktop;
            roots = paths.LauncherRoots.ToArray();
        }

        /// <summary>
        /// 根据关键词检索网页直达项与本地目录文件；关键词为空时返回预设常用项。
        /// </summary>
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

        /// <summary>
        /// 校验并打开指定的本地路径、快捷方式或网页地址。
        /// </summary>
        internal Dictionary<string, object> Launch(string target)
        {
            if (String.IsNullOrWhiteSpace(target)) return Result(false, "目标为空");
            try
            {
                // 仅放行 HTTP/HTTPS 地址或实际存在的本地文件/目录/快捷方式，避免传递无效目标触发异常启动。
                if (!target.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                    !target.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
                    !File.Exists(target) && !Directory.Exists(target) &&
                    !target.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) &&
                    !target.EndsWith(".url", StringComparison.OrdinalIgnoreCase))
                    return Result(false, "文件不存在");
                desktop.OpenTarget(target);
                return Result(true, "已启动");
            }
            catch (Exception exception) { return Result(false, exception.Message); }
        }

        /// <summary>
        /// 递归检索本地启动根目录（限制深度不超过 2 层、总数不超过 40 项以保证响应速度）。
        /// </summary>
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
                    bool executable = desktop.IsLaunchableFile(file);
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
            return new[]
            {
                Item("打开下载文件夹", paths.DownloadsDirectory, "folder", "常用位置"),
                Item("打开桌面", paths.DesktopDirectory, "folder", "常用位置"),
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
