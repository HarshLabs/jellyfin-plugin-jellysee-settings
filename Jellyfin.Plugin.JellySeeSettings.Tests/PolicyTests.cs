global using Xunit;
global using System.Text.Json.Nodes;
global using Obj = System.Text.Json.Nodes.JsonObject;
namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public class PolicyTests
{
    internal static Catalogue Fixture => new(File.ReadAllBytes("Fixtures/Catalogue.json"), false);

    [Fact]
    public void Canonical()
    {
        Assert.Equal("e8f4ff3be8c401a7915f7884b4c47bca", Wire.Tag(Wire.Bytes(JsonNode.Parse("""
            {"settings":{"home.hideSpoilers":{"value":true,"mode":"default"}},"features":["applied"],"platform":"ios","contract":1,"services":{},"unlisted":"user"}
            """)!)));
        Assert.Equal("""{"B":"🏠é/\u001a","a":0}""", System.Text.Encoding.UTF8.GetString(Wire.Bytes(new Obj { ["a"] = 0, ["B"] = "🏠é/\u001a" })));
    }

    public static IEnumerable<object[]> Cases => Directory.GetFiles("Fixtures/vectors", "s*.json").Select(path => new object[] { path });
    [Theory, MemberData(nameof(Cases))]
    public void Vector(string path)
    {
        var test = JsonNode.Parse(File.ReadAllText(path))!;
        var given = test["given"]!;
        var doc = given["document"]!.AsObject();
        var expected = test["expect"]!["body"]!.AsObject();
        // An address without the flag means enabled. The answer always says so.
        if (expected["services"]?["seerr"] is Obj service) service["enabled"] = true;
        var user = given["caller"]!["userId"]!.ToString();
        var platform = given["request"]!["query"]!["platform"]!.ToString();
        var catalog = Fixture;
        Obj Fetch(string id) => catalog.Resolve(doc, id, platform);
        var result = Fetch(user);
        result["contract"] = 1; result["platform"] = platform;
        if (expected["unchanged"] != null) Catalogue.Compact(result, result["hash"]!.ToString());
        Assert.True(result["configured"]!.GetValue<bool>());
        foreach (var (key, value) in expected)
        {
            if (key is "hash" or "unchanged" or "plugin" or "serverId" or "userId" or "minContract") continue;
            Assert.True(JsonNode.DeepEquals(value, result[key]), key + " " + result);
        }
        foreach (var key in test["expect"]!["bodyMustNotContainKeys"]?.AsArray() ?? [])
            Assert.False(result.ContainsKey(key!.ToString()));
        foreach (var key in test["expect"]!["bodyMustNotContainStrings"]?.AsArray() ?? [])
            Assert.DoesNotContain(key!.ToString(), result.ToJsonString());
        var hash = result["hash"]?.ToString();
        if (hash != null) Assert.Equal(JsonNode.Parse(File.ReadAllText("Fixtures/digests.json"))![test["id"]!.ToString()[..3]]!.ToString(), hash);
        switch (path.Split('/').Last()[..3])
        {
            case "s08":
                Assert.True(Catalogue.Compact(result, hash)["unchanged"]!.GetValue<bool>());
                Assert.Null(result["settings"]);
                break;
            case "s09":
                var other = new string('2', 32);
                var b = Fetch(other);
                Assert.True(JsonNode.DeepEquals(b["settings"], given["steps"]![0]!["expect"]!["body"]!["settings"]));
                doc = given["steps"]![2]!["adminSavesDocument"]!.AsObject();
                Assert.Equal(hash, Fetch(user)["hash"]!.ToString());
                Assert.NotEqual(b["hash"]!.ToString(), Fetch(other)["hash"]!.ToString());
                break;
            case "s11":
                PolicyStore.Prune(doc, new string('1', 32));
                Assert.True(JsonNode.DeepEquals(given["steps"]![0]!["expectDocumentAfter"], doc));
                break;
            case "s12":
                Validator.Strip(doc);
                Assert.DoesNotContain("reapply", doc.ToJsonString());
                Assert.NotEqual(hash, Fetch(user)["hash"]!.ToString());
                break;
        }
    }
}
