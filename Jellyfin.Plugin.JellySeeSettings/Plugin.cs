using Jellyfin.Data.Events.Users;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Plugins;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using MediaBrowser.Model.Session;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.JellySeeSettings;

public sealed class PluginConfiguration : BasePluginConfiguration
{
    public string InstanceId { get; set; } = Guid.NewGuid().ToString("N");
    public bool EverSaved { get; set; }
    /// Proves an uninstall to devices that were off (see Farewell).
    public string Secret { get; set; } = "";
}

public sealed class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    internal static Plugin Instance { get; private set; } = null!;
    internal PolicyStore Store { get; }
    internal Reports Reports { get; }
    public override string Name => "JellySee Settings";
    public override Guid Id => Guid.Parse("c51d53b2-6df9-4f9a-994b-72ce979b391f");
    public override string Description => "Manage JellySee defaults and locks by person.";
    public Plugin(IApplicationPaths paths, IXmlSerializer serializer) : base(paths, serializer)
    {
        Instance = this;
        Reports = new(paths.PluginConfigurationsPath);
        Store = new(paths.PluginConfigurationsPath, Catalogue.Embedded(), Configuration.EverSaved, saved => Update(c => c.EverSaved = saved));
    }

    internal Farewell? Farewell;
    private readonly object configuring = new();
    private bool hasFreshSecret;

    /// Memory changes only after the disk did.
    private void Update(Action<PluginConfiguration> change)
    {
        lock (configuring)
        {
            var next = Changed(change);
            SaveConfiguration(next);
            Configuration = next;
        }
    }

    private PluginConfiguration Changed(Action<PluginConfiguration> change)
    {
        var next = new PluginConfiguration
        {
            InstanceId = Configuration.InstanceId, EverSaved = Configuration.EverSaved, Secret = Configuration.Secret
        };
        change(next);
        return next;
    }

    /// What a managed device keeps to recognise a real uninstall. Null when it can't be promised.
    internal string? Proof(string user)
    {
        if (!Configuration.EverSaved) return null;
        try
        {
            lock (configuring)
            {
                if (!hasFreshSecret)
                {
                    if (Farewell == null) return null;
                    // Managing again after an uninstall: the old notes must not open the new locks.
                    if (Configuration.Secret.Length == 0 || Farewell.IsSpent(Configuration.Secret)) Update(c => c.Secret = Farewell.NewSecret());
                    hasFreshSecret = true;
                }
                return Farewell.Proof(Configuration.Secret, Guid.Parse(user));
            }
        }
        catch { return null; }
    }
    public override void SaveConfiguration(PluginConfiguration config)
    {
        using var buffer = new MemoryStream();
        new System.Xml.Serialization.XmlSerializer(typeof(PluginConfiguration)).Serialize(buffer, config);
        Disk.Write(ConfigurationFilePath, buffer.ToArray());
    }
    public override void UpdateConfiguration(BasePluginConfiguration configuration) { }
    public override void OnUninstalling()
    {
        // Devices that are on hear it now. The notes are for the others.
        Store.Uninstall();
        try
        {
            string secret;
            lock (configuring)
            {
                secret = Configuration.Secret;
                if (secret.Length == 0) return;
                // The last answers on their way out go with these notes.
                hasFreshSecret = true;
                // The notes give the secret away, so the next start makes a new one. If this can't
                // be saved, the notes themselves still tell (see Farewell.IsSpent).
                try { SaveConfiguration(Changed(c => c.Secret = "")); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            }
            Farewell?.Write(secret);
        }
        catch { /* Offline devices then ask an administrator, or wait. */ }
    }
    public IEnumerable<PluginPageInfo> GetPages() => Pages();
    internal static IEnumerable<PluginPageInfo> Pages()
    {
        const string prefix = "Jellyfin.Plugin.JellySeeSettings.Configuration.";
        foreach (var resource in typeof(Plugin).Assembly.GetManifestResourceNames().Where(r => r.StartsWith(prefix, StringComparison.Ordinal)).OrderByDescending(r => r.EndsWith(".html", StringComparison.Ordinal)))
        {
            var main = resource.EndsWith(".html", StringComparison.Ordinal);
            yield return new PluginPageInfo
            {
                Name = main ? "JellySee" : "JellySeeSettings-" + resource[prefix.Length..],
                DisplayName = main ? "JellySee" : null,
                EnableInMainMenu = main,
                MenuIcon = "tune",
                EmbeddedResourcePath = resource
            };
        }
    }
}

public sealed class Registrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection services, IServerApplicationHost host)
    {
        services.AddSingleton<IEventConsumer<UserDeletedEventArgs>, Deletion>();
        services.AddHostedService<Hints>();
        services.AddHostedService<Farewell>();
        services.AddHostedService<VersionHygiene>();
    }
}

internal sealed class Deletion(ILogger<Deletion> log, IDeviceManager devices) : IEventConsumer<UserDeletedEventArgs>
{
    public Task OnEvent(UserDeletedEventArgs args)
    {
        var id = args.Argument.Id.ToString("N");
        try { Plugin.Instance.Reports.Update(id, null, DateTimeOffset.UtcNow, devices); }
        catch { log.LogWarning("[JellySee Settings] Device cleanup failed"); }
        try { Plugin.Instance.Store.Cleanup(new() { [id] = args.Argument.Username }); }
        catch { log.LogWarning("[JellySee Settings] Policy cleanup failed"); }
        return Task.CompletedTask;
    }
}

internal sealed class Hints(ISessionManager sessions, ILogger<Hints> log) : IHostedService
{
    private readonly HashSet<string> pending = new(StringComparer.OrdinalIgnoreCase);
    private bool running;
    private Plugin Plugin => Plugin.Instance;
    public Task StartAsync(CancellationToken token)
    {
        Plugin.Store.Changed = Queue;
        return Task.CompletedTask;
    }
    public Task StopAsync(CancellationToken token)
    {
        Plugin.Store.Changed = null;
        return Task.CompletedTask;
    }
    internal static bool Target(string? client) => string.Equals(client, "JellySee", StringComparison.OrdinalIgnoreCase);
    private void Queue(Obj? before, Obj? after)
    {
        if (!Enabled) return;
        foreach (var group in sessions.Sessions.ToList().GroupBy(s => s.DeviceId, StringComparer.OrdinalIgnoreCase))
        {
            if (string.IsNullOrEmpty(group.Key) || group.Any(s => !Target(s.Client))) continue;
            foreach (var session in group)
            {
                var uid = session.UserId.ToString("N");
                var catalog = Plugin.Store.Catalog;
                if (!new[] { "ios", "ipados", "tvos" }.Any(p =>
                    !JsonNode.DeepEquals(catalog.Resolve(before, uid, p), catalog.Resolve(after, uid, p)))) continue;
                lock (pending)
                {
                    pending.Add(group.Key);
                    if (!running) { running = true; _ = Task.Run(Send); }
                }
                break;
            }
        }
    }
    private static bool Enabled => Catalogue.PushHint;
    private async Task Send()
    {
        while (true)
        {
            string[] batch;
            lock (pending)
            {
                if (pending.Count == 0) { running = false; return; }
                batch = pending.ToArray();
                pending.Clear();
            }
            await Task.WhenAll(batch.Select(Send)).ConfigureAwait(false);
            // The first save goes out at once. Quick ones after it share the next hint.
            await Task.Delay(1000).ConfigureAwait(false);
        }
    }

    private async Task Send(string device)
    {
        try
        {
            if (sessions.Sessions.Any(s => string.Equals(device, s.DeviceId, StringComparison.OrdinalIgnoreCase) && !Target(s.Client))) return;
            var cmd = new GeneralCommand { Name = GeneralCommandType.SendString };
            cmd.Arguments["String"] = "jellysee.policy.v1";
            // One dead connection must not hold up the next save for everyone.
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await sessions.SendMessageToUserDeviceSessions(device, SessionMessageType.GeneralCommand, cmd, limit.Token).ConfigureAwait(false);
        }
        catch { log.LogWarning("[JellySee Settings] Live hint failed"); }
    }
}
