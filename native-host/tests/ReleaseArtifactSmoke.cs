using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Reflection;
using System.Runtime.Serialization;

namespace DeskFlow.Native
{
    internal static class ReleaseArtifactSmoke
    {
        private sealed class TestPaths : IPlatformPaths
        {
            internal string Root;
            public string UserDataDirectory { get { return Path.Combine(Root,"user"); } }
            public string LocalDataDirectory { get { return Path.Combine(Root,"local"); } }
            public string DeviceToolsDirectory { get { return Path.Combine(Root,"devices"); } }
            public string DefaultScreenshotDirectory { get { return Path.Combine(Root,"screenshots"); } }
            public string WebViewDataDirectory { get { return Path.Combine(Root,"webview"); } }
            public string PackagedApplicationDirectory { get { return Root; } }
            public string ApplicationInstallDirectory { get { return Root; } }
            public string UpdateCacheDirectory { get { return Root; } }
            public string StableLauncherPath { get { return ""; } }
            public string ExecutablePath { get { return ""; } }
            public IEnumerable<string> LauncherRoots { get { return new string[0]; } }
            public string DownloadsDirectory { get { return Path.Combine(Root,"downloads"); } }
            public string DesktopDirectory { get { return Root; } }
        }

        private sealed class Fixture : IDisposable
        {
            internal readonly byte[] Bytes = Encoding.UTF8.GetBytes(new string('x', 65536));
            internal readonly HttpListener Listener = new HttpListener();
            internal readonly ManualResetEvent SlowStarted = new ManualResetEvent(false);
            internal readonly ManualResetEvent ReleaseSlow = new ManualResetEvent(false);
            internal string Address;
            internal int Downloads;
            internal int InvalidRequests;
            internal string ExpectedToken = "smoke-token";
            internal string LastQuery = "";
            internal Fixture()
            {
                TcpListener port = new TcpListener(IPAddress.Loopback, 0);
                port.Start(); int number = ((IPEndPoint)port.LocalEndpoint).Port; port.Stop();
                Address = "http://127.0.0.1:" + number;
                Listener.Prefixes.Add(Address + "/"); Listener.Start();
                Thread thread = new Thread(delegate() {
                    while (Listener.IsListening)
                    {
                        try { HttpListenerContext context = Listener.GetContext(); ThreadPool.QueueUserWorkItem(delegate { Respond(context); }); }
                        catch { break; }
                    }
                });
                thread.IsBackground = true; thread.Start();
            }
            internal Dictionary<string,object> Artifact(string id)
            {
                return new Dictionary<string,object> {
                    {"id",id},{"project","neewer-home"},{"channel",id=="rel_ipa"?"ios-test":"android"},
                    {"fileName",id=="rel_ipa"?"同名测试包.ipa":"同名测试包.apk"},{"version","1.2.3"},
                    {"size",Bytes.Length+(id=="rel_short"?1:0)},
                    {"sha256",id=="rel_bad_hash"?new string('0',64):Hash(Bytes)}
                };
            }
            private void Respond(HttpListenerContext context)
            {
                try
                {
                    if (context.Request.HttpMethod!="GET" || context.Request.HasEntityBody || context.Request.Headers["Authorization"]!="Bearer "+ExpectedToken)
                        Interlocked.Increment(ref InvalidRequests);
                    string path=context.Request.Url.AbsolutePath;
                    LastQuery=context.Request.Url.Query;
                    byte[] body;
                    if(path.EndsWith("/download"))
                    {
                        Interlocked.Increment(ref Downloads);
                        body=Bytes;
                        if(path.Contains("rel_slow"))
                        {
                            context.Response.ContentLength64=Bytes.Length;
                            context.Response.OutputStream.Write(Bytes,0,1024);
                            context.Response.OutputStream.Flush();
                            SlowStarted.Set(); ReleaseSlow.WaitOne(5000);
                            context.Response.OutputStream.Write(Bytes,1024,Bytes.Length-1024);
                            return;
                        }
                    }
                    else if(path.EndsWith("rel_forbidden")) {context.Response.StatusCode=403;body=new byte[0];}
                    else if(path.EndsWith("rel_missing")) {context.Response.StatusCode=404;body=new byte[0];}
                    else if(path.EndsWith("rel_invalid")) body=Encoding.UTF8.GetBytes("{");
                    else if(path.EndsWith("rel_no_id")) body=Encoding.UTF8.GetBytes("{}");
                    else
                    {
                        object value=path.EndsWith("/latest")?Artifact("rel_ok"):
                            path.EndsWith("/releases")?(object)new[]{Artifact("rel_ok"),Artifact("rel_older")}:
                            Artifact(path.Substring(path.LastIndexOf('/')+1));
                        body=Encoding.UTF8.GetBytes(JsonUtil.CreateSerializer().Serialize(value));
                    }
                    context.Response.ContentLength64=body.Length;
                    context.Response.OutputStream.Write(body,0,body.Length);
                }
                catch { }
                finally {try {context.Response.Close();} catch {}}
            }
            public void Dispose(){ReleaseSlow.Set();Listener.Close();}
        }

        private static int checks;
        private static void Check(bool condition,string message){if(!condition)throw new Exception(message);checks++;}
        private static bool Ok(Dictionary<string,object> value){object result;return value.TryGetValue("ok",out result)&&JsonUtil.BoolValue(result,false);}
        private static Dictionary<string,object> Wait(ReleaseArtifactService service)
        {
            Stopwatch timer=Stopwatch.StartNew();
            while(timer.ElapsedMilliseconds<10000)
            {
                Dictionary<string,object> state=service.GetDownloadState();
                if((string)state["status"]=="success"||(string)state["status"]=="error")return state;
                Thread.Sleep(15);
            }
            throw new Exception("Timed out waiting for artifact task");
        }
        private static string Hash(byte[] bytes){using(SHA256 sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();}
        private static void CheckTokenSettings(TestPaths paths, Fixture fixture, Func<string,string,Dictionary<string,object>> installer)
        {
            TestPaths isolated = new TestPaths {Root=Path.Combine(paths.Root,"token-settings")};
            string secret="private-release-token-fixture";
            using(ReleaseArtifactService service=new ReleaseArtifactService(isolated,installer,fixture.Address,""))
            {
                Check(!(bool)service.GetTokenSettings()["configured"],"Token should initially be unconfigured");
                // Exercise actual RPC guards without starting unrelated windows and device services.
                ApiRouter router=(ApiRouter)FormatterServices.GetUninitializedObject(typeof(ApiRouter));
                typeof(ApiRouter).GetField("releases",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(router,service);
                Check(!Ok((Dictionary<string,object>)router.Invoke("get_release_token_settings",null)),"Non-debug token settings read accepted");
                Check(!Ok((Dictionary<string,object>)router.Invoke("save_release_token",new object[]{secret})),"Non-debug token settings write accepted");
                typeof(ApiRouter).GetField("sessionDebugMode",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(router,true);
                Dictionary<string,object> saved=(Dictionary<string,object>)router.Invoke("save_release_token",new object[]{secret});
                Check(Ok(saved)&&(bool)saved["configured"]&&(string)saved["source"]=="saved","Debug mode token save failed");
                Check(!JsonUtil.CreateSerializer().Serialize(saved).Contains(secret)&&!JsonUtil.CreateSerializer().Serialize(service.GetTokenSettings()).Contains(secret),"Settings RPC exposed raw token");
                string stored=Path.Combine(isolated.UserDataDirectory,"release_token.dat");
                Check(File.Exists(stored)&&!Encoding.UTF8.GetString(File.ReadAllBytes(stored)).Contains(secret),"Token file should be encrypted");
                fixture.ExpectedToken=secret;
                Check(Ok(service.GetLatest("neewer-home","android")),"Saved token should apply immediately");
                Check(!Ok(service.SaveToken("invalid\r\nheader")),"Multiline token accepted");
                Check(Ok(service.GetLatest("neewer-home","android")),"Rejected input altered active token");
                typeof(ApiRouter).GetField("sessionDebugMode",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(router,false);
                Check(!Ok((Dictionary<string,object>)router.Invoke("save_release_token",new object[]{""})),"Debug disable should block later writes");
                Check(Ok(service.GetLatest("neewer-home","android")),"Disabling debug should retain token for package requests");
                NativeLog.Event("release-token-redaction",new Dictionary<string,object>{{"args",LogRedactor.RpcArguments("save_release_token",new object[]{secret})}});
                Check(!File.ReadAllText(Path.Combine(paths.LocalDataDirectory,"native.log")).Contains(secret),"Save RPC token leaked to logs");
            }
            using(ReleaseArtifactService restored=new ReleaseArtifactService(isolated,installer,fixture.Address,"environment-fallback"))
            {
                Check(Ok(restored.GetLatest("neewer-home","android")),"Saved token did not restore on service restart");
                Check(Ok(restored.SaveToken("replacement-token")),"Existing encrypted token could not be replaced");
                fixture.ExpectedToken="replacement-token";
                Check(Ok(restored.GetLatest("neewer-home","android")),"Token replacement did not apply");
                Check(Ok(restored.SaveToken(""))&&(string)restored.GetTokenSettings()["source"]=="environment","Clearing token must restore environment fallback");
                fixture.ExpectedToken="environment-fallback";
                Check(Ok(restored.GetLatest("neewer-home","android")),"Environment fallback not used after clear");
            }
            Directory.CreateDirectory(isolated.UserDataDirectory);
            File.WriteAllText(Path.Combine(isolated.UserDataDirectory,"release_token.dat"),"invalid encrypted data");
            using(ReleaseArtifactService corrupt=new ReleaseArtifactService(isolated,installer,fixture.Address,""))
            {
                Check(!Ok(corrupt.GetTokenSettings()),"Corrupt token storage must report error");
                Check(Ok(corrupt.SaveToken(secret)),"Corrupt token storage must allow replacement");
                fixture.ExpectedToken=secret;
                Check(Ok(corrupt.GetLatest("neewer-home","android")),"Recovered token is not usable");
            }
            fixture.ExpectedToken="smoke-token";
        }
        private static int Main()
        {
            TestPaths paths=new TestPaths {Root=Path.Combine(Path.GetTempPath(),"DeskFlow.ReleaseSmoke."+Guid.NewGuid().ToString("N"))};
            Directory.CreateDirectory(paths.Root); NativeLog.Configure(paths.LocalDataDirectory);
            try
            {
                using(Fixture fixture=new Fixture())
                {
                    int installs=0; bool failInstall=false;
                    Func<string,string,Dictionary<string,object>> installer=delegate(string serial,string file) {
                        Check(serial=="test-device"&&File.Exists(file),"Install target and cached APK must be correct");
                        Interlocked.Increment(ref installs);
                        return new Dictionary<string,object>{{"ok",!failInstall},{"message",failInstall?"设备已断开":"安装成功"}};
                    };
                    using(ReleaseArtifactService service=new ReleaseArtifactService(paths,installer,fixture.Address,"smoke-token"))
                    {
                        Check(Ok(service.GetLatest("neewer-home","android")),"Latest metadata failed");
                        Check(fixture.LastQuery.Contains("project=neewer-home")&&fixture.LastQuery.Contains("channel=android"),"Latest filters missing");
                        Check(Ok(service.GetHistory("neewer-home","android",999)),"History failed");
                        Check(fixture.LastQuery.Contains("limit=150"),"History limit must be capped at 150");
                        Check(!Ok(service.GetLatest("invalid","android")),"Unknown project accepted");
                        Check(!Ok(service.GetDetail("../escape")),"Unsafe artifact ID accepted");
                        Check(!Ok(service.GetDetail("rel_no_id")),"Invalid metadata accepted");
                        Check(!Ok(service.GetDetail("rel_invalid")),"Invalid JSON accepted");
                        Check(((string)service.GetDetail("rel_forbidden")["message"]).Contains("权限"),"403 must explain access failure");
                        Check(((string)service.GetDetail("rel_missing")["message"]).Contains("移除"),"404 must explain missing artifact");
                        Check(Ok(service.StartDownload("rel_ok")),"Download did not start");
                        Dictionary<string,object> done=Wait(service);
                        Check(Ok(done)&&File.Exists((string)done["path"]),"Downloaded artifact missing");
                        Check(Hash(File.ReadAllBytes((string)done["path"]))==Hash(fixture.Bytes),"Downloaded bytes differ");
                        int downloadCount=fixture.Downloads;
                        Check(Ok(service.StartInstall("rel_ok","test-device")),"Install did not start");
                        Check(Ok(Wait(service))&&installs==1&&fixture.Downloads==downloadCount,"Install should reuse verified download");
                        string cached=Path.Combine(paths.LocalDataDirectory,"ReleasePackages","rel_ok","同名测试包.apk");
                        File.WriteAllText(cached,"corrupted");
                        service.StartDownload("rel_ok");Check(Ok(Wait(service))&&fixture.Downloads==downloadCount+1,"Corrupt cache must be downloaded again");
                        service.StartDownload("rel_older");done=Wait(service);
                        Check(Ok(done)&&((string)done["path"]).Contains("rel_older"),"Same-name versions must have separate paths");
                        foreach(string id in new[]{"rel_bad_hash","rel_short"})
                        {service.StartInstall(id,"test-device");Check(!Ok(Wait(service))&&installs==1,"Invalid package reached installer: "+id);}
                        service.StartInstall("rel_ipa","test-device");Check(!Ok(Wait(service))&&installs==1,"IPA must not reach Android installer");
                        Check(!Ok(service.StartInstall("rel_ok","")),"Missing device accepted");
                        failInstall=true;service.StartInstall("rel_ok","test-device");done=Wait(service);
                        Check(!Ok(done)&&(string)done["message"]=="设备已断开","Install error must reach UI");
                        service.StartDownload("rel_slow");Check(fixture.SlowStarted.WaitOne(5000),"Slow download did not start");
                        Check(!Ok(service.SaveToken("replacement")),"Token save must not alter credentials during an active task");
                        Check(!Ok(service.StartDownload("rel_ok")),"Concurrent download accepted");
                        service.Dispose();Check(!Ok(Wait(service)),"Dispose should cancel running download");
                        fixture.ReleaseSlow.Set();
                        Check(fixture.InvalidRequests==0,"All release endpoints require GET without body and Bearer auth");
                    }
                    using(ReleaseArtifactService missing=new ReleaseArtifactService(paths,installer,fixture.Address,""))
                    {Check(!Ok(missing.GetLatest("neewer-home","android"))&&!Ok(missing.StartDownload("rel_ok")),"Missing token must fail clearly");}
                    CheckTokenSettings(paths,fixture,installer);
                    Check(fixture.InvalidRequests==0,"Token settings did not use the expected Authorization header");
                }
                Console.WriteLine("Release artifact smoke passed: "+checks+" checks; no real device or online API used.");
                return 0;
            }
            catch(Exception error){Console.Error.WriteLine(error);return 1;}
            finally {try {Directory.Delete(paths.Root,true);}catch {}}
        }
    }
}
