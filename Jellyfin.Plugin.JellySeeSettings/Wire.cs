global using System.Text;
global using System.Text.Json;
global using System.Text.Json.Nodes;
global using System.Text.RegularExpressions;
global using Obj = System.Text.Json.Nodes.JsonObject;
using System.Security.Cryptography;

namespace Jellyfin.Plugin.JellySeeSettings;

internal sealed class Fault(int status, string error, Obj? extra = null) : Exception(error)
{
    public int Status => status;
    public Obj Body => new Obj { ["error"] = Message, ["message"] = Message.Replace('_', ' ') }.Merge(extra);
}

internal static class Wire
{
    public static Obj Merge(this Obj obj, JsonNode? other)
    {
        if (other is Obj fields)
            foreach (var (k, v) in fields) obj[k] = v?.DeepClone();
        return obj;
    }

    public static string? Str(this JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    public static bool On(this JsonNode? n) => n is JsonValue v && v.TryGetValue<bool>(out var b) && b;
    public static bool Matches(this string? s, string pattern) => s != null && Regex.IsMatch(s, @"\A(?:" + pattern + @")\z", RegexOptions.CultureInvariant);
    public static string Tag(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes))[..32];
    public static Obj Read(byte[] bytes)
    {
        var root = JsonNode.Parse(bytes, documentOptions: new JsonDocumentOptions { MaxDepth = 32 })!.AsObject();
        Visit(root); // Materialize every lazy dictionary. Duplicate keys must fail even in ignored fields.
        return root;

        static void Visit(JsonNode? node)
        {
            if (node is Obj o) foreach (var (k, v) in o) Visit(v);
            else if (node is JsonArray a) foreach (var item in a) Visit(item);
            else if (node?.GetValueKind() == JsonValueKind.String) _ = node.Str();
        }
    }

    // Integer-only canonical JSON. The standard writer additionally escapes astral characters.
    public static byte[] Bytes(JsonNode root)
    {
        var b = new StringBuilder();
        Write(root);
        return Encoding.UTF8.GetBytes(b.ToString());
        void Quote(string s)
        {
            b.Append('"');
            foreach (var ch in s)
            {
                if (ch >= ' ' && ch is not ('"' or '\\')) b.Append(ch);
                else b.Append(ch switch
                {
                    '"' => "\\\"",
                    '\\' => "\\\\",
                    '\b' => "\\b",
                    '\f' => "\\f",
                    '\n' => "\\n",
                    '\r' => "\\r",
                    '\t' => "\\t",
                    _ => "\\u" + ((int)ch).ToString("x4")
                });
            }
            b.Append('"');
        }
        void Write(JsonNode? node)
        {
            switch (node)
            {
                case Obj o:
                    b.Append('{');
                    foreach (var (k, v) in o.OrderBy(k => k.Key, StringComparer.Ordinal))
                    {
                        Quote(k); b.Append(':'); Write(v); b.Append(',');
                    }
                    if (o.Count > 0) b.Length--;
                    b.Append('}'); break;
                case JsonArray a:
                    b.Append('[');
                    foreach (var v in a) { Write(v); b.Append(','); }
                    if (a.Count > 0) b.Length--;
                    b.Append(']'); break;
                case null: b.Append("null"); break;
                default:
                    if (node.Str() is string s) Quote(s);
                    else { var raw = node.ToJsonString(); b.Append(raw == "-0" ? "0" : raw); }
                    break;
            }
        }
    }
}
