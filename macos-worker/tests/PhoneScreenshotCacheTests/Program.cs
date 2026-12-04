using System.Collections;
using System.Reflection;
using System.Text.Json;

// Exercise the actual shared production implementation and its real serializer.
var type = Assembly.Load("DeskFlowWorker").GetType("DeskFlow.Native.PhoneScreenshotCache")!;
var root = Path.Combine(Path.GetTempPath(), "deskflow-cache-test-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
object Open(string path) => Activator.CreateInstance(type, BindingFlags.Instance | BindingFlags.NonPublic, null, new object[] { path }, null)!;
object? Call(object cache, string name, params object[] args) => type.GetMethod(name, BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(cache, args);
Dictionary<string, object> Row(object? value) => (Dictionary<string, object>)value!;
List<Dictionary<string, object>> Rows(object? value) => ((IEnumerable)value!).Cast<object>().Select(Row).ToList();
void Check(bool ok, string message) { if (!ok) throw new Exception(message); Console.WriteLine("PASS " + message); }
var png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6XyIAAAAASUVORK5CYII=";
string Import(object cache, string device) => (string)Row(Call(cache, "Import", png, device))["history_id"];
string Stage(object cache, string id) => (string)Row(Row(Call(cache, "Stage", id, png, "shot.png"))["item"])["path"];
string Begin(object cache, string job, params string[] paths) => (string)Call(cache, "Begin", job, paths.Select((path,i) => new KeyValuePair<string,string>(path,"image" + i + ".png")).ToArray(), "http://127.0.0.1:8011/submissions")!;
Dictionary<string,object> Receipt(bool second = true) => new() {
    ["ok"] = true, ["status"] = "analyzed", ["outcome"] = new Dictionary<string,object> {
        ["action"] = "create_bug", ["bugId"] = 123, ["attachments"] = new object[] {
            new Dictionary<string,object> { ["fileName"]="image0.png", ["attached"]=true },
            new Dictionary<string,object> { ["fileName"]="image1.png", ["attached"]=second }
        }
    }
};
try {
    var cache = Open(root);
    var ios = Import(cache, "ios:test"); var android = Import(cache, "android:test"); var unselected = Import(cache, "ios:test");
    Call(cache,"Edit",ios,new object[] {new Dictionary<string,object>{{"type","text"},{"text","中文 evidence"}}}, new Dictionary<string,object>{{"x",0},{"y",0},{"w",1},{"h",1}});
    Call(cache,"Select","ios:test",new[] {ios});
    Check(Rows(Call(cache,"History","ios:test")).Count == 2 && Rows(Call(cache,"History","android:test")).Count == 1,"device isolated histories");
    Check((bool)Row(Call(cache,"Get",ios))["selected"] && ((IEnumerable)Row(Call(cache,"Get",ios))["annotations"]).Cast<object>().Count() == 1,"edits and selection survive history reads");
    var a = Stage(cache,ios); var b = Stage(cache,android);
    Check(a == Stage(cache,ios),"identical staged edits reused");
    Check(Begin(cache,"job",a,b) == "","register original task before upload");
    Check((bool)Row(Call(cache,"Delete",ios))["ok"] &&
        Rows(Call(cache,"History","ios:test")).All(item => !Equals(item["id"],ios)) &&
        !File.Exists(Path.Combine(root,"TemporaryPhoneScreenshots",ios+".png")) && File.Exists(a),
        "delete removes history and its original immediately, keeping only the task's staged copy");
    var duplicates = new System.Collections.Concurrent.ConcurrentBag<string>();
    Parallel.For(0,20,i => duplicates.Add(Begin(cache,"retry"+i,a)));
    Check(duplicates.All(id=>id=="job") && Rows(Call(cache,"Pending")).Count==1,"concurrent/reduced selections reuse original task");
    Call(cache,"Observe","job",new Dictionary<string,object>{{"ok",true},{"status","analyzed"}});
    Check(File.Exists(a),"HTTP success alone never deletes evidence");
    Call(cache,"Observe","job",Receipt(false));
    Check(File.Exists(a)&&File.Exists(b),"partial attachment failure keeps the entire batch");
    var failed = Receipt(); failed["ok"]=false; Call(cache,"Observe","job",failed);
    Check(File.Exists(a),"failed response with receipts does not clean");
    var noBug = Receipt(); Row(noBug["outcome"])["bugId"]=0; Call(cache,"Observe","job",noBug);
    Check(File.Exists(a),"invalid ticket ID does not clean");
    var unknown = Receipt(); unknown.Remove("ok"); Call(cache,"Observe","job",unknown);
    Check(File.Exists(a),"missing success confirmation never cleans");
    var wrongJob = Receipt(); wrongJob["submissionId"]="another-job"; Call(cache,"Observe","job",wrongJob);
    Check(File.Exists(a),"another task's receipts cannot clean evidence");
    var wrongName = Receipt(); Row(((object[])Row(wrongName["outcome"])["attachments"])[1])["fileName"]="unexpected.png";
    Call(cache,"Observe","job",wrongName); Check(File.Exists(a)&&File.Exists(b),"attachment names must match every submitted file");
    var orphan = Path.Combine(root,"TemporaryPhoneScreenshots","orphan.png"); File.WriteAllText(orphan,"orphan");
    cache = Open(root); // Abrupt restart without Collect.
    Check(Rows(Call(cache,"History","ios:test")).Count==1 && !File.Exists(orphan),"startup reclaims unreferenced evidence and orphan files");
    Check(File.Exists(a)&&File.Exists(b)&&!(bool)Row(Call(cache,"Get",ios))["ok"],"restart preserves task attachments and history deletion");
    var remaining = Import(cache,"ios:test");
    Call(cache,"Observe","job",Receipt());
    Check(!File.Exists(a)&&!File.Exists(b)&&Rows(Call(cache,"Pending")).Count==0,"complete ticket and attachment receipts clean staged copies");
    Check(Rows(Call(cache,"History","ios:test")).Any(item => Equals(item["id"],remaining)) &&
        Rows(Call(cache,"History","android:test")).Single()["id"].Equals(android),"history remains separate from task completion");
    Call(cache,"Collect"); Check(Rows(Call(cache,"History","ios:test")).Count==2,"normal exit preserves screenshot history");
    var invalidRoot=Path.Combine(root,"corrupt"); var invalidDir=Path.Combine(invalidRoot,"TemporaryPhoneScreenshots"); Directory.CreateDirectory(invalidDir);
    var evidence=Path.Combine(invalidDir,"evidence.png"); File.WriteAllText(evidence,"evidence");
    File.WriteAllText(Path.Combine(invalidDir,"pending-evidence.json"),"{}"); var corrupt=Open(invalidRoot); Call(corrupt,"Collect");
    Check(File.Exists(evidence),"invalid manifest fails closed without deleting evidence");
    var nestedRoot=Path.Combine(root,"nested-corrupt"); var nested=Open(nestedRoot); var nestedId=Import(nested,"ios:test");
    var nestedFile=Stage(nested,nestedId); Begin(nested,"pending",nestedFile);
    var nestedManifest=Path.Combine(nestedRoot,"TemporaryPhoneScreenshots","pending-evidence.json");
    var node=System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(nestedManifest))!;
    node["jobs"]![0]!["files"]![0]!["source"]="phone-unknown"; File.WriteAllText(nestedManifest,node.ToJsonString());
    Open(nestedRoot); Check(File.Exists(nestedFile),"broken nested pending references fail closed");
    // Exercise the production HTTP submission path against an isolated local service.
    // No credentials or production ZenTao requests are used here.
    var httpCache = Open(Path.Combine(root,"http"));
    type.GetField("Current", BindingFlags.Static | BindingFlags.NonPublic)!.SetValue(null,httpCache);
    var httpId = Import(httpCache,"ios:http"); var httpFile = Stage(httpCache,httpId);
    using var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback,0);
    listener.Start();
    var endpoint = "http://127.0.0.1:" + ((System.Net.IPEndPoint)listener.LocalEndpoint).Port + "/submissions";
    var methods = new List<string>();
    var server = Task.Run(async () => {
        for (var i=0;i<3;i++) {
            using var client = await listener.AcceptTcpClientAsync();
            using var stream = client.GetStream();
            var header = new List<byte>();
            while (true) {
                int ch=stream.ReadByte(); if(ch<0) throw new IOException("Incomplete HTTP header");
                header.Add((byte)ch);
                if(header.Count>=4 && System.Text.Encoding.ASCII.GetString(header.TakeLast(4).ToArray())=="\r\n\r\n") break;
            }
            var lines=System.Text.Encoding.ASCII.GetString(header.ToArray()).Split("\r\n");
            methods.Add(lines[0].Split(' ')[0]);
            var length=lines.FirstOrDefault(line=>line.StartsWith("Content-Length:",StringComparison.OrdinalIgnoreCase));
            if(length!=null) {
                var bytes=new byte[int.Parse(length.Split(':')[1])];
                await stream.ReadExactlyAsync(bytes);
            }
            var payload = i==0 ? "{\"ok\":true,\"status\":\"queued\"}" :
                JsonSerializer.Serialize(new {ok=true,status="analyzed",outcome=new {action="create_bug",bugId=42,
                    attachments=new[] {new {fileName="shot.png",attached=i==2}}}});
            var body=System.Text.Encoding.UTF8.GetBytes(payload);
            var reply=System.Text.Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: "+body.Length+"\r\n\r\n");
            await stream.WriteAsync(reply); await stream.WriteAsync(body);
        }
    });
    var monitorType=type.Assembly.GetType("DeskFlow.Native.PhoneMonitorService")!;
    var service=Activator.CreateInstance(monitorType, BindingFlags.Instance|BindingFlags.NonPublic,null,
        new object[]{new Func<string>(()=>""),new Func<string>(()=>""),new Func<string>(()=>""),root,new Action<System.Diagnostics.Process>(_=>{}),endpoint},null)!;
    var attachmentType=monitorType.GetNestedType("SubmissionAttachment",BindingFlags.NonPublic)!;
    var attachment=Activator.CreateInstance(attachmentType,true)!;
    foreach(var pair in new Dictionary<string,string>{{"Path",httpFile},{"FileName","shot.png"},{"Category","image"},{"Role","defect_screenshot"},{"ContentType","image/png"}})
        attachmentType.GetField(pair.Key,BindingFlags.Instance|BindingFlags.NonPublic)!.SetValue(attachment,pair.Value);
    var attachments=Array.CreateInstance(attachmentType,1); attachments.SetValue(attachment,0);
    var post=monitorType.GetMethod("PostSubmission",BindingFlags.Instance|BindingFlags.NonPublic)!;
    Dictionary<string,object> Post(string id) => Row(post.Invoke(service,new object[]{attachments,id,"manual","","test-token","cache-test",true,""}));
    var queued=Post("http-job");
    Check((bool)queued["ok"] && File.Exists(httpFile),"real multipart POST registers and retains queued evidence");
    var partial=Post("http-retry");
    Check((string)partial["submission_id"]=="http-job" && File.Exists(httpFile),"real retry queries original job and preserves partial upload evidence");
    var completed=Post("http-retry-again");
    await server.WaitAsync(TimeSpan.FromSeconds(10));
    Check(methods.SequenceEqual(new[]{"POST","GET","GET"}),"HTTP retries never create a second ticket");
    Check((bool)completed["ok"] && !File.Exists(httpFile) && Rows(Call(httpCache,"History","ios:http")).Count==1,
        "production HTTP response normalization cleans only on complete receipts");
    type.GetField("Current",BindingFlags.Static|BindingFlags.NonPublic)!.SetValue(null,null);
    Console.WriteLine("All screenshot cache checks passed.");
} finally { Directory.Delete(root,true); }
