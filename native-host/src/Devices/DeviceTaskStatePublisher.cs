using System;
using System.Collections.Generic;
using System.Threading;

namespace DeskFlow.Native
{
    // 生产者仅负责投递状态变更信号（包括在持有设备锁期间），避免阻塞关键业务路径。
    // 实际的完整状态快照采集与订阅者广播统一在线程池后台异步执行并合并高频信号。
    internal sealed class DeviceTaskStatePublisher : IDisposable
    {
        private readonly object gate = new object();
        private readonly Func<Dictionary<string, object>> read;
        private readonly Action<Dictionary<string, object>> publish;
        private long revision;
        private long signals;
        private int queued;
        private int disposed;
        private string previous = "";

        internal DeviceTaskStatePublisher(Func<Dictionary<string, object>> read, Action<Dictionary<string, object>> publish)
        {
            this.read = read;
            this.publish = publish;
        }

        internal Dictionary<string, object> Read()
        {
            lock (gate)
            {
                Dictionary<string, object> state = read();
                state["revision"] = ++revision;
                return state;
            }
        }

        /// <summary>
        /// 请求发布一次设备任务状态更新；若后台工作项已在运行则仅递增信号计数，待当前轮次结束后自动合并消费。
        /// </summary>
        internal void Request()
        {
            Interlocked.Increment(ref signals);
            if (Volatile.Read(ref disposed) != 0 || Interlocked.CompareExchange(ref queued, 1, 0) != 0) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                long observed = -1;
                try
                {
                    do
                    {
                        observed = Interlocked.Read(ref signals);
                        if (Volatile.Read(ref disposed) != 0) return;
                        Dictionary<string, object> state = Read();
                        string fingerprint = Fingerprint(state);
                        if (fingerprint == previous) continue;
                        previous = fingerprint;
                        NativeLog.Event("device.task_state.changed", state);
                        if (Volatile.Read(ref disposed) == 0) publish(state);
                    } while (observed != Interlocked.Read(ref signals));
                }
                catch (Exception exception) { NativeLog.Write("device task state publication failed: " + exception); }
                finally
                {
                    Interlocked.Exchange(ref queued, 0);
                    // 若执行期间又有新信号到达，需补触发一次调度，防止最后一次状态变更被遗漏。
                    if (observed != Interlocked.Read(ref signals) && Volatile.Read(ref disposed) == 0) Request();
                }
            });
        }

        // 计算状态指纹时剔除单调递增的 revision 与持续变化的耗时字段，避免无实质业务变化时重复推送。
        private static string Fingerprint(Dictionary<string, object> state)
        {
            Dictionary<string, object> stable = new Dictionary<string, object>(state);
            stable.Remove("revision");
            object raw;
            Dictionary<string, object> monitor = stable.TryGetValue("monitor", out raw) ? raw as Dictionary<string, object> : null;
            if (monitor != null)
            {
                monitor = new Dictionary<string, object>(monitor);
                monitor.Remove("duration_seconds");
                stable["monitor"] = monitor;
            }
            return JsonUtil.CreateSerializer().Serialize(stable);
        }

        public void Dispose() { Interlocked.Exchange(ref disposed, 1); }
    }
}
