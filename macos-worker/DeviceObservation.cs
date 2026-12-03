using System.Text.Json;
using System.Text.Json.Nodes;

namespace DeskFlow.Worker;

internal sealed partial class DeskFlowService
{
    private volatile bool _deviceObservationEnabled;
    private volatile bool _deviceObservationVisible;
    private Task? _deviceStateTask;
    private readonly SemaphoreSlim _deviceStateWake = new(0, 1);
    private long _deviceStateRevision = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1000;

    private object SetDeviceObservation(bool enabled, bool visible)
    {
        _deviceObservationEnabled = enabled;
        _deviceObservationVisible = visible;
        WakeDeviceStateObserver();
        return new { ok = true };
    }

    private void WakeDeviceStateObserver()
    {
        // Monitor callbacks may hold their own state lock; never read state here.
        try { _deviceStateWake.Release(); } catch (SemaphoreFullException) { }
    }

    // Elapsed time is interpolated by React. Only task transitions cross the bridge.
    internal static string DeviceStateFingerprint(object state)
    {
        var node = JsonSerializer.SerializeToNode(state, JsonDefaults.Options)!;
        void Strip(JsonNode value)
        {
            if (value is JsonObject obj)
            {
                obj.Remove("revision");
                obj.Remove("duration_seconds");
                foreach (var child in obj.ToArray()) if (child.Value is not null) Strip(child.Value);
            }
            else if (value is JsonArray array)
                foreach (var child in array) if (child is not null) Strip(child);
        }
        Strip(node);
        return node.ToJsonString();
    }

    private async Task ObserveDeviceStateAsync(CancellationToken token)
    {
        string? previous = null;
        int previousGeneration = -1;
        while (!token.IsCancellationRequested)
        {
            try
            {
                bool connected; int generation;
                lock (_gate) { connected = _eventSink is not null; generation = _eventSinkGeneration; }
                if (connected && _deviceObservationEnabled)
                {
                    // Local process/file state only: no WDA requests, screenshots or UI trees.
                    var state = GetDeviceToolState();
                    var fingerprint = DeviceStateFingerprint(state);
                    if (fingerprint != previous || generation != previousGeneration)
                    {
                        previous = fingerprint;
                        previousGeneration = generation;
                        EmitEvent("device-tools-changed", new() { ["state"] = state });
                    }
                }
                await _deviceStateWake.WaitAsync(TimeSpan.FromSeconds(_deviceObservationVisible ? 1 : 5), token);
            }
            catch (OperationCanceledException) { break; }
            catch (Exception exception)
            {
                Log($"Device state notification failed: {exception.Message}");
                try { await Task.Delay(TimeSpan.FromSeconds(5), token); }
                catch (OperationCanceledException) { break; }
            }
        }
    }
}
