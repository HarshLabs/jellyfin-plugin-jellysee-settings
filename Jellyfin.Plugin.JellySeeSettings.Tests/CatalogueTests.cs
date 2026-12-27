using System.Security.Cryptography;
using System.Text.RegularExpressions;
namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public class CatalogueTests
{
    [Fact]
    public void CatalogueParityAndStableTypes()
    {
        var cat = Catalogue.Embedded();
        Assert.Equal(File.ReadAllText("Catalogue.sha256").Split(' ')[0], cat.Data["hash"]!.ToString());
        // Before a release: the app's own copy (docs/releasing.md).
        if (Environment.GetEnvironmentVariable("JELLYSEE_CATALOGUE") is { Length: > 0 } path)
            Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path))), cat.Data["hash"]!.ToString());
        foreach (var line in File.ReadLines("Fixtures/ids-v1.txt"))
        {
            var parts = line.Split(' ');
            Assert.Equal(parts[1], cat.Items[parts[0]]["type"]!.ToString());
        }
        foreach (var template in cat.Data["templates"]!.AsArray())
        {
            var doc = PolicyStore.Empty();
            doc["everyone"] = template!.DeepClone();
            new Validator(cat).Check(doc);
            foreach (var platform in new[] { "ios", "ipados", "tvos" })
                Assert.True(Wire.Bytes(cat.Resolve(doc, "id", platform)).Length < 65536);
        }
    }

    [Fact]
    public void LockAllIncludesDeviceSettingsButNoUnlimitedCeilingLock()
    {
        var cat = Catalogue.Embedded();
        var doc = PolicyStore.Empty();
        doc["everyone"]!["unlisted"] = "locked";
        var result = cat.Resolve(doc, "id", "ipados")["settings"]!;
        foreach (var (key, item) in cat.Items.Where(x => x.Value["appliesOn"]!.AsArray().Any(p => p!.ToString() == "ios")))
        {
            if (item["class"]!.ToString() == "notManageable") Assert.Null(result[key]);
            else if (item["ceiling"].On()) Assert.Equal("user", result[key]!["mode"]!.ToString());
            else if (item["deviceScoped"].On() && item["class"]!.ToString() == "manageable" && item["appDefault"]?["ios"] != null)
                Assert.Equal("enforced", result[key]!["mode"]!.ToString());
        }
    }

    [Fact]
    public void AWiderRuleNeverOpensANarrowerLockAll()
    {
        var cat = Catalogue.Embedded();
        static Obj Rule(string mode, JsonNode? value = null) => value == null ? new() { ["mode"] = mode } : new() { ["mode"] = mode, ["value"] = value };
        var kids = new Obj { ["id"] = "kids", ["name"] = "Kids", ["unlisted"] = "locked", ["settings"] = new Obj() };
        var mia = new Obj { ["profileId"] = "kids", ["overrides"] = new Obj { ["settings"] = new Obj() } };
        var doc = PolicyStore.Empty();
        doc["profiles"]!.AsArray().Add(kids);
        doc["people"]!["mia"] = mia;
        doc["everyone"]!["settings"] = new Obj
        {
            ["home.themeMusic"] = Rule("default", true), ["home.hideSpoilers"] = Rule("user"), ["playback.quality.wifi"] = Rule("default", 4000000)
        };
        doc["everyone"]!["settings"]!["home.themeMusic"]!["reapply"] = "x";
        var sources = new Obj();
        string Get(string id) => cat.Resolve(Wire.Read(Wire.Bytes(doc)), "mia", "ios", sources)["settings"]![id]!.ToJsonString();
        Assert.Equal(Rule("enforced", true).ToJsonString(), Get("home.themeMusic"));
        Assert.Equal("kids", sources["home.themeMusic"].Str());
        Assert.Contains("enforced", Get("home.hideSpoilers"));
        Assert.Equal(Rule("enforced", 4000000).ToJsonString(), Get("playback.quality.wifi"));
        Assert.Contains("default", cat.Resolve(Wire.Read(Wire.Bytes(doc)), "someone", "ios")["settings"]!["home.themeMusic"]!.ToJsonString());
        // Beside or below the lock-all, a rule is an exception.
        kids["settings"]!["home.themeMusic"] = Rule("default", false);
        Assert.Contains("default", Get("home.themeMusic"));
        kids["settings"]!.AsObject().Remove("home.themeMusic");
        // A person freed from lock-all follows the wider rules again.
        mia["overrides"]!["unlisted"] = "user";
        Assert.Contains("default", Get("home.themeMusic"));
        Assert.Contains("user", Get("home.hideSpoilers"));
    }

    [Fact]
    public void ShellAndResources()
    {
        var pages = Plugin.Pages().ToArray();
        Assert.Equal("JellySee", Assert.Single(pages, p => p.EnableInMainMenu).Name);
        Assert.True(pages[0].EnableInMainMenu);
        Assert.Equal(pages.Length, pages.DistinctBy(p => p.Name, StringComparer.OrdinalIgnoreCase).Count());
        foreach (var page in pages)
        {
            using var reader = new StreamReader(typeof(Plugin).Assembly.GetManifestResourceStream(page.EmbeddedResourcePath)!);
            var source = reader.ReadToEnd();
            Assert.StartsWith("JellySee", page.Name);
            if (page.EnableInMainMenu) Assert.Contains("__plugin/JellySeeSettings-entry.js", source);
            Assert.DoesNotContain("<script", source);
        }
    }

    [Fact]
    public void EveryScriptEntryLoadsIsServed()
    {
        string Read(string name)
        {
            var page = Assert.Single(Plugin.Pages(), p => p.Name == "JellySeeSettings-" + name);
            using var reader = new StreamReader(typeof(Plugin).Assembly.GetManifestResourceStream(page.EmbeddedResourcePath)!);
            return reader.ReadToEnd();
        }
        var entry = Read("entry.js");
        var lists = Regex.Matches(entry, @"(?:const parts=|Promise\.all\()\[([^\]]+)\]");
        Assert.Equal(2, lists.Count);
        var files = lists.SelectMany(l => Regex.Matches(l.Groups[1].Value, "'([a-z]+)'")).Select(m => m.Groups[1].Value).ToArray();
        Assert.Contains("app", files);
        Assert.Contains("dom", files);
        Assert.All(files, file => Assert.Contains("export", Read(file + ".js")));
    }
}
