using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Serialization;
using Microsoft.Extensions.Logging.Abstractions;
namespace Jellyfin.Plugin.JellySeeSettings.Tests;

public sealed class FarewellTests : IDisposable
{
    private readonly string root = Directory.CreateTempSubdirectory().FullName;
    private static readonly Guid Mia = new(new string('1', 32)), Sam = new(new string('2', 32));
    public void Dispose() => Directory.Delete(root, true);

    public class Fake : DispatchProxy
    {
        public Func<MethodInfo, object?[], object?> Answer = (_, _) => null;
        protected override object? Invoke(MethodInfo? method, object?[]? args) => Answer(method!, args!);
        public static T Make<T>(Func<MethodInfo, object?[], object?> answer) where T : class
        {
            var made = Create<T, Fake>();
            ((Fake)(object)made).Answer = answer;
            return made;
        }
    }

    private string Xml => Path.Combine(root, "Jellyfin.Plugin.JellySeeSettings.xml");

    /// As after a server start: everything is read from disk again.
    private Plugin Start(Dictionary<Guid, string> notes, Guid? broken = null, bool saved = true)
    {
        if (saved && !File.Exists(Xml)) File.WriteAllText(Xml, "<PluginConfiguration><EverSaved>true</EverSaved></PluginConfiguration>");
        var paths = Fake.Make<IApplicationPaths>((m, _) => m.ReturnType == typeof(string) ? root : null);
        var xml = Fake.Make<IXmlSerializer>((m, args) =>
        {
            if (m.Name != nameof(IXmlSerializer.DeserializeFromFile)) return null;
            using var file = File.OpenRead((string)args[1]!);
            return new System.Xml.Serialization.XmlSerializer((Type)args[0]!).Deserialize(file);
        });
        var plugin = new Plugin(paths, xml);
        var users = Fake.Make<IUserManager>((_, _) => new[] { Mia, Sam });
        var preferences = Fake.Make<IDisplayPreferencesManager>((m, args) =>
        {
            var user = (Guid)args[0]!;
            Assert.Equal((Guid.Empty, "JellySeeSettings"), ((Guid)args[1]!, (string)args[2]!));
            if (m.Name == nameof(IDisplayPreferencesManager.ListCustomItemDisplayPreferences))
                return notes.TryGetValue(user, out var note) ? new Dictionary<string, string?> { ["release"] = note } : new();
            Assert.Equal(nameof(IDisplayPreferencesManager.SetCustomItemDisplayPreferences), m.Name);
            if (user == broken) throw new IOException();
            notes[user] = ((Dictionary<string, string?>)args[3]!)["release"]!;
            return null;
        });
        new Farewell(users, preferences, NullLogger<Farewell>.Instance).StartAsync(default).Wait();
        return plugin;
    }

    /// What the app does with a note.
    private static bool Opens(Dictionary<Guid, string> notes, Guid user, string proof) =>
        notes.TryGetValue(user, out var note) && note.Split(' ').Any(word => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(word))) == proof);
    private static string Proof(Plugin plugin, Guid user) => plugin.Proof(user.ToString("N"))!;

    [Fact]
    public void TheNoteOpensOnlyItsOwnPersonsLocks()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes);
        var proof = Proof(plugin, Mia);
        Assert.Equal(proof, Proof(Start(notes), Mia));
        Assert.Empty(notes);
        plugin = Start(notes);
        plugin.OnUninstalling();
        Assert.True(Opens(notes, Mia, proof) && !Opens(notes, Sam, proof));
        // An answer still on its way out carries a proof that the note opens.
        Assert.Equal(proof, Proof(plugin, Mia));
    }

    [Fact]
    public void ManagingAgainEndsTheOldNote()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes);
        var proof = Proof(plugin, Mia);
        var backup = File.ReadAllText(Xml);
        plugin.OnUninstalling();
        // Windows can bring an uninstalled plugin back at the next start.
        Start(notes).OnUninstalling();
        Assert.Single(notes[Mia].Split(' '));
        var next = Proof(Start(notes), Mia);
        Assert.False(Opens(notes, Mia, next));
        Assert.Equal(next, Proof(Start(notes), Mia));
        // The settings file comes back from a backup made before the uninstall, and one person tidied up.
        File.WriteAllText(Xml, backup);
        notes.Remove(Mia);
        Assert.NotEqual(proof, Proof(Start(notes), Mia));
    }

    [Fact]
    public void AnUninstallUsesItsSecretUpWhateverHappensToTheNotes()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes);
        var proof = Proof(plugin, Mia);
        plugin.OnUninstalling();
        // Jellyfin's database comes back from a backup made before the uninstall, and later the notes return.
        var written = new Dictionary<Guid, string>(notes);
        notes.Clear();
        var next = Proof(Start(notes), Mia);
        Assert.NotEqual(proof, next);
        Assert.False(Opens(written, Mia, next));
    }

    [Fact]
    public void AManagedAnswerNeverComesWithoutItsProof()
    {
        // The plugin's own settings file is lost, the policy is still there.
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes, saved: false);
        Directory.CreateDirectory(Path.Combine(root, PolicyStore.DirectoryName));
        File.WriteAllBytes(plugin.Store.PathName, Wire.Bytes(PolicyStore.Empty()));
        var user = Mia.ToString("N");
        var body = plugin.Store.Resolve(user, "ios", null, plugin.Proof, out var proof);
        Assert.True(body["managed"].On());
        Assert.NotNull(proof);
        plugin.OnUninstalling();
        Assert.True(Opens(notes, Mia, proof));
        Assert.Equal("released", plugin.Store.Resolve(user, "ios", null, plugin.Proof, out proof)["reason"].Str());
        Assert.Null(proof);
    }

    [Fact]
    public void ADeviceThatMissedTwoUninstallsIsStillFreed()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes);
        var first = Proof(plugin, Mia);
        plugin.OnUninstalling();
        plugin = Start(notes);
        var second = Proof(plugin, Mia);
        plugin.OnUninstalling();
        Assert.True(Opens(notes, Mia, first) && Opens(notes, Mia, second));
    }

    [Fact]
    public void AnUnwritableFileStopsNeitherTheNotesNorIsAnOldSecretUsedAgain()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes);
        var proof = Proof(plugin, Mia);
        // Nothing can be renamed into place over a folder.
        var file = File.ReadAllBytes(Xml);
        File.Delete(Xml);
        Directory.CreateDirectory(Xml);
        plugin.OnUninstalling();
        Assert.True(Opens(notes, Mia, proof));
        Directory.Delete(Xml);
        File.WriteAllBytes(Xml, file);
        plugin = Start(notes);
        _ = plugin.Configuration;
        File.Delete(Xml);
        Directory.CreateDirectory(Xml);
        Assert.Null(plugin.Proof(Mia.ToString("N")));
        Directory.Delete(Xml);
    }

    [Fact]
    public void OnePersonsFailureStopsNeitherTheOthersNorTheUninstall()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes, broken: Mia);
        Proof(plugin, Sam);
        plugin.OnUninstalling();
        Assert.Equal(Sam, Assert.Single(notes).Key);
    }

    [Fact]
    public void WithNobodyEverManagedNothingIsKeptOrWritten()
    {
        Dictionary<Guid, string> notes = [];
        var plugin = Start(notes, saved: false);
        Assert.Null(plugin.Proof(Mia.ToString("N")));
        plugin.OnUninstalling();
        Assert.Empty(notes);
    }

    [Fact]
    public void TheAppReadsTheSameProof()
    {
        // The same values are in JellySeeCore's tests.
        Assert.Equal("1ee4cd1d2b3a8b1b00c56ffe179ccf00ad30b494ae4c21d259ea0628e7a2eef3", Farewell.Word("secret", Mia));
        Assert.Equal("782b74cfd5a9b1b024efebe8494132c30939f91548ba1f965c68558045bff138", Farewell.Proof("secret", Mia));
    }
}
