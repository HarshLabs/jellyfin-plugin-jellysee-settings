using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public sealed class PatchTests : IDisposable
{
    private const string User = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    private const string Personal = "people." + User + ".overrides.settings.";
    private const string Spoilers = "home.hideSpoilers";
    private const string Path = "everyone.settings." + Spoilers;
    private readonly DirectoryInfo root = Directory.CreateTempSubdirectory();
    private readonly PolicyStore store;
    public PatchTests() => store = new(root.FullName, Catalogue.Embedded(), false, _ => { });
    public void Dispose() => root.Delete(true);

    private static Obj Rule(string mode = "default") => new() { ["mode"] = mode, ["value"] = true };
    private static Obj Set(string path) => new() { ["path"] = path, ["set"] = Rule() };
    private Obj Patch(string? tag, params Obj[] ops) =>
        store.Save(tag, "admin", "patch", new Obj { ["ops"] = new JsonArray(ops) });
    private string Tag => store.Document()["etag"]!.ToString();

    [Fact]
    public async Task MissingPreconditionStopsBeforeReadingBody()
    {
        var controller = new SettingsController(null!, null!, null!)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
        var response = Assert.IsType<ContentResult>(await controller.Patch());
        Assert.Equal(428, response.StatusCode);
        Assert.Contains("precondition_required", response.Content);
        Assert.Equal(428, Assert.Throws<Fault>(() => Patch(null, Set(Path))).Status);
    }

    [Fact]
    public void StalePatchIncludesChangedPathsAndCurrentTag()
    {
        var fresh = Tag;
        var first = Patch(fresh, Set(Path));
        var stale = Assert.Throws<Fault>(() => Patch(fresh, Set(Personal + Spoilers)));
        Assert.Equal(412, stale.Status);
        Assert.Equal(Path, Assert.Single(stale.Body["changed"]!.AsArray())!.ToString());
        var tag = first["etag"]!.ToString();
        Patch(tag, Set("everyone.settings.home.themeMusic"));
        stale = Assert.Throws<Fault>(() => Patch("\"" + tag + "\"", Set(Personal + Spoilers)));
        Assert.Equal(412, stale.Status);
        Assert.Equal(Tag, stale.Body["etag"]!.ToString());
        Assert.Equal("everyone.settings.home.themeMusic", Assert.Single(stale.Body["changed"]!.AsArray())!.ToString());
        var unknown = Assert.Throws<Fault>(() => Patch("expired", Set(Path)));
        Assert.Equal(412, unknown.Status);
        Assert.True(unknown.Body["unknownBase"].On());
        Assert.Empty(unknown.Body["changed"]!.AsArray());
        Assert.Empty(store.Document()["people"]!.AsObject());
    }

    [Fact]
    public void InvalidIdsAreNamedTogetherAndNothingIsSaved()
    {
        var bad = Assert.Throws<Fault>(() => Patch(Tag, Set(Path), Set(Personal + "future.setting"), Set("everyone.settings.privacy.profileLock")));
        Assert.Equal(422, bad.Status);
        var problems = bad.Body["problems"]!.AsArray();
        Assert.Equal(2, problems.Count);
        Assert.Equal(Personal + "future.setting", problems[0]!["path"]!.ToString());
        Assert.Equal("unknown_setting", problems[0]!["code"]!.ToString());
        Assert.Equal("privacy.profileLock", problems[1]!["id"]!.ToString());
        Assert.Equal("not_manageable", problems[1]!["code"]!.ToString());
        Assert.False(store.Document()["configured"].On());
    }

    [Theory]
    [InlineData("""{"remove":true}""")]
    [InlineData("""{"set":{"mode":"user"}}""")]
    [InlineData("""{"set":{"mode":"enforced","value":true}}""")]
    [InlineData("""{"set":{"mode":"default","value":true,"reapply":"aabbcc"}}""")]
    public void OnlyDefaultsCanBePatched(string json)
    {
        var op = JsonNode.Parse(json)!.AsObject();
        op["path"] = Path;
        Assert.Equal(422, Assert.Throws<Fault>(() => Patch(Tag, op)).Status);
        Assert.False(store.Document()["configured"].On());
    }

    [Fact]
    public void ExistingAndInheritedLocksSurvivePersonalAndProfileWrites()
    {
        var draft = store.Document();
        draft["newUserProfileId"] = "kids";
        draft["profiles"]!.AsArray().Add(new Obj
        {
            ["name"] = "Kids", ["id"] = "kids", ["settings"] = new Obj { [Spoilers] = Rule("enforced") }
        });
        store.Save(Tag, "admin", "put", draft);
        var before = Tag;
        foreach (var prefix in new[] { "profiles.kids.settings.", Personal })
        {
            var fault = Assert.Throws<Fault>(() => Patch(before, Set(Path), Set(prefix + Spoilers)));
            Assert.Equal(422, fault.Status);
            Assert.Equal("locked", fault.Body["problems"]![0]!["code"]!.ToString());
            Assert.Equal(before, Tag);
        }
        var saved = Patch(before, Set(Path), Set("profiles.kids.settings.home.heroTrailers"), Set(Personal + "home.themeMusic"));
        Assert.Equal("kids", saved["people"]![User]!["profileId"]!.ToString());
        var effective = store.Resolve(User, "ios")["settings"]!;
        Assert.Equal("enforced", effective[Spoilers]!["mode"]!.ToString());
        Assert.Equal("default", effective["home.heroTrailers"]!["mode"]!.ToString());
        Assert.Equal("default", effective["home.themeMusic"]!["mode"]!.ToString());
    }

    [Fact]
    public void LockAllHoldsAgainstBroaderAndNarrowerDefaultsButKeepsExceptions()
    {
        var draft = store.Document();
        draft["newUserProfileId"] = "kids";
        draft["profiles"]!.AsArray().Add(new Obj
        {
            ["name"] = "Kids", ["id"] = "kids", ["unlisted"] = "locked",
            ["settings"] = new Obj { ["home.themeMusic"] = new Obj { ["mode"] = "user" } }
        });
        store.Save(Tag, "admin", "put", draft);
        void Refused()
        {
            foreach (var path in new[] { "profiles.kids.settings." + Spoilers, Personal + Spoilers })
                Assert.Equal(422, Assert.Throws<Fault>(() => Patch(Tag, Set(path))).Status);
        }
        Refused();
        // A default for everyone is welcome: the profile keeps it locked, also against its members.
        Patch(Tag, Set(Path));
        Refused();
        Patch(Tag, Set(Personal + "home.themeMusic"));
        var effective = store.Resolve(User, "ios")["settings"]!;
        Assert.Equal("enforced", effective[Spoilers]!["mode"]!.ToString());
        Assert.Equal("default", effective["home.themeMusic"]!["mode"]!.ToString());
    }
}
