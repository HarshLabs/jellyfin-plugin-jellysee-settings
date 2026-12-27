namespace Jellyfin.Plugin.JellySeeSettings;

internal sealed class Validator(Catalogue catalogue)
{
    public const int MaxBytes = 1 << 20;
    public static void Strip(JsonNode? node)
    {
        if (node is Obj o)
        {
            o.Remove("reapply");
            foreach (var (_, v) in o) Strip(v);
        }
        else if (node is JsonArray a) foreach (var item in a) Strip(item);
    }

    public static Fault Invalid(string path, string code) => new(422, "invalid_document", new Obj
    {
        ["problems"] = new JsonArray(new Obj { ["path"] = path, ["code"] = code })
    });

    public void Check(Obj doc, Obj? old = null, bool loading = false)
    {
        if (doc["format"]?.ToJsonString() != "1" || doc["released"]?.GetValueKind() is not (JsonValueKind.True or JsonValueKind.False)
            || doc["everyone"] is not Obj || doc["profiles"] is not JsonArray profiles ||
            doc["people"] is not Obj people) throw Invalid("document", "wrong_type");
        if (profiles.Count > 64 || people.Count > 2000) throw Invalid("document", "too_many");
        if (Wire.Bytes(doc).Length > MaxBytes) throw new Fault(413, "too_large");
        var ids = new HashSet<string>();
        if (doc.ContainsKey("services")) Services(doc["services"], "services"); // Older format 1 exports.
        Layer(doc["everyone"]!, old?["everyone"], "everyone");
        foreach (var p in profiles)
        {
            if (p is not Obj || !p["id"].Str().Matches("[a-z0-9-]{1,32}") ||
                p["name"].Str() is not { Length: > 0 and <= 64 }) throw Invalid("profiles", "wrong_type");
            var id = p["id"].Str()!;
            if (!ids.Add(id)) throw Invalid("profiles", "duplicate_profile");
            Layer(p, old?["profiles"]?.AsArray().FirstOrDefault(x => x!["id"].Str() == id), "profiles." + id);
        }
        void Reference(JsonNode parent, string key)
        {
            if (parent.AsObject().ContainsKey(key) && !ids.Contains(parent[key].Str() ?? ""))
                throw Invalid(key, "unknown_profile");
        }
        Reference(doc, "newUserProfileId");
        foreach (var (id, person) in people)
        {
            var path = "people." + id;
            if (!id.Matches("[0-9a-f]{32}")) throw Invalid(path, "bad_user_id");
            if (person is not Obj record || record["overrides"] is not Obj layer ||
                (record.ContainsKey("managed") && record["managed"]?.GetValueKind() is not (JsonValueKind.True or JsonValueKind.False)))
                throw Invalid(path, "wrong_type");
            Reference(record, "profileId");
            Layer(layer, old?["people"]?[id]?["overrides"], path + ".overrides");
        }
        if (!loading) CheckResolvedSize(doc);

        void Layer(JsonNode layer, JsonNode? prior, string path)
        {
            if (layer["settings"] is not Obj settings || (layer.AsObject().ContainsKey("unlisted") && layer["unlisted"].Str() is not ("user" or "locked")))
                throw Invalid(path, "wrong_type");
            if (layer.AsObject().ContainsKey("services")) Services(layer["services"], path + ".services");
            if (settings.Count > 512) throw Invalid(path, "too_many");
            foreach (var (id, node) in settings)
            {
                var key = path + ".settings." + id;
                if (node is not Obj entry || entry["mode"].Str() == null) throw Invalid(key, "wrong_type");
                var mode = entry["mode"].Str();
                if (mode is "default" or "enforced" && entry["value"] == null)
                    throw Invalid(key, entry.ContainsKey("value") ? "null_value" : "missing_value");
                if (loading || JsonNode.DeepEquals(prior?["settings"]?[id], entry)) continue;
                if (!catalogue.Items.TryGetValue(id, out var item))
                {
                    if (mode == "user" && id.Matches("[A-Za-z0-9.]{1,96}") && entry.Count == 1) continue;
                    throw Invalid(key, "unknown_setting");
                }
                var kind = item["class"].Str();
                if (kind == "notManageable") throw Invalid(key, "not_manageable");
                if (entry.ContainsKey("reapply"))
                {
                    if (item["deviceScoped"].On()) throw Invalid(key, "reapply_on_device_scoped");
                    if (mode != "default" || !entry["reapply"].Str().Matches("[a-f0-9]{6,32}")) throw Invalid(key, "wrong_type");
                }
                if (mode == "user")
                {
                    if (entry.ContainsKey("value")) throw Invalid(key, "value_with_user_mode");
                    continue;
                }
                if (mode is not ("enforced" or "default")) throw Invalid(key, "wrong_type");
                if (kind == "defaultOnly" && mode == "enforced" || kind == "offOnly" && (mode != "enforced" || entry["value"]!.On()))
                    throw Invalid(key, "not_lockable");
                Value(item, entry["value"]!, key);
            }
        }
    }

    private void CheckResolvedSize(Obj doc)
    {
        // Check dormant profiles and unmanaged people too. Skip repeated inherited results.
        var copy = doc.DeepClone().AsObject();
        copy["released"] = false;
        const string probe = "_";
        var people = copy["people"]!.AsObject();
        var seen = new HashSet<string>();
        foreach (var (id, person) in people.ToList())
        {
            person!["managed"] = true;
            if (person["overrides"]!.AsObject().Count == 1 && person["overrides"]!["settings"]!.AsObject().Count == 0 &&
               !seen.Add(person["profileId"].Str() ?? "")) continue;
            Check(id);
        }
        foreach (var profile in copy["profiles"]!.AsArray().Append(null))
        {
            people[probe] = new Obj { ["profileId"] = profile?["id"]?.DeepClone() };
            Check(probe);
        }
        void Check(string id)
        {
            foreach (var platform in new[] { "ios", "ipados", "tvos" })
                if (Wire.Bytes(catalogue.Resolve(copy, id, platform)).Length > 64512) throw Invalid("settings", "too_many");
        }
    }

    private static void Value(Obj item, JsonNode value, string key)
    {
        if (Wire.Bytes(value).Length > 8192) throw Invalid(key, "too_long");
        Bounds(value, 0);
        var valid = item["type"].Str() switch
        {
            "bool" => value.GetValueKind() is JsonValueKind.True or JsonValueKind.False,
            "int" => value.GetValueKind() == JsonValueKind.Number,
            "string" => value.Str() != null,
            "enum" => item["cases"] is JsonArray cases && cases.Any(c => JsonNode.DeepEquals(c!["value"], value)),
            "stringList" => value is JsonArray list && list.All(x => x.Str() != null),
            "object" => value is Obj,
            _ => false
        };
        if (!valid) throw Invalid(key, item["type"].Str() == "enum" ? "unknown_case" : "wrong_type");
        if (item["type"].Str() == "int")
        {
            var n = long.Parse(value.ToString());
            var min = item["min"]?.GetValue<long>() ?? -9007199254740991;
            if (n < min || n > (item["max"]?.GetValue<long>() ?? 9007199254740991) ||
               item["step"]?.GetValue<long>() is > 0 and var step && (n - min) % step != 0) throw Invalid(key, "out_of_range");
        }
        if (item["type"].Str() == "object" && item["cases"] is JsonArray rows)
        {
            if (value["v"]?.ToJsonString() != "1" || value["rows"] is not JsonArray list ||
                list.Any(row => row.Str() == null || !rows.Any(r => r!["value"].Str() == row.Str())) ||
                list.Select(row => row.Str()).Distinct().Count() != list.Count)
                throw Invalid(key, "unknown_case");
        }
        void Bounds(JsonNode? n, int depth)
        {
            if (n == null) throw Invalid(key, "null_value");
            if (depth > 6 || n.Str() is string s && Encoding.UTF8.GetByteCount(s) > 2048) throw Invalid(key, "too_long");
            if (n.GetValueKind() == JsonValueKind.Number &&
                (!long.TryParse(n.ToJsonString(), out var i) || i is < -9007199254740991 or > 9007199254740991)) throw Invalid(key, "fraction");
            if (n is Obj o) foreach (var (_, child) in o) Bounds(child, depth + 1);
            if (n is JsonArray a)
            {
                if (a.Count > 128) throw Invalid(key, "too_many");
                foreach (var child in a) Bounds(child, depth + 1);
            }
        }
    }

    private static void Services(JsonNode? services, string path)
    {
        if (services is not Obj obj) throw Invalid(path, "wrong_type");
        if (!obj.ContainsKey("seerr")) return;
        if (obj["seerr"] is not Obj seerr) throw Invalid(path, "wrong_type");
        if (seerr.ContainsKey("enabled") && seerr["enabled"]?.GetValueKind() is not (JsonValueKind.False or JsonValueKind.True))
            throw Invalid(path, "wrong_type");
        var hidden = seerr["off"].On() || seerr["enabled"]?.GetValueKind() == JsonValueKind.False;
        if ((!hidden || seerr.ContainsKey("urlMode")) && seerr["urlMode"].Str() is not ("default" or "enforced") ||
            seerr.ContainsKey("autoSignIn") && seerr["autoSignIn"].Str() is not ("quickConnect" or "off"))
            throw Invalid(path, "wrong_type");
        if (hidden && !seerr.ContainsKey("urls")) return;
        if (seerr["urls"] is not JsonArray urls || urls.Count > 2 || !hidden && urls.Count == 0)
            throw Invalid(path, "bad_url");
        foreach (var node in urls)
        {
            var s = node.Str();
            if (s is not { Length: > 0 and <= 2048 } || Encoding.UTF8.GetByteCount(s) > 2048 || s.Any(char.IsWhiteSpace) || s.IndexOfAny(['@', '?', '#', '\\']) >= 0 ||
               !Uri.TryCreate(s, UriKind.Absolute, out var url) || url.Scheme is not ("https" or "http") ||
               url.UserInfo.Length > 0 || url.Host.Length == 0) throw Invalid(path, "bad_url");
        }
    }

    public void Patch(Obj doc, Obj patch)
    {
        if (patch["ops"] is not JsonArray ops || ops.Count is < 1 or > 256) throw Invalid("ops", "too_many");
        var everyone = doc["everyone"]!;
        var profiles = doc["profiles"]!.AsArray().ToDictionary(p => p!["id"].Str()!, p => p!);
        var people = doc["people"]!.AsObject();
        var problems = new JsonArray();
        foreach (var op in ops)
        {
            if (op is not Obj o || o["path"].Str() is not string path) throw Invalid("ops", "wrong_type");
            var m = Regex.Match(path, @"\A(everyone|profiles\.([a-z0-9-]{1,32})|people\.([a-f0-9]{32})\.overrides)\.settings\.(.+)\z");
            if (!m.Success) throw Invalid(path, "wrong_type");
            var id = m.Groups[4].Value;
            void Refuse(string code) => problems.Add(new Obj { ["path"] = path, ["id"] = id, ["code"] = code });
            if (!catalogue.Items.TryGetValue(id, out var item)) { Refuse("unknown_setting"); continue; }
            if (item["class"].Str() == "notManageable") { Refuse("not_manageable"); continue; }
            if (o["remove"].On() || o["set"] is not Obj entry || entry["mode"].Str() != "default" ||
                entry.ContainsKey("reapply") || item["class"].Str() == "offOnly")
            {
                Refuse("default_only");
                continue;
            }

            var layer = everyone;
            JsonNode? profile = null;
            if (m.Groups[2].Success)
            {
                profile = profiles.GetValueOrDefault(m.Groups[2].Value);
                if (profile == null) { Refuse("unknown_profile"); continue; }
                layer = profile;
            }
            if (m.Groups[3].Success)
            {
                var user = m.Groups[3].Value;
                if (people[user] == null)
                {
                    people[user] = new Obj { ["overrides"] = new Obj { ["settings"] = new Obj() } };
                    if (doc["newUserProfileId"] != null) people[user]!["profileId"] = doc["newUserProfileId"]!.DeepClone();
                }
                profile = ProfileOf(people[user]!);
                layer = people[user]!["overrides"]!;
            }

            // What holds here now: an explicit lock, or a lock-all that no rule beside or below it excepts.
            List<JsonNode?> chain = layer == everyone ? [everyone] : layer == profile ? [everyone, profile] : [everyone, profile, layer];
            var at = chain.FindLastIndex(l => l?["settings"]![id] != null);
            var last = chain.FindLastIndex(l => l?["unlisted"] != null);
            var rule = at < 0 ? null : chain[at]!["settings"]![id];
            var covered = at < last && chain[last]!["unlisted"].Str() == "locked" &&
                (!item["ceiling"].On() && item["class"].Str() != "defaultOnly" || rule?["mode"].Str() == "default" && Catalogue.Lockable(item, rule["value"]));
            if (rule?["mode"].Str() == "enforced" || covered) { Refuse("locked"); continue; }
            layer["settings"]![id] = entry.DeepClone();
        }
        if (problems.Count > 0) throw new Fault(422, "invalid_document", new Obj { ["problems"] = problems });

        JsonNode? ProfileOf(JsonNode person) => profiles.GetValueOrDefault(person["profileId"].Str() ?? "");
    }
}
