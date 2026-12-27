using System.Security.Cryptography;
namespace Jellyfin.Plugin.JellySeeSettings;

internal sealed class Catalogue
{
    public const bool PushHint = true;
    public readonly Obj Data;
    public readonly Dictionary<string, Obj> Items;
    private readonly bool push;
    public static Catalogue Embedded()
    {
        using var stream = typeof(Catalogue).Assembly.GetManifestResourceStream(typeof(Catalogue), "Catalogue.json")!;
        using var buffer = new MemoryStream();
        stream.CopyTo(buffer);
        return new Catalogue(buffer.ToArray(), PushHint);
    }

    public Catalogue(byte[] bytes, bool push)
    {
        this.push = push;
        Data = Wire.Read(bytes);
        Data["hash"] = Convert.ToHexStringLower(SHA256.HashData(bytes));
        Items = Data["settings"]!.AsArray().Select(i => i!.AsObject()).ToDictionary(i => i["id"]!.Str()!);
    }

    public static string Platform(string? value) => value switch
    {
        null or "" => throw new Fault(400, "bad_platform"),
        "tvos" or "ipados" => value,
        _ => "ios"
    };

    public static Obj Compact(Obj body, string? known)
    {
        if (known != null && body["hash"].Str() == known)
        {
            foreach (var k in new[] { "settings", "services", "unlisted", "features" }) body.Remove(k);
            body["unchanged"] = true;
        }
        return body;
    }

    public static Obj Unmanaged(string reason) => new() { ["managed"] = false, ["configured"] = reason != "neverSaved", ["reason"] = reason };

    /// A limit has to limit something, and some switches may only be locked off.
    internal static bool Lockable(Obj item, JsonNode? value) => item["class"].Str() != "defaultOnly" &&
        (item["ceiling"].On() ? value is JsonValue v && v.TryGetValue<double>(out var limit) && limit > 0 :
            item["class"].Str() != "offOnly" || value?.GetValueKind() == JsonValueKind.False);

    public Obj Resolve(Obj? doc, string user, string platform, Obj? sources = null)
    {
        if (doc == null) return Unmanaged("neverSaved");
        if (doc["released"].On()) return Unmanaged("released");
        var person = doc["people"]![user];
        if (person?["managed"]?.GetValueKind() == JsonValueKind.False) return Unmanaged("notManaged");
        var pid = (person == null ? doc["newUserProfileId"] : person["profileId"]).Str();
        var profile = doc["profiles"]!.AsArray().FirstOrDefault(p => p!["id"].Str() == pid);
        var settings = new Obj();
        var services = new Obj();
        var unlisted = "user";
        var origin = "everyone";
        var overrides = person?["overrides"];
        // Lock-all covers what wider layers say too: their value is locked, and their free choices end.
        var lockAll = new[] { doc["everyone"], profile, overrides }.Select(l => l?["unlisted"].Str()).ToList();
        var last = lockAll.FindLastIndex(m => m != null);
        var tightened = last >= 0 && lockAll[last] == "locked" ? last : 0;
        Layer(0, doc["everyone"], "everyone", doc["services"]);
        Layer(1, profile, pid ?? "");
        Layer(2, overrides, user, null, overrides?["settings"] == null);
        if (unlisted == "locked")
        {
            foreach (var (key, item) in Items)
            {
                if (settings.ContainsKey(key) || !Applies(item) || item["class"].Str() == "notManageable") continue;
                var value = item["appDefault"]?[platform] ?? (platform == "ipados" ? item["appDefault"]?["ios"] : null);
                var allow = item["ceiling"].On() || item["class"].Str() == "defaultOnly" ||
                    (item["class"].Str() == "offOnly" && value.On());
                // Absent app defaults (e.g. an optional language) are locked by unlisted itself.
                if (value == null && !allow) continue;
                settings[key] = allow ? new Obj { ["mode"] = "user" } : new Obj { ["mode"] = "enforced", ["value"] = value!.DeepClone() };
                if (sources != null) sources[key] = origin;
            }
        }
        var body = new Obj
        {
            ["contract"] = 1,
            ["platform"] = platform,
            ["unlisted"] = unlisted,
            ["settings"] = settings,
            ["services"] = services,
            ["features"] = push ? new JsonArray("applied", "push.generalCommand") : new JsonArray("applied")
        };
        body["hash"] = Wire.Tag(Wire.Bytes(body));
        body["managed"] = true;
        body["configured"] = true;
        return body;

        bool Applies(Obj item) => item["appliesOn"] is not JsonArray apps || apps.Any(n => n.Str() == platform);
        void Tighten(string key, string name)
        {
            if (!Items.TryGetValue(key, out var item)) return;
            var rule = settings[key]!;
            // Dropped here, it is locked at the app's value with everything else that is not listed.
            if (rule["mode"].Str() == "user") settings.Remove(key);
            else if (rule["mode"].Str() == "default" && Lockable(item, rule["value"]))
            {
                settings[key] = new Obj { ["mode"] = "enforced", ["value"] = rule["value"]!.DeepClone() };
                if (sources != null) sources[key] = name;
            }
        }
        void Layer(int index, JsonNode? layer, string name, JsonNode? service = null, bool flat = false)
        {
            if (index == tightened && index > 0) foreach (var key in settings.Select(x => x.Key).ToArray()) Tighten(key, name);
            if (layer == null) return;
            if (layer["unlisted"].Str() is string mode) { unlisted = mode; origin = name; }
            if ((layer["services"]?["seerr"] ?? service?["seerr"]) is Obj seerr)
            {
                if (seerr["off"].On() || seerr["enabled"]?.GetValueKind() == JsonValueKind.False) services["seerr"] = new Obj { ["enabled"] = false };
                else
                {
                    services["seerr"] = seerr.DeepClone();
                    services["seerr"]!["enabled"] = true;
                }
            }
            if ((flat ? layer : layer["settings"]) is not Obj entries) return;
            foreach (var (key, entry) in entries)
            {
                if (Items.TryGetValue(key, out var item) && (!Applies(item) || item["class"].Str() == "notManageable")) continue;
                settings[key] = entry!.DeepClone();
                if (sources != null) sources[key] = name;
            }
        }
    }
}
