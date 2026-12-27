using System.Security.Claims;
using Jellyfin.Data.Queries;
using Jellyfin.Database.Implementations.Entities.Security;
using MediaBrowser.Model.Querying;
using MediaBrowser.Controller.Devices;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using MediaBrowser.Common.Api;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.Routing;
using System.Reflection;
namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public sealed class RouteTests
{
    [Fact]
    public void EveryRouteIsProtected()
    {
        var count = 0;
        foreach (var method in typeof(SettingsController).GetMethods())
        {
            if (method.GetCustomAttribute<HttpMethodAttribute>() is not { } route) continue;
            count++;
            Assert.Equal(route.Template!.StartsWith("Me", StringComparison.Ordinal) ?
                Policies.IgnoreParentalControl : Policies.RequiresElevation, method.GetCustomAttribute<AuthorizeAttribute>()!.Policy);
        }
        Assert.Equal(11, count);
        Assert.True(Hints.Target("JellySee"));
        Assert.False(Hints.Target("JellySee Web"));
    }

    [Fact]
    public void ReportsAreBoundedAndSanitized()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var store = new Reports(root.FullName);
            var now = DateTimeOffset.UtcNow;
            var doc = JsonNode.Parse("""{"appVersion":"4.4","platform":"ios","contract":1,"deviceId":"fake","seerr":"new","notApplied":[]}""")!.AsObject();
            for (int i = 1; i <= 10; i++) store.Update("u", Reports.Report(doc, i, "device" + i, now), now);
            Assert.Equal(409, Assert.Throws<Fault>(() => store.Update("u", Reports.Report(doc, 11, "different", now), now)).Status);
            // The same device after signing in again: a new row, but no second entry.
            store.Update("u", Reports.Report(doc, 99, "device10", now), now);
            var reports = store.All(now)["u"]!.AsArray();
            Assert.Equal(10, reports.Count);
            Assert.True(reports[0]!["limitReached"]!.GetValue<bool>());
            Assert.Equal(1, reports[9]!["deviceRowId"]!.GetValue<int>());
            Assert.Equal("device10", reports[0]!["deviceId"]!.ToString());
            Assert.Equal(99, reports[0]!["deviceRowId"]!.GetValue<int>());
            Assert.Equal("other", reports[0]!["seerr"]!.ToString());
            Assert.DoesNotContain("fake", reports.ToJsonString());
            Assert.Empty(store.All(now.AddDays(91)));
            doc["appVersion"] = "<>";
            Assert.Throws<Fault>(() => Reports.Report(doc, 1, "id", now));
        }
        finally { root.Delete(true); }
    }

    [Fact]
    public void ActiveDeviceKeepsAppliedReportThroughPruningAndMonthlyRefresh()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var store = new Reports(root.FullName);
            var user = Guid.NewGuid();
            var id = user.ToString("N");
            var now = DateTimeOffset.UtcNow;
            var manager = DispatchProxy.Create<IDeviceManager, TestDevices>();
            var active = new Device(user, "JellySee", "4.4", "Phone", "phone") { DateLastActivity = now.UtcDateTime };
            typeof(Device).GetProperty(nameof(Device.Id))!.SetValue(active, 1);
            ((TestDevices)manager).Rows = [active];
            var body = JsonNode.Parse("""{"appVersion":"4.4","platform":"ios","contract":1,"seerr":"ok","notApplied":[]}""")!.AsObject();
            body["hash"] = new string('a', 32);
            var old = now.AddDays(-91);
            store.Update(id, Reports.Report(body, 1, "phone", old), old);
            store.Update(id, Reports.Report(body, 2, "gone", old), old);
            store.Update("other", Reports.Report(body, 3, "tablet", now), now, manager);
            var row = Assert.Single(store.All(now, manager)[id]!.AsArray());
            Assert.Equal(1, row!["deviceRowId"]!.GetValue<int>());
            Assert.Equal(old.ToString("O"), row["time"].Str());
            for (int day = 0; day <= 120; day += 30)
            {
                var time = now.AddDays(day);
                store.Update(id, Reports.Report(body, 1, "phone", time), time, manager);
                Assert.Equal(time.ToString("O"), Assert.Single(store.All(time, manager)[id]!.AsArray())!["time"].Str());
            }
            Assert.Empty(store.All(now.AddDays(211), manager));
        }
        finally { root.Delete(true); }
    }

    public class TestDevices : DispatchProxy
    {
        public Device[] Rows { get; set; } = [];
        public DeviceQuery? Query { get; private set; }

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
        {
            Assert.Equal(nameof(IDeviceManager.GetDevices), targetMethod!.Name);
            Query = Assert.IsType<DeviceQuery>(Assert.Single(args!));
            return new QueryResult<Device>(Rows);
        }
    }

    [Fact]
    public async Task NextCompletesOnceForEachStoredReport()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var store = new Reports(root.FullName);
            var now = DateTimeOffset.UtcNow;
            var body = JsonNode.Parse("""{"appVersion":"4.4","platform":"tvos","contract":1,"seerr":"ok","notApplied":[]}""")!.AsObject();
            var (version, first) = store.Current;
            Assert.Equal((version, first), store.Current);
            Assert.False(first.IsCompleted);
            store.Update("u", Reports.Report(body, 1, "tv", now), now);
            await first.WaitAsync(TimeSpan.FromSeconds(5));
            Assert.NotEqual(version, store.Current.Version);
            var second = store.Current.Next;
            Assert.False(second.IsCompleted);
            store.Update("u", Reports.Report(body, 1, "tv", now), now);
            await second.WaitAsync(TimeSpan.FromSeconds(5));
            // A refused report wakes nobody.
            Assert.Throws<Fault>(() => Reports.Report(new Obj(), 1, "tv", now));
            Assert.False(store.Current.Next.IsCompleted);
            // Removing a person is news too, although no report is newer for it.
            store.Update("u", null, now);
            await store.Current.Next.WaitAsync(TimeSpan.Zero).ContinueWith(_ => { });
            Assert.NotEqual(second, store.Current.Next);
            // Another process start never repeats a version.
            Assert.NotEqual(store.Current.Version, new Reports(root.FullName).Current.Version);
        }
        finally { root.Delete(true); }
    }

    [Fact]
    public async Task AppliedRequiresAnActualDeviceRowForTheToken()
    {
        var id = Guid.NewGuid();
        var manager = DispatchProxy.Create<IDeviceManager, TestDevices>();
        var context = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(new[]
            {
                new Claim("Jellyfin-UserId", id.ToString("N")),
                new Claim("Jellyfin-Token", "test-token"),
                new Claim("Jellyfin-DeviceId", "untrusted-claim")
            }, "test"))
        };
        context.Request.Body = new MemoryStream("""{"deviceId":"untrusted-body"}"""u8.ToArray());
        var controller = new SettingsController(null!, null!, manager)
        {
            ControllerContext = new ControllerContext { HttpContext = context }
        };
        var response = Assert.IsType<ContentResult>(await controller.Applied());
        Assert.Equal(400, response.StatusCode);
        Assert.Contains("no_device", response.Content);
        var query = ((TestDevices)manager).Query!;
        Assert.Equal(id, query.UserId);
        Assert.Equal("test-token", query.AccessToken);
        Assert.Null(query.DeviceId);
    }

    [Fact]
    public void DamagedReportsSayTheyCannotBeReadUntilADeviceReportsAgain()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var folder = Directory.CreateDirectory(Path.Combine(root.FullName, PolicyStore.DirectoryName));
            foreach (var damaged in new[] { "{", """{"u":7}""", """{"u":[{"time":"soon"}]}""", """{"u":[{}]}""" })
            {
                File.WriteAllText(Path.Combine(folder.FullName, "devices.json"), damaged);
                var reports = new Reports(root.FullName);
                var now = DateTimeOffset.UtcNow;
                Assert.Equal(503, Assert.Throws<Fault>(() => reports.All(now)).Status);
                // The next report starts a new file.
                var body = JsonNode.Parse("""{"appVersion":"4.4","platform":"ios","contract":1,"seerr":"ok","notApplied":[]}""")!.AsObject();
                reports.Update("u", Reports.Report(body, 1, "phone", now), now);
                Assert.Single(reports.All(now)["u"]!.AsArray());
                Assert.Equal(damaged, File.ReadAllText(Path.Combine(folder.FullName, "devices.json.damaged")));
            }
        }
        finally { root.Delete(true); }
    }
}
