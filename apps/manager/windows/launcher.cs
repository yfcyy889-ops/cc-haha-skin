// cc-haha-skin launcher: what the "cc-haha（主题版）" shortcut starts.
//
// Compiled on the user's computer by install.ps1 (Add-Type, C# 5, .NET
// Framework 4), so no binary ever ships with the project. It has no window of
// its own: it starts the manager on cc-haha's own runtime
// (ELECTRON_RUN_AS_NODE=1), waits while cc-haha runs, and only speaks up — in
// a message box — when something went wrong.
using System;
using System.Collections.Generic;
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

    /// <summary>Normalize a Windows Internet Settings ProxyServer value into an HTTP(S) proxy URL for Node fetch.</summary>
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
        if (chosen.StartsWith("socks", StringComparison.OrdinalIgnoreCase)) return null;
        if (!chosen.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !chosen.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            chosen = "http://" + chosen;
        }
        Uri uri;
        if (!Uri.TryCreate(chosen, UriKind.Absolute, out uri)) return null;
        if ((uri.Scheme != "http" && uri.Scheme != "https") || string.IsNullOrEmpty(uri.Host)) return null;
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

    private static void ConfigureSystemProxy(ProcessStartInfo psi)
    {
        try
        {
            List<string> injected = new List<string>();
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings"))
            {
                if (key != null)
                {
                    object enabledObj = key.GetValue("ProxyEnable");
                    int enabled = 0;
                    if (enabledObj != null) int.TryParse(enabledObj.ToString(), out enabled);
                    if (enabled == 1)
                    {
                        string server = key.GetValue("ProxyServer") as string;
                        string bypass = key.GetValue("ProxyOverride") as string;
                        if (string.IsNullOrEmpty(psi.EnvironmentVariables["HTTPS_PROXY"]))
                        {
                            string httpsUrl = ParseProxyUrl(server, true);
                            if (!string.IsNullOrEmpty(httpsUrl))
                            {
                                psi.EnvironmentVariables["HTTPS_PROXY"] = httpsUrl;
                                injected.Add("HTTPS_PROXY");
                            }
                        }
                        if (string.IsNullOrEmpty(psi.EnvironmentVariables["HTTP_PROXY"]))
                        {
                            string httpUrl = ParseProxyUrl(server, false);
                            if (!string.IsNullOrEmpty(httpUrl))
                            {
                                psi.EnvironmentVariables["HTTP_PROXY"] = httpUrl;
                                injected.Add("HTTP_PROXY");
                            }
                        }
                        if (injected.Count > 0 && string.IsNullOrEmpty(psi.EnvironmentVariables["NO_PROXY"]))
                        {
                            string noProxy = ConvertProxyOverride(bypass);
                            if (!string.IsNullOrEmpty(noProxy))
                            {
                                psi.EnvironmentVariables["NO_PROXY"] = noProxy;
                                injected.Add("NO_PROXY");
                            }
                        }
                    }
                }
            }
            bool hasProxy = !string.IsNullOrEmpty(psi.EnvironmentVariables["HTTPS_PROXY"]) ||
                            !string.IsNullOrEmpty(psi.EnvironmentVariables["HTTP_PROXY"]);
            if (hasProxy && string.IsNullOrEmpty(psi.EnvironmentVariables["NODE_USE_ENV_PROXY"]))
            {
                psi.EnvironmentVariables["NODE_USE_ENV_PROXY"] = "1";
                injected.Add("NODE_USE_ENV_PROXY");
            }
            if (injected.Count > 0)
            {
                psi.EnvironmentVariables["CC_HAHA_SKIN_PROXY_ENV"] = string.Join(",", injected.ToArray());
            }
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
        string exe = File.Exists(pathFile) ? File.ReadAllText(pathFile, Encoding.UTF8).Trim() : "";

        if (exe.Length == 0 || !File.Exists(exe) || !File.Exists(main))
        {
            Say("找不到 cc-haha 或换肤器的文件（可能 cc-haha 换了安装位置，或者升级后改了名字）。\n\n请再运行一次 cc-haha-skin-setup.cmd。",
                "cc-haha or the manager's files could not be found (cc-haha may have moved, or been renamed by an update).\n\nPlease run cc-haha-skin-setup.cmd again.",
                MB_OK | MB_ICONWARNING);
            return 2;
        }

        ProcessStartInfo psi = new ProcessStartInfo(exe, Arguments(main, home, args));
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.WorkingDirectory = home;
        psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        psi.EnvironmentVariables.Remove("NODE_OPTIONS");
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
            try { Process.Start("explorer.exe", Quote(logs)); } catch (Exception) { }
        }
        return code;
    }
}
