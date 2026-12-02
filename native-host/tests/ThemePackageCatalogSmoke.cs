using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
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
                {"schemaVersion", 5},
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
            RunBundles(root);
        }
        finally {
            if (Path.GetFullPath(root).StartsWith(Path.GetFullPath(Path.GetTempPath()), StringComparison.OrdinalIgnoreCase) &&
                Path.GetFileName(root).StartsWith("DeskFlow.ThemeCatalog.") && Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    private static void Require(bool value,string label) { if(!value)throw new Exception("Theme package catalog: "+label); }
    private static void Reject(Action action,string label){try{action();}catch(InvalidOperationException){return;}catch(InvalidDataException){return;}throw new Exception("Theme bundle accepted "+label);}
    private static void RunBundles(string root)
    {
        string frontend=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"frontend","dist"),user=Path.Combine(root,"bundle-user");
        var store=new ThemeBundleStore(frontend,user);
        Require(store.Refresh().Length>=3,"built-in runtime bundles discovered");
        string coast=Path.Combine(frontend,"themes","coast.dftheme");
        Reject(()=>store.Import(coast,false),"import outside debug mode");
        Reject(()=>store.Export("coast",false),"export outside debug mode");
        Reject(()=>store.Import(Path.Combine(frontend,"themes","classic.dftheme"),true),"classic recovery replacement");
        store.Import(coast,true);
        Require(store.Theme("coast")!=null,"approved runtime available");
        Require(store.Export("coast",true).SequenceEqual(File.ReadAllBytes(coast)),"export preserves package bytes");
        string approved=Path.Combine(user,"approved","coast.dftheme"),broken=Path.Combine(root,"broken.dftheme");
        byte[] original=File.ReadAllBytes(approved);
        foreach(string mode in new[]{"sdk","unknown-field","hash","traversal","duplicate"}){
            using(var input=new ZipArchive(File.OpenRead(coast),ZipArchiveMode.Read))using(var output=new ZipArchive(File.Create(broken),ZipArchiveMode.Create)){
                foreach(var entry in input.Entries){
                    byte[] data;using(var memory=new MemoryStream()){using(var stream=entry.Open())stream.CopyTo(memory);data=memory.ToArray();}
                    if(entry.FullName=="manifest.json"&&(mode=="sdk"||mode=="unknown-field")){
                        var manifest=JsonUtil.CreateSerializer().Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(data));
                        if(mode=="sdk")manifest["sdkVersion"]=2;else manifest["unexpected"]=true;
                        data=Encoding.UTF8.GetBytes(JsonUtil.CreateSerializer().Serialize(manifest));
                    }
                    if(entry.FullName=="runtime/index.js"&&mode=="hash")data=Encoding.UTF8.GetBytes("export default {};");
                    using(var stream=output.CreateEntry(entry.FullName).Open())stream.Write(data,0,data.Length);
                }
                if(mode=="traversal"||mode=="duplicate")using(var stream=output.CreateEntry(mode=="traversal"?"../escape.js":"runtime/INDEX.js").Open())stream.WriteByte(1);
            }
            Reject(()=>store.Import(broken,true),mode);
            Require(File.ReadAllBytes(approved).SequenceEqual(original),"failed import preserves approved package: "+mode);
        }
        var summary=(Dictionary<string,object>)store.Refresh().Cast<Dictionary<string,object>>().First(item=>(string)item["id"]=="coast");
        string hash=(string)((Dictionary<string,object>)summary["bundle"])["hash"],cached=Path.Combine(store.CacheRoot,hash,"runtime","index.js");
        File.WriteAllText(cached,"tampered cache");store.Refresh();
        Require(File.ReadAllText(cached)!="tampered cache","cached files are revalidated and repaired");
        File.WriteAllText(approved+".sha256","wrong approval");store.Refresh();
        Require(store.Theme("coast")!=null,"invalid approval falls back to built-in");
        Console.WriteLine("PASS theme bundles: 3 built-ins, debug import/export guards, byte-preserving export, SDK/unknown-field/hash/traversal/collision rejection, failed update rollback and cache repair");
    }
}
