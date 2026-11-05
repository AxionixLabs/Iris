using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;

namespace DeskFlow.Native
{
    internal static class JsonUtil
    {
        internal static JavaScriptSerializer CreateSerializer()
        {
            JavaScriptSerializer serializer = new JavaScriptSerializer();
            serializer.MaxJsonLength = Int32.MaxValue;
            serializer.RecursionLimit = 128;
            return serializer;
        }

        internal static Dictionary<string, object> AsDictionary(object value)
        {
            Dictionary<string, object> dictionary = value as Dictionary<string, object>;
            return dictionary ?? new Dictionary<string, object>();
        }

        internal static string StringValue(object value, string fallback)
        {
            if (value == null) return fallback;
            return Convert.ToString(value) ?? fallback;
        }

        internal static int IntValue(object value, int fallback)
        {
            try { return Convert.ToInt32(value); }
            catch { return fallback; }
        }

        internal static double DoubleValue(object value, double fallback)
        {
            try { return Convert.ToDouble(value); }
            catch { return fallback; }
        }

        internal static bool BoolValue(object value, bool fallback)
        {
            try { return Convert.ToBoolean(value); }
            catch { return fallback; }
        }
    }

    internal sealed class ConfigStore
    {
        private readonly object gate = new object();
        private readonly JavaScriptSerializer serializer = JsonUtil.CreateSerializer();
        private readonly string userPath;
        private readonly Dictionary<string, object> defaults;

        internal ConfigStore(string defaultPath)
            : this(defaultPath, new WindowsPlatformPaths().UserDataDirectory)
        {
        }

        internal ConfigStore(string defaultPath, string userDirectory)
        {
            Directory.CreateDirectory(userDirectory);
            userPath = Path.Combine(userDirectory, "config.json");
            defaults = ReadDictionary(defaultPath);
            if (!File.Exists(userPath)) Write(defaults);
        }

        internal string UserDirectory
        {
            get { return Path.GetDirectoryName(userPath); }
        }

        internal Dictionary<string, object> Get()
        {
            lock (gate)
            {
                Dictionary<string, object> merged = new Dictionary<string, object>(defaults);
                foreach (KeyValuePair<string, object> pair in ReadDictionary(userPath))
                    merged[pair.Key] = pair.Value;
                return merged;
            }
        }

        internal Dictionary<string, object> Update(Dictionary<string, object> patch)
        {
            lock (gate)
            {
                Dictionary<string, object> next = Get();
                foreach (KeyValuePair<string, object> pair in patch)
                    next[pair.Key] = pair.Value;
                Write(next);
                return next;
            }
        }

        internal void RemoveKeys(params string[] keys)
        {
            if (keys == null || keys.Length == 0) return;
            lock (gate)
            {
                Dictionary<string, object> next = Get();
                bool changed = false;
                foreach (string key in keys)
                    if (!String.IsNullOrWhiteSpace(key)) changed |= next.Remove(key);
                if (changed) Write(next);
            }
        }

        private Dictionary<string, object> ReadDictionary(string path)
        {
            try
            {
                if (!File.Exists(path)) return new Dictionary<string, object>();
                return serializer.Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
            }
            catch
            {
                return new Dictionary<string, object>();
            }
        }

        private void Write(Dictionary<string, object> value)
        {
            File.WriteAllText(userPath, serializer.Serialize(value));
        }
    }
}
