using System.Security.Cryptography;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.JellySeeSettings;

/// A note in each person's own Jellyfin preferences that says the plugin was uninstalled on purpose.
///
/// It outlives the plugin, so a device that was off at the time finds it later and unlocks by
/// itself. People can write their own preferences, so the note has to prove where it came from:
/// every managed answer carries the hash of the person's word, and only the note holds the word.
internal sealed class Farewell(IUserManager users, IDisplayPreferencesManager preferences, ILogger<Farewell> log) : IHostedService
{
    public const string Client = "JellySeeSettings";
    public const string Key = "release";
    // Jellyfin 10.11 adds a row to its database at every read of any other id.
    public static readonly Guid Item = Guid.Empty;

    public static string NewSecret() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
    public static string Word(string secret, Guid user) =>
        Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(user.ToString("N"))));
    public static string Proof(string secret, Guid user) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(Word(secret, user))));

    // Jellyfin creates the plugin before the services this needs.
    public Task StartAsync(CancellationToken token) { Plugin.Instance.Farewell = this; return Task.CompletedTask; }
    public Task StopAsync(CancellationToken token) => Task.CompletedTask;

    private string[] Words(Guid user) =>
        preferences.ListCustomItemDisplayPreferences(user, Item, Client).GetValueOrDefault(Key)?.Split(' ', StringSplitOptions.RemoveEmptyEntries) ?? [];

    /// Whether an uninstall has given this secret's words away. The notes themselves say so: a
    /// flag beside the secret could fail to save, or come back from a backup.
    public bool IsSpent(string secret) => users.GetUsersIds().ToList().Any(user => Words(user).Contains(Word(secret, user)));

    public void Write(string secret)
    {
        var failed = 0;
        foreach (var user in users.GetUsersIds().ToList())
        {
            // One person's failure must stop neither the others nor the uninstall. Earlier words
            // stay, for a device that has been off since before an earlier uninstall.
            try
            {
                var words = Words(user).Append(Word(secret, user)).Distinct().TakeLast(8);
                preferences.SetCustomItemDisplayPreferences(user, Item, Client, new() { [Key] = string.Join(' ', words) });
            }
            catch { failed++; }
        }
        if (failed > 0) log.LogWarning("[JellySee Settings] {Count} people have no uninstall note. Their offline devices keep their locks for up to 30 days", failed);
    }
}
