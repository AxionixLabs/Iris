using DeskFlow.Native;
using System.Collections;

var root = Path.Combine(OperatingSystem.IsMacOS() ? "/private/tmp" : Path.GetTempPath(), "deskflow-task-tests-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
int checks=0;
void Check(bool value,string reason) { if(!value) throw new Exception(reason); checks++; }
string Make(string name) { var path=Path.Combine(root,"DeviceTools",name); Directory.CreateDirectory(Path.GetDirectoryName(path)!); File.WriteAllText(path,"evidence"); return path; }
KeyValuePair<string,string>[] Files(params string[] paths) => paths.Select(p=>new KeyValuePair<string,string>(p,Path.GetFileName(p))).ToArray();
Dictionary<string,object> Receipt(string id, params string[] names) => new() {
 ["ok"]=true,["submissionId"]=id,["status"]="analyzed",["outcome"]=new Dictionary<string,object>{
 ["action"]="create_bug",["bugId"]=123,["attachments"]=names.Select(n=>new Dictionary<string,object>{{"fileName",n},{"attached",true}}).ToArray() }};
SubmissionTaskStore? store=null;
try
{
 var a=Make("device-A/log.txt"); var b=Make("device-B/log.txt"); var video=Make("device-A/video.mp4"); var unknown=Make("unknown.txt");
 store=new SubmissionTaskStore(root);
 store.RegisterEvidence(new[]{a,b,video});
 Check(store.IsProtected(Path.GetDirectoryName(a)!),"directory protects pending capture");
 Check(!store.CanDelete(a),"unsubmitted evidence cannot be deleted");
 Check(store.Begin("task-A","http://127.0.0.1:8011/submissions","A:anchor:42",Files(a,video))=="","initial task registered");
 Check(store.Begin("task-B","http://127.0.0.1:8011/submissions","B:anchor:42",Files(b))=="","devices with matching timestamps remain distinct");
 store.ReleaseEvidence(new[]{a,video});
 Check(store.IsProtected(a)&&store.IsProtected(video),"explicit discard cannot unpin unfinished task");
 Check(store.Begin("duplicate","http://127.0.0.1:8011/submissions","A:anchor:42",Files(a))=="task-A","unknown upload reuses original ID");
 Check(store.BeginConfirmation("task-A","http://127.0.0.1:8011/submissions","create_bug",1,"request-1"),"first confirmation durably allowed");
 Check(!store.BeginConfirmation("task-A","http://127.0.0.1:8011/submissions","create_bug",1,"request-2"),"new request ID cannot duplicate unknown creation");
 using(var second=new SubmissionTaskStore(root)) Check(!(bool)second.Overview()["ok"],"second writer fails closed");
 store.Dispose(); store=new SubmissionTaskStore(root);
 Check(((IEnumerable)store.Pending(Array.Empty<object>())).Cast<object>().Count()==2,"both tasks restored");
 Check(!store.BeginConfirmation("task-A","http://127.0.0.1:8011/submissions","create_bug",2,"request-3"),"restart and changed revision cannot duplicate creation");
 store.Observe("task-A",Receipt("wrong",Path.GetFileName(a),Path.GetFileName(video)));
 Check(!store.CanDelete(a),"mismatched response cannot release");
 store.Observe("task-A",Receipt("task-A",Path.GetFileName(a)));
 Check(!store.CanDelete(a)&&!store.CanDelete(video),"partial attachment receipt preserves every file");
 store.Overview(true);
 Check(File.Exists(a)&&File.Exists(video)&&File.Exists(b)&&File.Exists(unknown),"cleanup preserves unfinished tasks and unknown files");
 store.Observe("task-A",Receipt("task-A",Path.GetFileName(a),Path.GetFileName(video)));
 Check(store.CanDelete(a)&&store.CanDelete(video),"complete confirmed receipts release task files");
 Check(!store.CanDelete(b),"completion does not release other device");
 Check(store.Begin("again","http://127.0.0.1:8011/submissions","A:anchor:42",Files(a))=="task-A","completed source does not create duplicate task");
 var outside=Path.Combine(root,"..","outside-"+Guid.NewGuid().ToString("N")); File.WriteAllText(outside,"keep");
 try {
  store.ReleaseEvidence(new[]{outside}); Check(!store.CanDelete(outside),"external originals never cleanable");
  if(!OperatingSystem.IsWindows()) { var link=Path.Combine(root,"DeviceTools","linked.txt"); File.CreateSymbolicLink(link,outside); store.ReleaseEvidence(new[]{link}); Check(!store.CanDelete(link),"symlink cannot be cleaned"); }
  var result=store.Overview(true); Check((int)result["deleted_count"]==2,"cleanup deletes only confirmed files");
  Check(File.Exists(b)&&File.Exists(unknown)&&File.Exists(outside),"other device and external data preserved");
 } finally { File.Delete(outside); }
 SubmissionTaskStore.Current=store;
 var cache=new PhoneScreenshotCache(root);
 var png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6XyIAAAAASUVORK5CYII=";
 var shot=(Dictionary<string,object>)cache.Import(png,"ios:journal-gap");
 var staged=(Dictionary<string,object>)((Dictionary<string,object>)cache.Stage((string)shot["history_id"],png,"shot.png"))["item"];
 var stagedPath=(string)staged["path"];
 store.Begin("generic-before-cache","http://127.0.0.1:8011/submissions","crash-gap",Files(stagedPath));
 cache.Collect(); cache=new PhoneScreenshotCache(root);
 Check(File.Exists(stagedPath) && ((IEnumerable)cache.History("ios:journal-gap")).Cast<object>().Count()==1,"legacy screenshot collection respects generic task persisted before screenshot journal");
 Check((bool)((Dictionary<string,object>)cache.Delete((string)shot["history_id"]))["ok"] &&
     !((IEnumerable)cache.History("ios:journal-gap")).Cast<object>().Any() && File.Exists(stagedPath),
     "generic task can retain a staged attachment independently of public history");
 store.EndUpload("generic-before-cache");
 store.Observe("generic-before-cache",new(){["ok"]=true,["submissionId"]="unrelated",["status"]="cancelled"});
 Check(File.Exists(stagedPath),"mismatched cancel leaves the attachment pinned");
 store.Observe("generic-before-cache",new(){["ok"]=true,["submissionId"]="generic-before-cache",["status"]="cancelled"});
 Check(!File.Exists(stagedPath),"server-confirmed cancellation reclaims the temporary attachment");
 SubmissionTaskStore.Current=null;
 var expired=Make("expired.txt"); var recent=Make("recent.txt");
 store.ReleaseEvidence(new[]{expired,recent}); File.SetLastWriteTimeUtc(expired,DateTime.UtcNow.AddDays(-2));
 File.SetLastWriteTimeUtc(b,DateTime.UtcNow.AddDays(-2));
 Check(store.CollectReleased(DateTime.UtcNow.AddHours(-24))==1 && !File.Exists(expired) && File.Exists(recent) && File.Exists(b),"automatic age cleanup preserves pending tasks and recent files");
 var boundary = DateTime.UtcNow.AddMinutes(-1);
 var oldAndroid=Make("android_log_alpha_20261201_120000.txt");
 var oldIos=Make("ios_log_bravo_20261201_120000.txt");
 var live=Make("ios_log_live_20261201_120000.txt");
 var after=Make("android_log_new_20261201_120000.txt");
 var uploaded=Make("android_log_upload_20261201_120000.txt");
 var pending=Make("ios_log_pending_20261201_120000.txt");
 var unconfirmed=Make("PhoneMonitor/device/session/logs/all.log");
 var closed=Make("PhoneMonitor/device/closed/logs/all.log");
 Make("PhoneMonitor/device/closed/session.txt");
 var archive=Make("PhoneMonitor/device/session/logs/cycle-old.log");
 var diagnostic=Path.Combine(root,"host.log"); File.WriteAllText(diagnostic,"diagnostic");
 foreach(var file in new[]{oldAndroid,oldIos,live,uploaded,pending,unconfirmed,closed,archive,diagnostic}) File.SetLastWriteTimeUtc(file,boundary.AddSeconds(-1));
 store.ReleaseEvidence(new[]{diagnostic});
 store.Begin("upload-in-progress","endpoint","upload-test",Files(uploaded));
 store.Begin("pending-for-freeze","endpoint","pending-test",Files(pending));
 store.EndUpload("pending-for-freeze");
 var deleted=store.CollectSuccessfulHistory(boundary,new[]{live},out var retained);
 Check(deleted==5 && !File.Exists(oldAndroid)&&!File.Exists(oldIos)&&!File.Exists(closed)&&!File.Exists(archive)&&!File.Exists(pending),"successful cleanup removes all eligible Android/iOS history and archives frozen references");
 Check(retained==2&&File.Exists(after)&&File.Exists(uploaded)&&File.Exists(live)&&File.Exists(unconfirmed)&&File.Exists(diagnostic),"preserve post-boundary data, upload, running capture, unknown capture and diagnostics");
 Check(Directory.GetFiles(Path.Combine(root,"FrozenTaskLogs")).Single() is string frozen && store.IsProtected(frozen) && File.ReadAllText(frozen)=="evidence","unfinished attachment is independently frozen and pinned");
 using (var triggerStore=new SubmissionTaskStore(Path.Combine(root,"trigger")))
 {
 using var completed=new ManualResetEventSlim(false);
 int runs=0;
 triggerStore.ConfigureSuccessCleanup(_=>new[]{live,uploaded},message=>{Interlocked.Increment(ref runs);completed.Set();},_=>{});
 triggerStore.Begin("success-trigger","endpoint","success-trigger-test",Files()); triggerStore.EndUpload("success-trigger");
 triggerStore.Observe("success-trigger",new(){["ok"]=true,["status"]="analyzed"});
 Check(!completed.Wait(TimeSpan.FromMilliseconds(100)),"AI analysis cannot trigger cleanup");
 triggerStore.Observe("success-trigger",Receipt("wrong-task"));
 Check(!completed.Wait(TimeSpan.FromMilliseconds(100)),"another task's Bug ID cannot trigger cleanup");
 triggerStore.Observe("success-trigger",Receipt("success-trigger"));
 Check(completed.Wait(TimeSpan.FromSeconds(5)),"valid server receipt triggers background cleanup");
 triggerStore.Observe("success-trigger",Receipt("success-trigger"));
 Check(Volatile.Read(ref runs)==1,"polling cannot repeat the successful cleanup");
 }
 store.Dispose(); store=new SubmissionTaskStore(root); Check(!store.CanDelete(b),"pending pin persists after cleanup restart"); store.Dispose();
 File.WriteAllText(Path.Combine(root,"submission-tasks.json"),"broken"); store=new SubmissionTaskStore(root);
 Check(store.IsProtected(b)&&!(bool)store.Overview(true)["ok"]&&File.Exists(b),"corrupt manifest fails closed");
 bool refused=false;try {store.Begin("new","endpoint","source",Files(b));} catch(IOException){refused=true;}
 Check(refused,"corrupt manifest refuses new upload");
 Console.WriteLine($"PASS: {checks} task persistence and cleanup safety checks");
}
finally { store?.Dispose(); Directory.Delete(root,true); }
