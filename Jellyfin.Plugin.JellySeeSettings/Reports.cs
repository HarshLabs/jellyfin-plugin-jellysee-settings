using System.Globalization;
using MediaBrowser.Controller.Devices;

namespace Jellyfin.Plugin.JellySeeSettings;

internal sealed class Reports(string root)
{
    private readonly string file = Path.Combine(root, PolicyStore.DirectoryName, "devices.json");
    private readonly object gate = new();
    private long version = DateTime.UtcNow.Ticks; // Never repeats a number from before a restart.
    private TaskCompletionSource next = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// The version of the list, and what completes when it changes. Read it before the list itself:
    /// a report that lands in between then only costs one more look.
    public (string Version, Task Next) Current { get { lock (gate) return (version.ToString(CultureInfo.InvariantCulture), next.Task); } }

    public static Obj Report(Obj input, int rowId, string? device, DateTimeOffset now)
    {
        static Fault Bad() => new(400, "bad_report");
        if (rowId <= 0 || device is not { Length: > 0 and <= 512 } ||
           input["contract"] is not JsonValue c || !c.TryGetValue<int>(out var contract) || contract is < 1 or > 65535 ||
           !input["appVersion"].Str().Matches(@"[0-9A-Za-z.()+ \-]{1,32}") ||
           input["platform"].Str() is not ("ios" or "ipados" or "tvos") ||
           input.ContainsKey("hash") && !input["hash"].Str().Matches("[a-f0-9]{32}") ||
           input["notApplied"] is not JsonArray issues || issues.Count > 64 ||
           input["seerr"].Str() is not { Length: > 0 and <= 32 } code) throw Bad();
        var result = new Obj
        {
            ["contract"] = contract,
            ["deviceId"] = device,
            ["deviceRowId"] = rowId,
            ["time"] = now.ToString("O"),
            ["appVersion"] = input["appVersion"].Str(),
            ["platform"] = input["platform"].Str(),
            ["seerr"] = code is "none" or "ok" or "notInitialised" or "notJellyfin" or "quickConnectOff" or
                "approvalTimeout" or "userMismatch" or "unreachable" or "consentDeclined" or "signedOutByUser" or
                "pinLocked" or "twoFactor" or "failed" or "differentJellyfin" or "notAllowed" or "wrongServer" or
                "notImported" or "insecureAddress" or "tooOld" ? code : "other"
        };
        if (input.ContainsKey("hash")) result["hash"] = input["hash"].Str();
        if (input["otherProfiles"].Str() is "none" or "allPinned" or "unprotected") result["otherProfiles"] = input["otherProfiles"].Str();
        if (input["serverIdChanged"].On()) result["serverIdChanged"] = true;
        var list = new JsonArray();
        foreach (var issue in issues)
        {
            if (issue is not Obj || !issue["id"].Str().Matches("[A-Za-z0-9.]{1,96}") ||
                issue["reason"].Str() is not { Length: > 0 and <= 32 } reason) throw Bad();
            list.Add(new Obj
            {
                ["id"] = issue["id"].Str(),
                ["reason"] = reason is "unknownSetting" or "notManageable" or
                "unknownMode" or "undecodableValue" or "undecodableDefault" or "notOnPlatform" or "inertForTitle" or "lockedUnknown" ? reason : "other"
            });
        }
        result["notApplied"] = list;
        return result;
    }

    public Obj All(DateTimeOffset now, IDeviceManager? devices = null)
    {
        lock (gate)
        {
            try { return Load(now, devices); }
            catch { throw Unreadable(); }
        }
    }

    private static Fault Unreadable() => new(503, "devices_unreadable");

    private Obj Load(DateTimeOffset now, IDeviceManager? devices)
    {
        try { return Recent(Wire.Read(Disk.Read(file, 256 << 20)), now.AddDays(-90), devices); }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException) { return new(); }
    }

    private static Obj Recent(Obj data, DateTimeOffset cutoff, IDeviceManager? devices)
    {
        HashSet<(string User, string Device)>? active = null;
        foreach (var (id, reports) in data.ToList())
        {
            var a = reports!.AsArray();
            foreach (var item in a.ToList())
            {
                if (DateTimeOffset.Parse(item!["time"].Str()!, CultureInfo.InvariantCulture) >= cutoff) continue;
                // Activity keeps an applied report visible, but is not an acknowledgement.
                if (item["hash"] != null && devices != null)
                {
                    active ??= devices.GetDevices(new()).Items.Where(d => d.DateLastActivity >= cutoff.UtcDateTime)
                        .Select(d => (d.UserId.ToString("N"), d.DeviceId)).ToHashSet();
                    if (active.Contains((id, item["deviceId"].Str()!))) continue;
                }
                a.Remove(item);
            }
            if (a.Count == 0) data.Remove(id);
            else if (a.Count < 10)
                foreach (var item in a) item!.AsObject().Remove("limitReached");
        }
        return data;
    }

    public void Update(string id, Obj? report, DateTimeOffset now, IDeviceManager? devices = null)
    {
        lock (gate)
        {
            Obj data;
            try { data = Load(now, devices); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw Unreadable(); }
            catch
            {
                // Reports only inform, and devices send them again. Set aside, a damaged file can't stop new ones.
                File.Move(file, file + ".damaged", true);
                data = new();
            }
            if (report == null) data.Remove(id);
            else
            {
                if (data[id] == null) data[id] = new JsonArray();
                var a = data[id]!.AsArray();
                // Signing in again gives the same device a new row in Jellyfin.
                var prior = a.FirstOrDefault(r => r!["deviceId"].Str() == report["deviceId"].Str());
                if (prior != null)
                {
                    if (prior["limitReached"].On()) report["limitReached"] = true;
                    a.Remove(prior);
                }
                if (a.Count >= 10)
                {
                    // Persist the warning once, without evicting an older unsupported device.
                    if (!a.Any(r => r!["limitReached"].On()))
                    {
                        a[0]!["limitReached"] = true;
                        Persist(data);
                    }
                    throw new Fault(409, "device_limit");
                }
                a.Insert(0, report);
            }
            Persist(data);
        }
    }

    private void Persist(Obj data)
    {
        try { Disk.Write(file, Wire.Bytes(data)); }
        catch { throw new Fault(507, "store_write_failed"); }
        version++;
        next.SetResult();
        next = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }
}
