using System;
using System.Collections.Generic;
using System.IO;

namespace DeskFlow.Native
{
    internal static class ZentaoConfigSmoke
    {
        private static int Main()
        {
            string directory = Path.Combine(Path.GetTempPath(), "DeskFlow.ZentaoConfigSmoke." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(directory);
            try
            {
                ZentaoConfigService service = new ZentaoConfigService(directory);
                Dictionary<string, object> missing = service.Save("", "tester", "secret-value");
                Assert(!JsonUtil.BoolValue(missing["ok"], true), "required fields must be rejected");

                Dictionary<string, object> saved = service.Save("https://zentao.example.com/", "tester", "secret-value");
                Assert(JsonUtil.BoolValue(saved["ok"], false), "valid configuration must be saved");

                string raw = File.ReadAllText(Path.Combine(directory, "zentao_config.json"));
                Assert(!raw.Contains("secret-value"), "password must not be stored as plaintext");
                Assert(raw.Contains("password_protected"), "encrypted password field must be present");

                Dictionary<string, object> loaded = service.Get();
                Assert(JsonUtil.BoolValue(loaded["ok"], false), "saved configuration must be readable");
                Assert(JsonUtil.StringValue(loaded["address"], "") == "https://zentao.example.com", "address must be normalized");
                Assert(JsonUtil.StringValue(loaded["username"], "") == "tester", "username must round-trip");
                Assert(JsonUtil.StringValue(loaded["password"], "") == "secret-value", "password must decrypt for the current user");
                Console.WriteLine("ZentaoConfigSmoke: PASS");
                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine("ZentaoConfigSmoke: FAIL - " + exception.Message);
                return 1;
            }
            finally
            {
                try { Directory.Delete(directory, true); }
                catch { }
            }
        }

        private static void Assert(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }
    }
}
