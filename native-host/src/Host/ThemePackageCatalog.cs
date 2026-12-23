using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text.RegularExpressions;

namespace Iris.Native
{
    // 运行时主题包同时提供原生窗口材质与底色配置；保留历史清单作为只读兼容回退输入，不作为主题安装入口。
    internal sealed class ThemePackageCatalog
    {
        private readonly string directory;
        internal readonly ThemeBundleStore Bundles;

        internal ThemePackageCatalog(string frontendDirectory, string userDirectory = null, string initialThemeId = null)
        {
            directory = Path.Combine(frontendDirectory, "themes");
            Bundles = new ThemeBundleStore(frontendDirectory, userDirectory);
            if (initialThemeId != null) Bundles.RefreshPriority(initialThemeId);
            else Bundles.Refresh();
        }

        internal string NormalizeSelection(string selection)
        {
            string id = selection == "none" ? "classic" : selection;
            Dictionary<string, object> manifest;
            return TryRead(id, out manifest) ? (id == "classic" ? "none" : id) : "none";
        }

        internal bool IsAvailable(string selection)
        {
            Dictionary<string, object> manifest;
            return TryRead(selection == "none" ? "classic" : selection, out manifest);
        }

        internal bool UsesOpaqueWindow(string selection)
        {
            Dictionary<string, object> window = Window(selection);
            object material;
            return window.TryGetValue("material", out material) && JsonUtil.StringValue(material, "acrylic") == "opaque";
        }

        internal Color WindowColor(string selection, string tone)
        {
            object value;
            Dictionary<string, object> colors;
            if (Window(selection).TryGetValue("background", out value) &&
                (colors = value as Dictionary<string, object>) != null && colors.TryGetValue(tone, out value))
            {
                string color = JsonUtil.StringValue(value, "");
                if (Regex.IsMatch(color, "^#[0-9a-fA-F]{6}$")) return ColorTranslator.FromHtml(color);
            }
            return Color.FromArgb(44, 46, 52);
        }

        internal Color AccentColor(string selection, string tone)
        {
            Dictionary<string, object> manifest;
            object interactionValue;
            Dictionary<string, object> interaction;
            object toneValue;
            Dictionary<string, object> toneColors;
            object accentValue;
            if (TryRead(selection == "none" ? "classic" : selection, out manifest) &&
                manifest.TryGetValue("interaction", out interactionValue) &&
                (interaction = interactionValue as Dictionary<string, object>) != null &&
                interaction.TryGetValue(tone, out toneValue) &&
                (toneColors = toneValue as Dictionary<string, object>) != null &&
                toneColors.TryGetValue("accent", out accentValue))
            {
                string color = JsonUtil.StringValue(accentValue, "");
                if (Regex.IsMatch(color, "^#[0-9a-fA-F]{6}$")) return ColorTranslator.FromHtml(color);
            }
            return Color.FromArgb(0xDE, 0x76, 0x22);
        }

        internal uint AcrylicTint(string selection, string tone)
        {
            object value;
            Dictionary<string, object> colors;
            if(Window(selection).TryGetValue("acrylicTint",out value) && (colors=value as Dictionary<string,object>)!=null && colors.TryGetValue(tone,out value))
            {
                string color=JsonUtil.StringValue(value,"");
                if(Regex.IsMatch(color,"^#[0-9a-fA-F]{8}$"))
                {
                    uint rgba=Convert.ToUInt32(color.Substring(1),16);
                    // 将 CSS #RRGGBBAA 字节序转换为 Windows AccentPolicy 使用的 #AABBGGRR。
                    return ((rgba&255)<<24)|((rgba>>8&255)<<16)|((rgba>>16&255)<<8)|(rgba>>24);
                }
            }
            return 0;
        }

        internal bool DarkMode(string selection,string tone)
        {
            object value;
            Dictionary<string,object> modes;
            return Window(selection).TryGetValue("darkMode",out value) && (modes=value as Dictionary<string,object>)!=null && modes.TryGetValue(tone,out value) && JsonUtil.BoolValue(value,false);
        }

        private Dictionary<string, object> Window(string selection)
        {
            Dictionary<string, object> manifest;
            object window;
            if (TryRead(selection == "none" ? "classic" : selection, out manifest) && manifest.TryGetValue("window", out window))
                return window as Dictionary<string, object> ?? new Dictionary<string, object>();
            return new Dictionary<string, object>();
        }

        private bool TryRead(string id, out Dictionary<string, object> manifest)
        {
            manifest = null;
            if (String.IsNullOrEmpty(id) || !Regex.IsMatch(id, "^[a-z][a-z0-9-]{0,63}$")) return false;
            manifest=Bundles.Theme(id);
            if(manifest!=null)return true;
            if (!Bundles.FullRefreshCompleted && Bundles.EnsureThemeLoaded(id))
            {
                manifest = Bundles.Theme(id);
                if (manifest != null) return true;
            }
            string path = Path.Combine(directory, id, "theme.json");
            if (!File.Exists(path)) return false;
            try
            {
                manifest = JsonUtil.CreateSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
                object value;
                if (manifest == null || !manifest.TryGetValue("schemaVersion", out value) || JsonUtil.IntValue(value, 0) != 5) return false;
                if (manifest == null || !manifest.TryGetValue("id", out value) || JsonUtil.StringValue(value, "") != id) return false;
                if (!manifest.TryGetValue("format", out value) || JsonUtil.StringValue(value, "") != "iris-theme") return false;
                if (!manifest.TryGetValue("window", out value)) return false;
                Dictionary<string, object> window = value as Dictionary<string, object>;
                if (window == null || !window.TryGetValue("material", out value)) return false;
                string material = JsonUtil.StringValue(value, "");
                return material == "acrylic" || material == "opaque";
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
            catch (ArgumentException) { return false; }
            catch (InvalidOperationException) { return false; }
        }
    }
}
