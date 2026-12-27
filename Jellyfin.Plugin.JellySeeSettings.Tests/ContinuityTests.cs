namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public class ContinuityTests
{
    [Fact]
    public void ServicesResolvePerLayerAndOffIsExplicit()
    {
        var catalog = Catalogue.Embedded();
        var doc = PolicyStore.Empty();
        var user = new string('1', 32);
        (doc["services"] = new Obj())["seerr"] = new Obj { ["urlMode"] = "default", ["urls"] = new JsonArray("https://example.net") };
        doc["people"]![user] = JsonNode.Parse("""{"overrides":{"settings":{},"services":{"seerr":{"enabled":false}}}}""");
        new Validator(catalog).Check(doc);
        Assert.Equal("false", catalog.Resolve(doc, user, "tvos")["services"]!["seerr"]!["enabled"]!.ToJsonString());
        Assert.NotNull(catalog.Resolve(doc, "other", "tvos")["services"]!["seerr"]!["urls"]);
    }

    [Fact]
    public void RemovalKeepsARecoverableEntryAndDoesNotApplyItByName()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var store = new PolicyStore(root.FullName, PolicyTests.Fixture, false, _ => { });
            var user = new string('1', 32);
            var doc = store.Document();
            doc["people"]![user] = JsonNode.Parse("""{"managed":false,"overrides":{"settings":{}}}""");
            store.Save(doc["etag"]!.ToString(), "Test", "put", doc);
            Assert.Equal("notManaged", store.Resolve(user, "ios")["reason"]!.ToString());
            store.Cleanup(new() { [user] = "Example" });
            Assert.Empty(store.Document()["people"]!.AsObject());
            Assert.Equal("Example", store.Document()["_removed"]![0]!["name"]!.ToString());
            Assert.True(store.Resolve("new", "ios")["managed"].On());
        }
        finally { root.Delete(true); }
    }

    [Fact]
    public void LargeHouseholdAndReportLimits()
    {
        var doc = PolicyStore.Empty();
        for (int i = 0; i < 500; i++) doc["people"]![i.ToString("x32")] = new Obj { ["overrides"] = new Obj { ["settings"] = new Obj() } };
        new Validator(Catalogue.Embedded()).Check(doc);
        var report = JsonNode.Parse("""{"appVersion":"4.4","platform":"tvos","contract":1,"seerr":"ok","notApplied":[]}""")!.AsObject();
        for (int i = 0; i < 65; i++) report["notApplied"]!.AsArray().Add(new Obj { ["id"] = "s", ["reason"] = "unknownMode" });
        Assert.Equal(400, Assert.Throws<Fault>(() => Reports.Report(report, 1, "id", DateTimeOffset.Now)).Status);
        Assert.Equal("ios", Catalogue.Platform("watchos"));
        Assert.Equal(400, Assert.Throws<Fault>(() => Catalogue.Platform(null)).Status);
    }
}

public class RevisionTests
{
    [Fact]
    public void ConfiguredSurvivesCompactAndAllUnmanagedStates()
    {
        var catalog = Catalogue.Embedded();
        var doc = PolicyStore.Empty();
        Obj Read(Obj? draft) => catalog.Resolve(draft, "user", "ios");
        Assert.False(Read(null)["configured"]!.GetValue<bool>());
        var body = Read(doc);
        Assert.True(Catalogue.Compact(body, body["hash"]!.ToString())["configured"]!.GetValue<bool>());
        doc["people"]!["user"] = new Obj { ["managed"] = false };
        Assert.True(Read(doc)["configured"]!.GetValue<bool>());
        doc["released"] = true;
        Assert.True(Read(doc)["configured"]!.GetValue<bool>());
    }

    [Fact]
    public void ServiceBlocksReplaceWholeParentAndOnlyAffectTheirAudience()
    {
        var catalog = Catalogue.Embedded();
        var validator = new Validator(catalog);
        var doc = PolicyStore.Empty();
        var user = new string('1', 32);
        doc["everyone"]!["services"]!["seerr"] = JsonNode.Parse("""{"urls":["https://example.net"],"urlMode":"default"}""");
        doc["profiles"]!.AsArray().Add(JsonNode.Parse("""{"id":"kids","name":"Kids","settings":{},"services":{"seerr":{"enabled":false}}}"""));
        doc["people"]![user] = JsonNode.Parse("""{"profileId":"kids","overrides":{"settings":{}}}""");
        validator.Check(doc);
        Obj Read(string id) => catalog.Resolve(doc, id, "ios");
        var other = Read("other");
        Assert.True(other["services"]!["seerr"]!["enabled"]!.GetValue<bool>());
        var hidden = Read(user);
        Assert.Equal("""{"enabled":false}""", hidden["services"]!["seerr"]!.ToJsonString());
        var layer = doc["people"]![user]!["overrides"]!;
        layer["services"] = JsonNode.Parse("""{"seerr":{"enabled":true,"urls":["https://home.example.net"],"urlMode":"enforced","autoSignIn":"quickConnect"}}""");
        validator.Check(doc);
        Assert.True(JsonNode.DeepEquals(layer["services"], Read(user)["services"]));
        Assert.NotEqual(hidden["hash"]!.ToString(), Read(user)["hash"]!.ToString());
        Assert.True(JsonNode.DeepEquals(other, Read("other")));
        layer["services"]!["seerr"]!["enabled"] = false;
        layer["services"]!["seerr"]!["urls"] = new JsonArray();
        validator.Check(doc);
        Assert.True(JsonNode.DeepEquals(hidden, Read(user)));
        layer["services"]!["seerr"]!["enabled"] = "true";
        Assert.Equal(422, Assert.Throws<Fault>(() => validator.Check(doc)).Status);
    }
}
