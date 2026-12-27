namespace Jellyfin.Plugin.JellySeeSettings;

internal static class Disk
{
    public static byte[] Read(string path, int cap = Validator.MaxBytes)
    {
        if (new DirectoryInfo(Path.GetDirectoryName(path)!).LinkTarget != null || new FileInfo(path).LinkTarget != null)
            throw new IOException();
        using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        if (f.Length > cap) throw new IOException();
        var bytes = new byte[(int)f.Length];
        f.ReadExactly(bytes);
        return bytes;
    }

    public static void Write(string path, byte[] bytes, Action? beforeReplace = null)
    {
        var dir = Path.GetDirectoryName(path)!;
        if (Directory.CreateDirectory(dir).LinkTarget != null) throw new IOException();
        var tmp = path + ".tmp." + Guid.NewGuid().ToString("N");
        var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
        if (!OperatingSystem.IsWindows()) options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        try
        {
            using (var f = new FileStream(tmp, options)) { f.Write(bytes); f.Flush(true); }
            beforeReplace?.Invoke();
            try { File.Move(tmp, path, true); }
            catch (IOException) when (OperatingSystem.IsWindows()) { Thread.Sleep(200); File.Move(tmp, path, true); }
        }
        finally { try { File.Delete(tmp); } catch (IOException) { } }
    }
}

internal sealed class PolicyStore
{
    public const string DirectoryName = "JellySeeSettings";
    private readonly string root;
    internal readonly string PathName;
    private readonly Validator validator;
    private readonly Action<bool> marker;
    private bool everSaved;
    private bool uninstalling;
    private byte[]? bytes;
    private Obj? current;
    private readonly Dictionary<(string, string), Obj> cache = new();
    private readonly object gate = new();
    public readonly Catalogue Catalog;
    public bool Writable { get; private set; }
    public Action? BeforeReplace;
    public Action<Obj?, Obj?>? Changed;
    public static Obj Empty() => Wire.Read("""{"format":1,"everyone":{"settings":{},"services":{}},"profiles":[],"people":{},"released":false}"""u8.ToArray());
    public PolicyStore(string configurations, Catalogue catalogue, bool saved, Action<bool> persist)
    {
        root = Path.Combine(configurations, DirectoryName);
        PathName = Path.Combine(root, "policy.json");
        Catalog = catalogue;
        validator = new(catalogue);
        everSaved = saved;
        marker = persist;
        var test = Path.Combine(root, "probe." + Guid.NewGuid().ToString("N"));
        try { Disk.Write(test, []); File.Delete(test); Writable = true; } catch { Writable = false; }
    }

    private string Tag => Wire.Tag(bytes ?? []);
    private void Load()
    {
        try
        {
            var raw = Disk.Read(PathName);
            if (bytes != null && raw.AsSpan().SequenceEqual(bytes)) return;
            var doc = Wire.Read(raw);
            if (doc["format"] is JsonValue v && v.TryGetValue<int>(out var n) && n > 1) throw new Fault(503, "newer_format");
            validator.Check(doc, loading: true);
            if (!everSaved) marker(true);
            everSaved = true;
            bytes = raw;
            current = doc;
            cache.Clear();
        }
        catch (FileNotFoundException) when (!everSaved && !Backups().Any()) { }
        catch (DirectoryNotFoundException) when (!everSaved) { }
        catch (Fault f) when (f.Status == 503) { throw; }
        catch { throw new Fault(503, "store_unreadable"); }
    }

    public Obj Resolve(string user, string platform, Obj? sources = null) => Resolve(user, platform, sources, null, out _);

    /// The proof is taken under the same lock and after loading: no save or uninstall can come between
    /// a managed answer and its proof.
    public Obj Resolve(string user, string platform, Obj? sources, Func<string, string?>? prove, out string? proof)
    {
        lock (gate)
        {
            proof = null;
            if (uninstalling) return Catalogue.Unmanaged("released");
            Load();
            var body = sources != null ? Catalog.Resolve(current, user, platform, sources) : Cached(user, platform).DeepClone().AsObject();
            if (body["managed"].On()) proof = prove?.Invoke(user);
            return body;
        }
    }

    private Obj Cached(string user, string platform) =>
        cache.TryGetValue((user, platform), out var result) ? result : cache[(user, platform)] = Catalog.Resolve(current, user, platform);

    /// What each of these devices would be told now, with one look at the file. Empty when it can't be read.
    public Dictionary<(string User, string Platform), string?> Hashes(IEnumerable<(string User, string Platform)> devices)
    {
        lock (gate)
        {
            try { Load(); } catch (Fault) { return []; }
            return devices.Distinct().ToDictionary(d => d, d => uninstalling ? null : Cached(d.User, d.Platform)["hash"].Str());
        }
    }

    private IEnumerable<string> Backups() => !Directory.Exists(root) ? [] :
        Directory.GetFiles(root, "save-*.json").OrderDescending(StringComparer.Ordinal);
    private IEnumerable<Obj> ReadableBackups()
    {
        foreach (var path in Backups().Take(10))
        {
            Obj item;
            try
            {
                item = Wire.Read(Disk.Read(path, Validator.MaxBytes + 8192));
                if (item["id"].Str() == null || item["tag"].Str() == null || item["doc"] is not Obj doc) continue;
                validator.Check(doc, loading: true);
            }
            catch { continue; }
            yield return item;
        }
    }
    public JsonArray History()
    {
        lock (gate)
        {
            var list = new JsonArray();
            try
            {
                foreach (var item in ReadableBackups())
                {
                    item.Remove("doc");
                    list.Add(item);
                }
            }
            catch { }
            return list;
        }
    }
    private Obj Snapshot()
    {
        var doc = (current ?? Empty()).DeepClone().AsObject();
        doc["etag"] = Tag;
        doc["configured"] = current != null;
        doc["writable"] = Writable;
        return doc;
    }
    public Obj Document()
    {
        lock (gate) { Load(); return Snapshot(); }
    }

    private void Match(string? match, bool broken)
    {
        if (string.IsNullOrWhiteSpace(match)) throw new Fault(428, "precondition_required");
        if (broken && match == "*") return;
        var tags = match.Split(',').Select(m => m.Trim().Replace("W/", "").Trim('"')).ToHashSet();
        if (!broken && tags.Contains(Tag)) return;
        var extra = new Obj { ["etag"] = Tag, ["changed"] = new JsonArray() };
        // The never-saved document has a stable tag but no on-disk backup.
        var prior = tags.Contains(Wire.Tag([])) ? Empty() :
            ReadableBackups().FirstOrDefault(b => tags.Contains(b["tag"].Str()!))?["doc"];
        if (prior == null || broken) extra["unknownBase"] = true;
        else
        {
            var paths = Diff(prior, current ?? Empty(), "").Where(p => !p.StartsWith('_')).Take(257).ToList();
            extra["changed"] = JsonSerializer.SerializeToNode(paths.Take(256));
            if (paths.Count > 256) extra["truncated"] = true;
        }
        throw new Fault(412, "stale_document", extra);
    }

    private static IEnumerable<string> Diff(JsonNode? a, JsonNode? b, string path)
    {
        if (JsonNode.DeepEquals(a, b)) yield break;
        if (a is JsonArray ar && b is JsonArray br && path == "profiles")
        {
            a = new Obj(ar.Select(p => KeyValuePair.Create<string, JsonNode?>(p!["id"].Str()!, p.DeepClone() as JsonNode)));
            b = new Obj(br.Select(p => KeyValuePair.Create<string, JsonNode?>(p!["id"].Str()!, p.DeepClone() as JsonNode)));
        }
        if (a is Obj left && b is Obj right)
        {
            foreach (var k in left.Select(x => x.Key).Union(right.Select(x => x.Key)))
                foreach (var child in Diff(left[k], right[k], path.Length == 0 ? k : path + "." + k)) yield return child;
        }
        else yield return path;
    }

    public Obj Save(string? match, string actor, string action, Obj input, HashSet<string>? users = null)
    {
        lock (gate)
        {
            var broken = false;
            try { Load(); }
            catch (Fault f) when (f.Message == "store_unreadable" &&
                (action is "restore" or "review" or "import" || action == "release" && input["released"].On()))
            { broken = true; }
            Match(match, broken);
            if (uninstalling) throw new Fault(503, "uninstalling");
            var next = (broken ? Empty() : current ?? Empty()).DeepClone().AsObject();
            var released = next["released"].On();
            switch (action)
            {
                case "release":
                    if (input["released"]?.GetValueKind() is not (JsonValueKind.True or JsonValueKind.False)) throw new Fault(400, "bad_json");
                    next["released"] = input["released"].On();
                    break;
                case "patch": validator.Patch(next, input); break;
                case "restore":
                case "review":
                    var backup = ReadableBackups().FirstOrDefault(b => input["id"] == null || b["id"].Str() == input["id"].Str())
                        ?? throw new Fault(404, "no_backup");
                    next = backup["doc"]!.DeepClone().AsObject();
                    break;
                default:
                    next = input.DeepClone().AsObject();
                    foreach (var k in new[] { "etag", "configured", "writable" }) next.Remove(k);
                    if (current != null && !broken) Preserve(current, next);
                    break;
            }
            if (action is "import" or "restore" or "review")
            {
                Validator.Strip(next);
                if (users != null && next["people"] is Obj people)
                    foreach (var id in people.Select(x => x.Key).Except(users).ToArray()) people.Remove(id);
            }
            if (action != "release") next["released"] = released;
            validator.Check(next, broken ? null : current);
            if (action == "review") { next["etag"] = broken ? "*" : Tag; return next; }
            Commit(next, actor, broken);
            return Snapshot();
        }
    }

    private static void Preserve(Obj old, Obj next)
    {
        static void Extras(Obj from, Obj to, params string[] known)
        {
            foreach (var (k, v) in from)
                if (!known.Contains(k) && !to.ContainsKey(k)) to[k] = v?.DeepClone();
        }
        Extras(old, next, "everyone", "profiles", "people", "services", "newUserProfileId", "released", "format");
        void Layer(JsonNode? before, JsonNode? after)
        {
            if (before is not Obj a || after is not Obj b) return;
            Extras(a, b, "settings", "services", "unlisted", "name", "id");
            if (a["settings"] is Obj prior && b["settings"] is Obj entries)
                foreach (var (id, node) in prior)
                    if (node is Obj rule && entries[id] is Obj update) Extras(rule, update, "mode", "value", "reapply");
        }
        Layer(old["everyone"], next["everyone"]);
        if (next["profiles"] is JsonArray profiles)
            foreach (var p in profiles.OfType<Obj>()) Layer(old["profiles"]!.AsArray().FirstOrDefault(x => x!["id"].Str() == p["id"].Str()), p);
        if (next["people"] is Obj people)
            foreach (var (id, p) in people)
                if (p is Obj record && old["people"]![id] is Obj before)
                {
                    Extras(before, record, "managed", "profileId", "overrides");
                    Layer(before["overrides"], record["overrides"]);
                }
    }

    private void Commit(Obj next, string actor, bool broken = false)
    {
        var raw = Wire.Bytes(next);
        var old = current;
        var first = !everSaved;
        string? staged = null;
        try
        {
            if (current != null && !broken)
            {
                var id = DateTime.UtcNow.Ticks + "-" + Guid.NewGuid().ToString("N");
                staged = Path.Combine(root, "save-" + id + ".json");
                var item = new Obj
                {
                    ["id"] = id,
                    ["date"] = current["_savedAt"]?.DeepClone(),
                    ["actor"] = current["_actor"]?.DeepClone(),
                    ["tag"] = Tag,
                    ["doc"] = current.DeepClone()
                };
                Disk.Write(staged, Wire.Bytes(item));
            }
            next["_actor"] = actor;
            next["_savedAt"] = DateTime.UtcNow.ToString("O");
            raw = Wire.Bytes(next);
            if (raw.Length > Validator.MaxBytes) throw new Fault(413, "too_large");
            // Never replace a readable file by one that can't be read back, now or from a backup.
            try { Wire.Read(Wire.Bytes(new Obj { ["doc"] = next.DeepClone() })); }
            catch (JsonException) { throw Validator.Invalid("document", "too_deep"); }
            Disk.Write(PathName, raw, () =>
            {
                BeforeReplace?.Invoke();
                // A damaged file may still be repaired by hand.
                if (broken && File.Exists(PathName)) File.Move(PathName, Path.Combine(root, "damaged-" + DateTime.UtcNow.Ticks + ".json"));
                if (first) marker(true);
            });
        }
        catch (Exception ex)
        {
            try { if (staged != null) File.Delete(staged); if (first) marker(false); } catch { }
            if (ex is Fault) throw;
            Writable = false;
            throw new Fault(507, "store_write_failed");
        }
        everSaved = Writable = true;
        bytes = raw;
        current = next;
        cache.Clear();
        try { foreach (var file in Backups().Skip(10)) File.Delete(file); } catch { }
        try { Changed?.Invoke(old, next); } catch { }
    }

    public static void Prune(Obj doc, string user) => doc["people"]!.AsObject().Remove(user);
    public void Cleanup(Dictionary<string, string> deleted)
    {
        lock (gate)
        {
            Load();
            if (current == null) return;
            var next = current.DeepClone().AsObject();
            var archive = next["_removed"] as JsonArray ?? new JsonArray();
            foreach (var item in archive.ToArray())
                if (!DateTime.TryParse(item?["date"].Str(), out var when) || when < DateTime.UtcNow.AddDays(-30)) archive.Remove(item);
            foreach (var (id, name) in deleted)
            {
                if (next["people"]![id] is not Obj entry) continue;
                archive.Add(new Obj { ["name"] = name, ["date"] = DateTime.UtcNow.ToString("O"), ["person"] = entry.DeepClone() });
                Prune(next, id);
            }
            if (archive.Count > 0) next["_removed"] = archive;
            if (!JsonNode.DeepEquals(next, current)) Commit(next, "Jellyfin");
        }
    }

    public void Uninstall()
    {
        lock (gate)
        {
            uninstalling = true;
            try
            {
                Load();
                // Never set up: there is nobody to release, and a reinstall starts with the first steps.
                if (current == null) return;
                var next = current.DeepClone().AsObject();
                next["released"] = true;
                Commit(next, "Jellyfin");
            }
            catch { Changed?.Invoke(current, new Obj { ["released"] = true }); }
        }
    }
}
