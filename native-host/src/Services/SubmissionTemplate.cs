using System;
using System.Net.Http;
using System.Text;

namespace Iris.Native
{
    internal static class SubmissionTemplate
    {
        // 仅传本地模板的名称。服务端负责按原名查找，客户端不查询目录或绑定远端 ID。
        internal static void AddSelection(MultipartFormDataContent form, string templateName,
            string previousSubmissionId = "")
        {
            if (!String.IsNullOrWhiteSpace(previousSubmissionId))
            {
                form.Add(new StringContent(previousSubmissionId, Encoding.UTF8), "previousSubmissionId");
                return;
            }
            if (String.IsNullOrWhiteSpace(templateName)) return;
            if (templateName.Length > 80 || templateName.IndexOfAny(new[] { '\r', '\n', '\0' }) >= 0)
                throw new ArgumentException("提示词模板名称无效");
            form.Add(new StringContent(templateName, Encoding.UTF8), "templateName");
        }
    }
}
