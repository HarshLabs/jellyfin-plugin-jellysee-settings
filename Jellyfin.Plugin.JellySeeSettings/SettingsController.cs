using Jellyfin.Data.Queries;
using MediaBrowser.Common.Api;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Session;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.JellySeeSettings;

[ApiController, Route("JellySee/Settings/v1")]
public sealed class SettingsController(IServerApplicationHost host, IUserManager users, IDeviceManager devices, ISessionManager? sessions = null) : ControllerBase
{
    private static Plugin Plugin => Plugin.Instance;
    private static PolicyStore Store => Plugin.Store;
    private string? Query(string key) => Request.Query[key].FirstOrDefault();
    private Guid Caller => !string.Equals(User.FindFirst("Jellyfin-IsApiKey")?.Value, "True", StringComparison.OrdinalIgnoreCase)
        && Guid.TryParse(User.FindFirst("Jellyfin-UserId")?.Value, out var id) ? id : Guid.Empty;
    private string Self => Caller != Guid.Empty ? Caller.ToString("N") : throw new Fault(400, "no_user");

    private IActionResult Send(Obj? data, int status = 200)
    {
        Response.Headers.CacheControl = "no-store";
        if (data == null) return NoContent();
        if (data["etag"].Str() is string tag) Response.Headers.ETag = "\"" + tag + "\"";
        return new ContentResult { StatusCode = status, ContentType = "application/json; charset=utf-8", Content = Encoding.UTF8.GetString(Wire.Bytes(data)) };
    }

    private IActionResult Get(Func<Obj> action)
    {
        try { return Send(action()); } catch (Fault ex) { return Send(ex.Body, ex.Status); }
    }

    private Obj Answer(string user, bool preview)
    {
        var platform = Catalogue.Platform(Query("platform"));
        if (!preview && (!int.TryParse(Query("contract"), out var version) || version < 0)) throw new Fault(400, "bad_contract");
        var sources = preview ? new Obj() : null;
        var body = Store.Resolve(user, platform, sources, preview ? null : Plugin.Proof, out var proof);
        if (!preview) Catalogue.Compact(body, Query("known"));
        else body["sources"] = sources;
        body["contract"] = 1;
        body["minContract"] = 1;
        body["userId"] = user;
        body["serverId"] = host.SystemId.Replace("-", "").ToLowerInvariant();
        body["platform"] = platform;
        body["plugin"] = new Obj { ["instanceId"] = Plugin.Configuration.InstanceId, ["version"] = Plugin.Version.ToString() };
        if (proof != null) body["plugin"]!["release"] = proof;
        if (Query("nonce") is string nonce)
        {
            if (!nonce.Matches("[a-zA-Z0-9_-]{1,128}")) throw new Fault(400, "bad_nonce");
            body["nonce"] = nonce;
        }
        return body;
    }

    [HttpGet("Me"), Authorize(Policy = Policies.IgnoreParentalControl)]
    public IActionResult Me() => Get(() => Answer(Self, false));

    [HttpPost("Me/Applied"), Authorize(Policy = Policies.IgnoreParentalControl)]
    public Task<IActionResult> Applied() => Write("report");

    [HttpGet("Admin/Document"), Authorize(Policy = Policies.RequiresElevation)]
    public IActionResult Document() => Get(() =>
    {
        var doc = Store.Document();
        if (doc["people"]!.AsObject().Count > 0)
        {
            var ids = UserIds();
            if (ids.Count > 0)
            {
                var missing = doc["people"]!.AsObject().Where(k => !ids.Contains(k.Key)).ToDictionary(k => k.Key, k => "");
                if (missing.Count > 0) { Store.Cleanup(missing); return Store.Document(); }
            }
        }
        return doc;
    });

    private HashSet<string> UserIds() => users.GetUsersIds().Select(id => id.ToString("N")).ToHashSet();

    [HttpGet("Admin/Catalog"), Authorize(Policy = Policies.RequiresElevation)]
    public IActionResult Catalog() => Get(() => Store.Catalog.Data);

    [HttpGet("Admin/Preview"), Authorize(Policy = Policies.RequiresElevation)]
    public IActionResult Preview() => Get(() => Guid.TryParse(Query("userId"), out var uid) && users.GetUserById(uid) != null ?
        Answer(uid.ToString("N"), true) : throw new Fault(404, "unknown_user"));

    [HttpGet("Admin/Devices"), Authorize(Policy = Policies.RequiresElevation)]
    public async Task<IActionResult> Devices()
    {
        // The page waits here for the next change instead of asking again and again.
        var (version, next) = Plugin.Reports.Current;
        if (Query("after") == version)
        {
            try { await next.WaitAsync(Wait, HttpContext.RequestAborted).ConfigureAwait(false); }
            catch (TimeoutException) { }
            catch (OperationCanceledException) { return new EmptyResult(); }
        }
        return Get(DeviceList);
    }

    // Shorter than the usual proxy limits.
    internal static TimeSpan Wait { get; set; } = TimeSpan.FromSeconds(20);

    private bool Online(string user, string? device) => sessions?.Sessions.Any(s => Hints.Target(s.Client) &&
        string.Equals(s.DeviceId, device, StringComparison.OrdinalIgnoreCase) && s.UserId.ToString("N") == user &&
        s.SessionControllers.Any(c => c.IsSessionActive)) == true;

    private Obj DeviceList()
    {
        var version = Plugin.Reports.Current.Version;
        var groups = Plugin.Reports.All(DateTimeOffset.UtcNow, devices);
        var hashes = Store.Hashes(groups.SelectMany(g => g.Value!.AsArray().Select(d => (g.Key, d!["platform"].Str()!))));
        foreach (var (id, list) in groups)
            foreach (var item in list!.AsArray())
            {
                var device = devices.GetDevice(item!["deviceId"].Str()!);
                item["deviceName"] = device?.CustomName ?? device?.Name ?? "";
                item["online"] = Online(id, item["deviceId"].Str());
                item["upToDate"] = item["contract"]?.GetValue<int>() == 1 &&
                    hashes.TryGetValue((id, item["platform"].Str()!), out var hash) && hash == item["hash"].Str();
            }
        return new Obj { ["version"] = version, ["people"] = groups };
    }

    [HttpGet("Admin/Backup"), Authorize(Policy = Policies.RequiresElevation)]
    public IActionResult History() => Get(() => new Obj { ["saves"] = Store.History() });

    [HttpPut("Admin/Document"), Authorize(Policy = Policies.RequiresElevation)]
    public Task<IActionResult> Put() => Write(Query("action") == "import" ? "import" : "put");
    [HttpPatch("Admin/Document"), Authorize(Policy = Policies.RequiresElevation)]
    public Task<IActionResult> Patch() => Write("patch");
    [HttpPost("Admin/Backup/Restore"), Authorize(Policy = Policies.RequiresElevation)]
    public Task<IActionResult> Restore() => Write(Query("review") == "true" ? "review" : "restore");
    [HttpPost("Admin/Release"), Authorize(Policy = Policies.RequiresElevation)]
    public Task<IActionResult> Release() => Write("release");

    private async Task<IActionResult> Write(string action)
    {
        var report = action == "report";
        try
        {
            var match = Request.Headers.IfMatch.FirstOrDefault();
            if (report) _ = Self;
            else if (string.IsNullOrWhiteSpace(match)) throw new Fault(428, "precondition_required");
            var limit = report ? 16384 : Validator.MaxBytes;
            if (Request.ContentLength > limit) throw new Fault(413, "too_large");
            using var stream = new MemoryStream();
            var buffer = new byte[8192];
            int n;
            while ((n = await Request.Body.ReadAsync(buffer, HttpContext.RequestAborted)) > 0)
            {
                if (stream.Length + n > limit) throw new Fault(413, "too_large");
                stream.Write(buffer, 0, n);
            }
            Obj body;
            try { body = stream.Length == 0 && action is "review" or "restore" ? new Obj() : Wire.Read(stream.ToArray()); }
            catch { throw new Fault(400, report ? "bad_report" : "bad_json"); }
            if (report)
            {
                var now = DateTimeOffset.UtcNow;
                var token = User.FindFirst("Jellyfin-Token")?.Value;
                if (string.IsNullOrEmpty(token)) throw new Fault(400, "no_device");
                var rows = devices.GetDevices(new DeviceQuery { AccessToken = token, UserId = Caller }).Items;
                if (rows.Count != 1 || rows[0].UserId != Caller) throw new Fault(400, "no_device");
                var row = rows[0];
                Plugin.Reports.Update(Self, Reports.Report(body, row.Id, row.DeviceId, now), now, devices);
                return Send(null);
            }
            var actor = Caller == Guid.Empty ? "API key" : users.GetUserById(Caller)?.Username ?? Self;
            return Send(Store.Save(match, actor, action, body, UserIds()));
        }
        catch (Fault ex) { return Send(ex.Body, ex.Status); }
    }
}
