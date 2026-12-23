using System;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace Iris.Native
{
    internal static class DeviceAssetService
    {
        private static readonly Uri Endpoint = new Uri(new Uri(PhoneMonitorService.OnlineSubmissionEndpoint), "/device-assets/");

        internal static Map Execute(ConfigStore config, AndroidDeviceService devices, ZentaoConfigService zentao,
            string serial, long revision, Map input)
        {
            object enabled;
            if (!config.Get().TryGetValue("device_assets_enabled", out enabled) || !JsonUtil.BoolValue(enabled, false))
                return Error("设备资产管理未开启");
            string account = zentao.ClientAccount();
            if (String.IsNullOrWhiteSpace(account)) return Error("请先在提单配置中保存禅道账号");
            if (revision <= 0 || devices.CurrentDeviceSnapshot.ConnectionRevisionOf(serial) != revision)
                return Error("设备已断开，请重新连接");
            Func<string,string> field = key => input.ContainsKey(key) ? JsonUtil.StringValue(input[key], "").Trim() : "";
            string action = field("action");
            string imei = field("imei");
            if (action != "return" && !Regex.IsMatch(imei, @"^(?!0+$)[0-9]{14,16}$")) return Error("IMEI 应为 14 至 16 位数字");
            switch (action)
            {
                case "lookup":
                    return Send(account, "lookup?imei=" + imei, null);
                case "report":
                    if (!Regex.IsMatch(field("serial"), @"^[a-zA-Z0-9._:-]{4,64}$")) return Error("手机序列号无效");
                    var body = new Map { { "serial", field("serial") }, { "imei", imei } };
                    foreach (string key in new[] { "brand", "model", "osVersion", "internalUse" })
                        if (field(key) != "") body[key] = field(key);
                    return Send(account, "report", body);
                case "return":
                    int version;
                    if (!Regex.IsMatch(field("id"), @"^[a-zA-Z0-9_-]+$") || !Int32.TryParse(field("version"), out version) || version < 1)
                        return Error("缺少有效的资产编号或版本，请重新查询");
                    return Send(account, field("id") + "/return", new Map { { "version", version } });
                default: return Error("不支持的资产操作");
            }
        }

        private static Map Send(string account, string path, Map body)
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(new Uri(Endpoint, path));
                request.AllowAutoRedirect = false;
                request.Timeout = request.ReadWriteTimeout = 10000;
                request.Headers["X-Client-Account"] = account;
                if (body != null)
                {
                    request.Method = "POST";
                    request.ContentType = "application/json";
                    byte[] bytes = Encoding.UTF8.GetBytes(JsonUtil.CreateSerializer().Serialize(body));
                    request.ContentLength = bytes.Length;
                    using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                }
                HttpWebResponse response;
                try { response = (HttpWebResponse)request.GetResponse(); }
                catch (WebException ex)
                {
                    response = ex.Response as HttpWebResponse;
                    if (response == null) throw;
                }
                using (response)
                using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                {
                    int status = (int)response.StatusCode;
                    var data = JsonUtil.AsDictionary(JsonUtil.CreateSerializer().DeserializeObject(reader.ReadToEnd()));
                    string error = data.ContainsKey("error") ? JsonUtil.StringValue(data["error"], "").Trim() : "";
                    // 部分服务将查无资产作为业务错误返回。只有明确的 IMEI 未命中才等同于空结果。
                    if (path.StartsWith("lookup?imei=", StringComparison.Ordinal) &&
                        (status == 200 || status == 400 || status == 404 || status == 422) &&
                        !data.ContainsKey("matches") && !data.ContainsKey("count") &&
                        Regex.IsMatch(error, @"^未找到该\s*IMEI\s*对应的资产[。.]?$", RegexOptions.IgnoreCase))
                        data = new Map { { "count", 0 }, { "matches", new object[0] } };
                    else if (status != (path == "report" ? 201 : 200) || error.Length > 0)
                        return Error(error.Length > 0 ? error : "资产服务请求失败", status);
                    return new Map { { "ok", true }, { "data", data } };
                }
            }
            catch (WebException) { return Error("无法连接资产服务，请检查内网连接后重新查询"); }
            catch (Exception) { return Error("资产服务响应异常，请重新查询"); }
        }

        private static Map Error(string message, int status = 0)
        {
            return new Map { { "ok", false }, { "message", message }, { "status", status } };
        }
    }
}
