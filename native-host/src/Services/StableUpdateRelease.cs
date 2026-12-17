using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Iris.Native
{
    internal static class StableUpdateRelease
    {
        private const string Repository = "AxionixLabs/Iris";

        internal static string GetMetadataUrl(string version, string packageUrl)
        {
            if (!Regex.IsMatch(version, @"\A(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}\z"))
                throw new InvalidDataException("后台更新仅接受正式版本");
            Uri uri;
            string prefix = "/" + Repository + "/releases/download/v" + version + "/";
            if (!Uri.TryCreate(packageUrl, UriKind.Absolute, out uri) || !IsHttps(uri) ||
                uri.Host != "github.com" || uri.Query.Length != 0 || uri.Fragment.Length != 0 ||
                !uri.AbsolutePath.StartsWith(prefix, StringComparison.Ordinal) ||
                !Regex.IsMatch(uri.AbsolutePath.Substring(prefix.Length), @"\A[A-Za-z0-9][A-Za-z0-9._-]*\.zip\z"))
                throw new InvalidDataException("后台更新包必须来自 Iris 的正式 GitHub Release");
            return "https://api.github.com/repos/" + Repository + "/releases/tags/v" + version;
        }

        internal static void Verify(string json, string version, string packageUrl, long size, string sha256)
        {
            var release = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
            if (release == null || !Object.Equals(Value(release, "tag_name"), "v" + version) ||
                !Object.Equals(Value(release, "draft"), false) || !Object.Equals(Value(release, "prerelease"), false))
                throw new InvalidDataException("GitHub 未提供对应的正式版本");

            var assets = Value(release, "assets") as IList;
            if (assets != null)
                foreach (var entry in assets)
                {
                    var asset = entry as Dictionary<string, object>;
                    if (asset == null || !Object.Equals(Value(asset, "browser_download_url"), packageUrl)) continue;
                    object length = Value(asset, "size");
                    if (Object.Equals(Value(asset, "state"), "uploaded") &&
                        (length is int || length is long) && Convert.ToInt64(length) == size &&
                        String.Equals(Value(asset, "digest") as string, "sha256:" + sha256, StringComparison.OrdinalIgnoreCase))
                        return;
                }
            throw new InvalidDataException("Horizon 清单与 GitHub 的更新包大小或 SHA-256 不一致");
        }

        internal static bool IsDownloadRedirect(Uri uri)
        {
            return IsHttps(uri) && (uri.Host == "github.com" || uri.Host == "release-assets.githubusercontent.com" ||
                uri.Host == "objects.githubusercontent.com");
        }

        private static bool IsHttps(Uri uri)
        {
            return uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && uri.UserInfo.Length == 0;
        }

        private static object Value(Dictionary<string, object> data, string name)
        {
            object value;
            return data.TryGetValue(name, out value) ? value : null;
        }
    }
}
