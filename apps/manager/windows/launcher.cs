// cc-haha-skin launcher: what the "cc-haha（主题版）" shortcut starts.
//
// Compiled on the user's computer by install.ps1 (Add-Type, C# 5, .NET
// Framework 4), so no binary ever ships with the project. It has no window of
// its own: it starts the manager on cc-haha's own runtime
// (ELECTRON_RUN_AS_NODE=1), waits while cc-haha runs, and only speaks up — in
// a message box — when something went wrong.
using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

public static class CcHahaSkinLauncher
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    private const uint MB_OK = 0x0;
    private const uint MB_YESNO = 0x4;
    private const uint MB_ICONWARNING = 0x30;
    private const uint MB_ICONINFORMATION = 0x40;
    private const int IDYES = 6;
    private const string Caption = "cc-haha-skin";
    public const string LauncherCapability = "proxy-v2";

    private static bool Chinese()
    {
        return CultureInfo.CurrentUICulture.Name.StartsWith("zh", StringComparison.OrdinalIgnoreCase);
    }

    private static string Words(string zh, string en)
    {
        return Chinese() ? zh : en;
    }

    private static int Say(string zh, string en, uint type)
    {
        return MessageBoxW(IntPtr.Zero, Words(zh, en), Caption, type);
    }

    private static void SetEnv(StringDictionary env, string key, string value)
    {
        if (env.ContainsKey(key)) env.Remove(key);
        env[key] = value;
    }

    private static void RemoveEnv(StringDictionary env, string key)
    {
        if (env.ContainsKey(key)) env.Remove(key);
    }

    private static void LogLine(string logsDir, string message)
    {
        try
        {
            Directory.CreateDirectory(logsDir);
            string file = Path.Combine(logsDir, "manager.log");
            string line = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture) + " " + message + Environment.NewLine;
            File.AppendAllText(file, line, Encoding.UTF8);
        }
        catch (Exception)
        {
            // Logging must never crash the launcher.
        }
    }

    /// <summary>
    /// Validate a protocol URI argument passed via --protocol-uri.
    /// Rejects quotes, whitespace, control characters (&lt; 0x20), or non-cc-haha-skin:// schemes.
    /// </summary>
    public static bool IsValidProtocolUri(string uri)
    {
        if (string.IsNullOrEmpty(uri)) return false;
        if (!uri.StartsWith("cc-haha-skin://", StringComparison.OrdinalIgnoreCase)) return false;
        foreach (char c in uri)
        {
            if (c == '"' || c < 0x20 || char.IsWhiteSpace(c)) return false;
        }
        return true;
    }

    /// <summary>
    /// Validate and normalize launcher CLI arguments. In --protocol-uri mode, requires exactly
    /// two arguments and a strictly validated cc-haha-skin:// URI; returns null on rejection.
    /// </summary>
    public static string[] NormalizeLaunchArgs(string[] args, out string rejection)
    {
        rejection = null;
        if (args == null || args.Length == 0) return new string[0];
        if (string.Equals(args[0], "--protocol-uri", StringComparison.OrdinalIgnoreCase))
        {
            if (args.Length != 2)
            {
                rejection = "protocol-uri requires exactly one URI argument (got " + (args.Length - 1) + ")";
                return null;
            }
            if (!IsValidProtocolUri(args[1]))
            {
                rejection = "protocol-uri rejected invalid URI";
                return null;
            }
            return new string[] { "--protocol-uri", args[1] };
        }
        return args;
    }

    /// <summary>One argument quoted the way CommandLineToArgvW reads it back.</summary>
    public static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return arg;
        StringBuilder sb = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in arg)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') sb.Append('\\', slashes * 2 + 1);
            else sb.Append('\\', slashes);
            slashes = 0;
            sb.Append(c);
        }
        sb.Append('\\', slashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    public static string Arguments(string main, string home, string[] passthrough)
    {
        StringBuilder sb = new StringBuilder();
        sb.Append(Quote(main)).Append(" --data-dir ").Append(Quote(home));
        if (passthrough.Length > 0)
        {
            sb.Append(" --");
            foreach (string a in passthrough) sb.Append(' ').Append(Quote(a));
        }
        return sb.ToString();
    }

    /// <summary>
    /// Normalize a Windows Internet Settings ProxyServer value into an HTTP(S) proxy URL for Node fetch.
    /// Only prepends http:// to bare host[:port] values; rejects unsupported explicit schemes (e.g. ftp://, socks5://).
    /// Support boundary: static ProxyEnable=1 HTTP/HTTPS proxies only; PAC-only (AutoConfigURL / WPAD) is not evaluated.
    /// </summary>
    public static string ParseProxyUrl(string rawServer, bool https)
    {
        if (string.IsNullOrEmpty(rawServer)) return null;
        string trimmed = rawServer.Trim();
        if (trimmed.Length == 0) return null;

        string chosen = null;
        if (trimmed.IndexOf('=') >= 0)
        {
            string httpMatch = null;
            string httpsMatch = null;
            string[] parts = trimmed.Split(';');
            foreach (string rawPart in parts)
            {
                string part = rawPart.Trim();
                int eq = part.IndexOf('=');
                if (eq <= 0) continue;
                string key = part.Substring(0, eq).Trim().ToLowerInvariant();
                string val = part.Substring(eq + 1).Trim();
                if (val.Length == 0) continue;
                if (key == "https") httpsMatch = val;
                else if (key == "http") httpMatch = val;
            }
            chosen = https ? (httpsMatch ?? httpMatch) : httpMatch;
        }
        else
        {
            chosen = trimmed;
        }

        if (string.IsNullOrEmpty(chosen)) return null;
        foreach (char c in chosen)
        {
            if (char.IsWhiteSpace(c) || char.IsControl(c)) return null;
        }

        int schemeSep = chosen.IndexOf("://", StringComparison.Ordinal);
        if (schemeSep >= 0)
        {
            string scheme = chosen.Substring(0, schemeSep).ToLowerInvariant();
            if (scheme != "http" && scheme != "https") return null;
        }
        else
        {
            // Only bare host[:port] gets http://; reject paths, queries, fragments, userinfo, or alternate colon schemes.
            if (chosen.IndexOfAny(new char[] { '/', '\\', '?', '#', '@' }) >= 0) return null;
            if (chosen.StartsWith("[", StringComparison.Ordinal))
            {
                int close = chosen.IndexOf(']');
                if (close <= 1) return null;
                if (close + 1 < chosen.Length)
                {
                    if (chosen[close + 1] != ':') return null;
                    int port;
                    if (!int.TryParse(chosen.Substring(close + 2), out port) || port < 1 || port > 65535) return null;
                }
            }
            else
            {
                int colon = chosen.IndexOf(':');
                if (colon == 0) return null;
                if (colon > 0)
                {
                    if (chosen.IndexOf(':', colon + 1) >= 0) return null;
                    int port;
                    if (!int.TryParse(chosen.Substring(colon + 1), out port) || port < 1 || port > 65535) return null;
                }
            }
            chosen = "http://" + chosen;
        }

        Uri uri;
        if (!Uri.TryCreate(chosen, UriKind.Absolute, out uri)) return null;
        if ((uri.Scheme != "http" && uri.Scheme != "https") || string.IsNullOrEmpty(uri.Host)) return null;
        if (uri.Port < 1 || uri.Port > 65535) return null;
        if (!string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment)) return null;
        if (uri.AbsolutePath != "/") return null;
        return chosen;
    }

    /// <summary>Convert Windows semicolon-separated ProxyOverride rules into Node NO_PROXY format.</summary>
    public static string ConvertProxyOverride(string rawOverride)
    {
        if (string.IsNullOrEmpty(rawOverride)) return null;
        List<string> items = new List<string>();
        string[] parts = rawOverride.Split(';');
        foreach (string rawPart in parts)
        {
            string part = rawPart.Trim();
            if (part.Length == 0) continue;
            if (string.Equals(part, "<local>", StringComparison.OrdinalIgnoreCase))
            {
                items.Add("localhost");
                items.Add("127.0.0.1");
                items.Add("::1");
                continue;
            }
            bool bad = false;
            foreach (char c in part)
            {
                if (char.IsWhiteSpace(c) || char.IsControl(c)) { bad = true; break; }
            }
            if (!bad) items.Add(part);
        }
        return items.Count > 0 ? string.Join(",", items.ToArray()) : null;
    }

    /// <summary>
    /// Apply static Windows proxy settings into a child environment dictionary without overriding
    /// explicit user proxy env vars. Returns comma-separated list of injected keys (also written
    /// to CC_HAHA_SKIN_PROXY_ENV so Manager strips them before spawning GUI cc-haha).
    /// PAC-only setups (proxyEnable != 1, e.g. AutoConfigURL only) are intentionally untouched.
    /// </summary>
    public static string ApplyProxySettings(StringDictionary env, int proxyEnable, string proxyServer, string proxyOverride)
    {
        List<string> injected = new List<string>();
        if (proxyEnable == 1)
        {
            if (string.IsNullOrEmpty(env["HTTPS_PROXY"]))
            {
                string httpsUrl = ParseProxyUrl(proxyServer, true);
                if (!string.IsNullOrEmpty(httpsUrl))
                {
                    SetEnv(env, "HTTPS_PROXY", httpsUrl);
                    injected.Add("HTTPS_PROXY");
                }
            }
            if (string.IsNullOrEmpty(env["HTTP_PROXY"]))
            {
                string httpUrl = ParseProxyUrl(proxyServer, false);
                if (!string.IsNullOrEmpty(httpUrl))
                {
                    SetEnv(env, "HTTP_PROXY", httpUrl);
                    injected.Add("HTTP_PROXY");
                }
            }
            if (injected.Count > 0 && string.IsNullOrEmpty(env["NO_PROXY"]))
            {
                string noProxy = ConvertProxyOverride(proxyOverride);
                if (!string.IsNullOrEmpty(noProxy))
                {
                    SetEnv(env, "NO_PROXY", noProxy);
                    injected.Add("NO_PROXY");
                }
            }
        }
        bool hasProxy = !string.IsNullOrEmpty(env["HTTPS_PROXY"]) || !string.IsNullOrEmpty(env["HTTP_PROXY"]);
        if (hasProxy && string.IsNullOrEmpty(env["NODE_USE_ENV_PROXY"]))
        {
            SetEnv(env, "NODE_USE_ENV_PROXY", "1");
            injected.Add("NODE_USE_ENV_PROXY");
        }
        if (injected.Count > 0)
        {
            string list = string.Join(",", injected.ToArray());
            SetEnv(env, "CC_HAHA_SKIN_PROXY_ENV", list);
            return list;
        }
        return "";
    }

    private static void ConfigureSystemProxy(ProcessStartInfo psi)
    {
        try
        {
            int enabled = 0;
            string server = null;
            string bypass = null;
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings"))
            {
                if (key != null)
                {
                    object enabledObj = key.GetValue("ProxyEnable");
                    if (enabledObj != null) int.TryParse(enabledObj.ToString(), out enabled);
                    if (enabled == 1)
                    {
                        server = key.GetValue("ProxyServer") as string;
                        bypass = key.GetValue("ProxyOverride") as string;
                    }
                }
            }
            ApplyProxySettings(psi.EnvironmentVariables, enabled, server, bypass);
        }
        catch (Exception)
        {
            // Reading Windows proxy settings must never prevent cc-haha from launching.
        }
    }

    [STAThread]
    public static int Main(string[] args)
    {
        string home = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        string pathFile = Path.Combine(home, "cc-haha-path.txt");
        string main = Path.Combine(home, "start.ts");
        if (!File.Exists(main)) main = Path.Combine(Path.Combine(Path.Combine(Path.Combine(Path.Combine(home, "app"), "apps"), "manager"), "src"), "run.ts");
        string logs = Path.Combine(home, "logs");

        string rejection;
        string[] launchArgs = NormalizeLaunchArgs(args, out rejection);
        if (launchArgs == null)
        {
            LogLine(logs, "launcher rejected protocol invocation: " + rejection);
            return 1;
        }

        string exe = File.Exists(pathFile) ? File.ReadAllText(pathFile, Encoding.UTF8).Trim() : "";

        if (exe.Length == 0 || !File.Exists(exe) || !File.Exists(main))
        {
            Say("找不到 cc-haha 或换肤器的文件（可能 cc-haha 换了安装位置，或者升级后改了名字）。\n\n请再运行一次 cc-haha-skin-setup.cmd。",
                "cc-haha or the manager's files could not be found (cc-haha may have moved, or been renamed by an update).\n\nPlease run cc-haha-skin-setup.cmd again.",
                MB_OK | MB_ICONWARNING);
            return 2;
        }

        ProcessStartInfo psi = new ProcessStartInfo(exe, Arguments(main, home, launchArgs));
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.WorkingDirectory = home;
        SetEnv(psi.EnvironmentVariables, "ELECTRON_RUN_AS_NODE", "1");
        RemoveEnv(psi.EnvironmentVariables, "NODE_OPTIONS");
        SetEnv(psi.EnvironmentVariables, "CC_HAHA_SKIN_LAUNCHER_CAP", LauncherCapability);
        ConfigureSystemProxy(psi);

        Process process;
        try
        {
            process = Process.Start(psi);
        }
        catch (Exception e)
        {
            Say("启动 cc-haha 失败：" + e.Message, "Could not start cc-haha: " + e.Message, MB_OK | MB_ICONWARNING);
            return 1;
        }
        process.WaitForExit();
        int code = process.ExitCode;

        if (code == 0) return 0;
        if (code == 3)
        {
            Say("cc-haha 已经开着（不是用「cc-haha（主题版）」打开的），换肤器接不上它。\n\n请先完全退出 cc-haha（包括任务栏右下角托盘里的图标），再点「cc-haha（主题版）」。",
                "cc-haha is already open (not through \"cc-haha (themes)\"), so the manager cannot reach it.\n\nQuit cc-haha completely (including its icon in the system tray), then open \"cc-haha (themes)\" again.",
                MB_OK | MB_ICONINFORMATION);
            return code;
        }
        if (code == 2)
        {
            Say("找不到 cc-haha。请再运行一次 cc-haha-skin-setup.cmd。", "cc-haha was not found. Please run cc-haha-skin-setup.cmd again.", MB_OK | MB_ICONWARNING);
            return code;
        }
        string what = code == 4
            ? Words("这个版本的 cc-haha 不接受换肤器的连接方式（调试管道）。", "This version of cc-haha does not accept the manager's connection (the debugging pipe).")
            : Words("换肤器出错了。", "The manager ran into a problem.");
        int answer = MessageBoxW(IntPtr.Zero,
            what + Words("\n\n日志在：", "\n\nThe log is in: ") + logs + Words("\n\n要打开日志文件夹吗？把 manager.log 发给作者可以帮忙排查。", "\n\nOpen the log folder? Sending manager.log to the author helps find the cause."),
            Caption, MB_YESNO | MB_ICONWARNING);
        if (answer == IDYES && Directory.Exists(logs))
        {
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            try { Process.Start(explorer, Quote(logs)); } catch (Exception) { }
        }
        return code;
    }
}
