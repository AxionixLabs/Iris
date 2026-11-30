using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using DeskFlow.Native;

internal static class ThemePackageCatalogSmoke
{
    internal static void Run()
    {
        string root = Path.Combine(Path.GetTempPath(), "DeskFlow.ThemeCatalog." + Guid.NewGuid().ToString("N"));
        try
        {
            string theme = Path.Combine(root, "themes", "new-package");
            Directory.CreateDirectory(theme);
            string path = Path.Combine(theme, "theme.json");
            var manifest = new Dictionary<string, object> {
                {"schemaVersion", 2},
                {"id", "new-package"}, {"format", "deskflow-theme"},
                {"window", new Dictionary<string, object> {
                    {"acrylicTint",new Dictionary<string,object>{{"dark","#42464a66"},{"light","#eff3f8bb"}}},
                    {"darkMode",new Dictionary<string,object>{{"dark",true},{"light",false}}},
                    {"material", "opaque"}, {"background", new Dictionary<string, object> {
                        {"dark", "#123456"}, {"light", "#abcdef"}
                    }}
                }}
            };
            File.WriteAllText(path, JsonUtil.CreateSerializer().Serialize(manifest));
            var catalog = new ThemePackageCatalog(root);
            Require(catalog.IsAvailable("new-package"), "new package discovery");
            Require(catalog.NormalizeSelection("new-package") == "new-package", "custom selection persists");
            Require(catalog.UsesOpaqueWindow("new-package"), "custom opaque material");
            Require(catalog.AcrylicTint("new-package","dark")==0x664A4642u,"CSS tint converts to native ABGR");
            Require(catalog.DarkMode("new-package","dark")&&!catalog.DarkMode("new-package","light"),"native dark mode follows package");
            Require(catalog.WindowColor("new-package", "dark").ToArgb() == Color.FromArgb(0x12,0x34,0x56).ToArgb(), "custom dark background");
            Require(catalog.WindowColor("new-package", "light").ToArgb() == Color.FromArgb(0xab,0xcd,0xef).ToArgb(), "custom light background");
            ((Dictionary<string, object>)manifest["window"])["material"] = "acrylic";
            File.WriteAllText(path, JsonUtil.CreateSerializer().Serialize(manifest));
            Require(!catalog.UsesOpaqueWindow("new-package"), "material comes from package");
            Require(!catalog.IsAvailable("../new-package") && !catalog.IsAvailable("missing"), "invalid/missing package rejected");
            Require(catalog.NormalizeSelection("missing") == "none", "missing package falls back to classic");
            manifest["id"] = "classic";
            Directory.CreateDirectory(Path.Combine(root, "themes", "classic"));
            File.WriteAllText(Path.Combine(root,"themes","classic","theme.json"), JsonUtil.CreateSerializer().Serialize(manifest));
            Require(catalog.IsAvailable("none") && catalog.NormalizeSelection("classic") == "none", "legacy classic selection");
            File.WriteAllText(path, JsonUtil.CreateSerializer().Serialize(manifest));
            Require(!catalog.IsAvailable("new-package"), "mismatched package identity rejected");
            Console.WriteLine("PASS theme catalog: additional package ID, material, backgrounds, config identity and classic compatibility");
        }
        finally {
            if (Path.GetFullPath(root).StartsWith(Path.GetFullPath(Path.GetTempPath()), StringComparison.OrdinalIgnoreCase) &&
                Path.GetFileName(root).StartsWith("DeskFlow.ThemeCatalog.") && Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    private static void Require(bool value,string label) { if(!value)throw new Exception("Theme package catalog: "+label); }
}
