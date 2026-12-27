namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public sealed class StorageTests : IDisposable
{
    private readonly string root = Directory.CreateTempSubdirectory().FullName;
    private bool marker;
    private PolicyStore Store() => new(root, PolicyTests.Fixture, marker, b => marker = b);
    public void Dispose() => Directory.Delete(root, true);
    private static Obj Put(PolicyStore store, Obj draft) => store.Save(draft["etag"]!.ToString(), "Admin", "put", draft);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("{")]
    [InlineData("{}")]
    [InlineData("{\"format\":2}")]
    public void LossIsNeverRelease(string? damaged)
    {
        var store = Store();
        Assert.Equal(Path.Combine(root, "JellySeeSettings", "policy.json"), store.PathName);
        Assert.Equal("neverSaved", store.Resolve("a", "ios")["reason"]!.ToString());
        var first = Put(store, store.Document());
        Put(store, first);
        if (damaged == null) File.Delete(store.PathName); else File.WriteAllText(store.PathName, damaged);
        foreach (var reader in new[] { store, Store(), Store() })
            Assert.Equal(503, Assert.Throws<Fault>(() => reader.Resolve("a", "ios")).Status);
        if (damaged?.Contains('2') == true)
            Assert.Equal("newer_format", Assert.Throws<Fault>(() => store.Save("*", "Admin", "restore", new())).Message);
        else
        {
            Assert.True(store.Save("*", "Admin", "restore", new())["configured"]!.GetValue<bool>());
            // The damaged file is set aside, never lost.
            var kept = Directory.GetFiles(Path.Combine(root, "JellySeeSettings"), "damaged-*.json");
            Assert.Equal(damaged == null ? [] : new[] { damaged }, kept.Select(File.ReadAllText));
        }
    }

    [Fact]
    public void WhatWouldNotLoadAgainIsNeverSaved()
    {
        var store = Store();
        var user = new string('1', 32);
        var saved = Put(store, store.Document());
        // Fits the request, but sits one level deeper in the document and two in a backup.
        JsonNode deep = new Obj();
        for (var i = 0; i < 25; i++) deep = new Obj { ["later"] = deep };
        deep = new Obj { ["mode"] = "default", ["value"] = true, ["later"] = deep };
        var patch = new Obj { ["ops"] = new JsonArray(new Obj { ["path"] = $"people.{user}.overrides.settings.home.hideSpoilers", ["set"] = deep }) };
        Assert.Equal(422, Assert.Throws<Fault>(() => store.Save(saved["etag"]!.ToString(), "Admin", "patch", patch)).Status);
        Assert.Equal(saved["etag"]!.ToString(), Store().Document()["etag"]!.ToString());
    }

    [Fact]
    public void HashesMatchWhatEachDeviceIsTold()
    {
        var store = Store();
        var user = new string('1', 32);
        Assert.Null(store.Hashes([(user, "ios")])[(user, "ios")]);
        Put(store, store.Document());
        var hashes = store.Hashes([(user, "ios"), (user, "tvos"), (user, "ios")]);
        Assert.Equal(2, hashes.Count);
        Assert.Equal(store.Resolve(user, "tvos")["hash"].Str(), hashes[(user, "tvos")]);
        File.WriteAllText(store.PathName, "{");
        Assert.Empty(store.Hashes([(user, "ios")]));
    }

    [Fact]
    public void PolicySavedBy3451416StillLoads()
    {
        var store = Store();
        File.Copy("Fixtures/policy-3451416.json", store.PathName);
        var rule = store.Resolve(new string('1', 32), "ios")["settings"]!["home.hideSpoilers"]!;
        Assert.Equal("enforced", rule["mode"].Str());
        Assert.True(rule["value"].On());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void MissingProfileBlocksPolicyAndPreviewUntilRestore(bool newUsers)
    {
        var store = Store();
        var user = new string('1', 32);
        var doc = store.Document();
        doc["profiles"]!.AsArray().Add(JsonNode.Parse("""{"id":"kids","name":"Kids","settings":{"home.hideSpoilers":{"mode":"enforced","value":true}}}"""));
        if (newUsers) doc["newUserProfileId"] = "kids";
        else doc["people"]![user] = JsonNode.Parse("""{"profileId":"kids","overrides":{"settings":{}}}""");
        Put(store, Put(store, doc));
        Obj Rule(PolicyStore reader) => reader.Resolve(user, "ios")["settings"]!["home.hideSpoilers"]!.AsObject();
        Assert.Equal("enforced", Rule(Store())["mode"].Str());
        Assert.True(Rule(store)["value"].On());
        var damaged = Wire.Read(File.ReadAllBytes(store.PathName));
        damaged["profiles"]!.AsArray().Clear();
        File.WriteAllBytes(store.PathName, Wire.Bytes(damaged));
        foreach (var reader in new[] { store, Store() })
        {
            Assert.Equal(503, Assert.Throws<Fault>(() => reader.Resolve(user, "ios")).Status);
            Assert.Equal(503, Assert.Throws<Fault>(() => reader.Resolve(user, "ios", new Obj())).Status);
            Assert.Equal("store_unreadable", Assert.Throws<Fault>(() => reader.Document()).Message);
        }
        store.Save("*", "Admin", "restore", new());
        Assert.True(Rule(Store())["value"].On());
    }

    [Theory]
    [InlineData("{")]
    [InlineData("{}")]
    public void BadNewestBackupDoesNotHideOlderSave(string damage)
    {
        var store = Store();
        var first = Put(store, store.Document());
        var second = Put(store, first);
        var id = store.History()[0]!["id"].Str();
        second["everyone"]!["unlisted"] = "locked";
        var latest = Put(store, second);
        var newest = Directory.GetFiles(Path.GetDirectoryName(store.PathName)!, "save-*.json").Max(StringComparer.Ordinal)!;
        File.WriteAllText(newest, damage);
        Assert.Equal(id, Assert.Single(store.History())!["id"].Str());
        var conflict = Assert.Throws<Fault>(() => Put(store, first));
        Assert.Equal(412, conflict.Status);
        Assert.Contains("everyone.unlisted", conflict.Body["changed"]!.ToJsonString());
        var tag = latest["etag"]!.ToString();
        Assert.Null(store.Save(tag, "Admin", "review", new())["everyone"]!["unlisted"]);
        Assert.Null(store.Save(tag, "Admin", "restore", new Obj { ["id"] = id })["everyone"]!["unlisted"]);
    }

    [Fact]
    public async Task AtomicWritersAndCrashBeforeRename()
    {
        var store = Store();
        var before = Put(store, store.Document());
        var bytes = File.ReadAllBytes(store.PathName);
        store.BeforeReplace = () => throw new IOException();
        Assert.Equal(507, Assert.Throws<Fault>(() => Put(store, before)).Status);
        Assert.Equal(bytes, File.ReadAllBytes(store.PathName));
        File.WriteAllText(store.PathName + ".tmp.cut", "{");
        store = Store();
        Assert.Equal(before["etag"]!.ToString(), store.Document()["etag"]!.ToString());
        var writes = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => Task.Run(() =>
        {
            var doc = before.DeepClone().AsObject();
            doc["writer"] = i;
            try { Put(store, doc); return 200; } catch (Fault ex) { return ex.Status; }
        })));
        Assert.Single(writes, code => code == 200);
        Assert.Equal(7, writes.Count(code => code == 412));
        Assert.Single(store.History());
        for (var i = 0; i < 11; i++) Put(store, store.Document());
        Assert.Equal(10, store.History().Count);
    }

    [Fact]
    public void UninstallingBeforeAnythingWasSetUpLeavesAFreshStart()
    {
        var store = Store();
        store.Uninstall();
        Assert.Equal("released", store.Resolve("a", "ios")["reason"]!.ToString());
        store = Store();
        Assert.Equal("neverSaved", store.Resolve("a", "ios")["reason"]!.ToString());
        Assert.False(store.Document()["configured"]!.GetValue<bool>());
    }

    [Fact]
    public void UninstallPersistsAndResumeIsExplicit()
    {
        var store = Store();
        Put(store, store.Document());
        store.Uninstall();
        Assert.Equal("released", store.Resolve("a", "ios")["reason"]!.ToString());
        store = Store();
        var doc = store.Document();
        doc["released"] = false;
        doc = Put(store, doc);
        Assert.True(doc["released"]!.GetValue<bool>());
        store.Save(doc["etag"]!.ToString(), "admin", "release", new Obj { ["released"] = false });
        store.BeforeReplace = () => throw new IOException();
        store.Uninstall();
        Assert.Equal("released", store.Resolve("a", "ios")["reason"]!.ToString());
        Assert.True(Store().Resolve("a", "ios")["managed"]!.GetValue<bool>());
    }

    [Fact]
    public void UnknownRuleSurvivesPatchAndBadWritesAreAtomic()
    {
        var store = Store();
        var doc = PolicyStore.Empty();
        doc["everyone"]!["settings"]!["future"] = new Obj { ["mode"] = "future" };
        File.WriteAllText(store.PathName, doc.ToJsonString());
        Obj Patch(string setting, string entry) => store.Save(store.Document()["etag"]!.ToString(), "admin", "patch",
            JsonNode.Parse("""{"ops":[{"path":"everyone.settings.""" + setting + "\",\"set\":" + entry + "}]}")!.AsObject());
        Patch("home.hideSpoilers", """{"mode":"default","value":true}""");
        var bytes = File.ReadAllBytes(store.PathName);
        Assert.Throws<Fault>(() => Patch("accessibility.subtitleSize", """{"mode":"enforced","value":"small"}"""));
        Assert.Throws<Fault>(() => Patch("home.hideSpoilers", """{"mode":"default","value":null}"""));
        Assert.Throws<Fault>(() => Patch("unknown", """{"mode":"default","value":true}"""));
        Assert.Equal(bytes, File.ReadAllBytes(store.PathName));
        Assert.Equal("future", Store().Resolve("a", "ios")["settings"]!["future"]!["mode"]!.ToString());
    }

    [Fact]
    public void CapsAndUrls()
    {
        var store = Store();
        var doc = store.Document();
        doc["x"] = new string('x', 1 << 20);
        Assert.Equal(413, Assert.Throws<Fault>(() => Put(store, doc)).Status);
        doc.Remove("x");
        for (int i = 0; i <= 2000; i++) doc["people"]![i.ToString("x32")] = new Obj { ["overrides"] = new Obj { ["settings"] = new Obj() } };
        Assert.Equal(422, Assert.Throws<Fault>(() => Put(store, doc)).Status);
        doc["people"]!.AsObject().Clear();
        doc["everyone"]!["services"]!["seerr"] = new Obj { ["urls"] = new JsonArray("https://example.net/?x"), ["urlMode"] = "default" };
        Assert.Throws<Fault>(() => Put(store, doc));
    }
}
