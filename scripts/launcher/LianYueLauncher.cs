// 莲阅浏览器 —— 启动器
//
// 作用：让「双击 lianyue.exe」直接就是莲阅浏览器，而不是原味 Waterfox。
// Firefox 系浏览器必须用 -profile 指向自己的配置目录，否则会落回
// %APPDATA%\<Vendor> 的默认配置。这个小程序把这件事做掉：
//   1. 取自身所在目录（便携目录）
//   2. 读 profile\lianyue-agent.json 决定要不要给内核加 WebDriver BiDi 调试端口
//      （「莲阅设置 → 外部 Agent 接入 → 开放自动化 · WebDriver BiDi」的开关会写这个文件）
//   3. 调同目录的 lianyue-core.exe，附上 -profile "<目录>\profile"（以及需要时的
//      --remote-debugging-port <port>）
//   4. 把用户原本的参数（比如双击一个 .html 传来的路径）原样转发
//   5. 作为轻量「看门人」留在后台：等浏览器退出后，如果 profile\lianyue-restart.request
//      存在（设置页切换 BiDi 开关时由 lianyue.cfg 写的），就删掉它并用最新配置重新拉起。
//      —— Gecko 的 BiDi 端口只能在启动参数里决定，所以开关切换要自动重启一次；
//      重启必须重新经过本启动器，才会带上（或去掉）调试端口。
//
// 命令行补充（一次性覆盖，不写文件）：
//   lianyue.exe --bidi          本次以 BiDi 方式启动（端口取配置里的，默认 9222）
//   lianyue.exe --bidi=9223     本次以 BiDi 方式启动并指定端口
//   lianyue.exe --no-bidi       本次强制不带 BiDi（忽略配置）
//   环境变量 LIANYUE_BIDI=9222（或 1 / 0）同样可一次性覆盖。
//
// 说明：莲阅不做自动更新（更新由作者手动发新包，用户解压覆盖即可，
// profile 不受影响）。所以启动器里没有任何联网 / 检查更新的逻辑。
//
// 编译：csc /target:winexe /win32icon:lianyue.ico /out:lianyue.exe LianYueLauncher.cs

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

internal static class LianYueLauncher
{
    private const string CoreName = "lianyue-core.exe";
    private const string ProfileDirName = "profile";
    private const string AgentConfigName = "lianyue-agent.json";
    private const string RestartRequestName = "lianyue-restart.request";
    private const string AppTitle = "莲阅浏览器";
    private const int DefaultBidiPort = 9222;

    [STAThread]
    private static int Main(string[] args)
    {
        string dir;
        try
        {
            dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
        }
        catch
        {
            dir = Directory.GetCurrentDirectory();
        }

        string core = Path.Combine(dir, CoreName);
        if (!File.Exists(core))
        {
            Fail(MissingCoreMessage(dir));
            return 2;
        }

        string profile = Path.Combine(dir, ProfileDirName);
        try
        {
            if (!Directory.Exists(profile))
            {
                Directory.CreateDirectory(profile);
            }
        }
        catch
        {
            // 目录不可写就退化为「不指定 profile」，至少还能开浏览器
            profile = null;
        }

        // ---- 解析"一次性覆盖"参数，其余原样转发给内核 ----
        bool? forceBidi = null;
        int forcePort = 0;
        List<string> forward = new List<string>();
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i];
            if (a == "--bidi")
            {
                forceBidi = true;
            }
            else if (a.StartsWith("--bidi="))
            {
                forceBidi = true;
                int p;
                if (int.TryParse(a.Substring(7), out p)) { forcePort = p; }
            }
            else if (a == "--no-bidi")
            {
                forceBidi = false;
            }
            else
            {
                forward.Add(a);
            }
        }

        // 环境变量覆盖（优先级低于命令行）
        if (forceBidi == null)
        {
            string env = null;
            try { env = Environment.GetEnvironmentVariable("LIANYUE_BIDI"); } catch { }
            if (!string.IsNullOrEmpty(env))
            {
                env = env.Trim().ToLowerInvariant();
                if (env == "0" || env == "off" || env == "false" || env == "no")
                {
                    forceBidi = false;
                }
                else if (env == "1" || env == "on" || env == "true" || env == "yes")
                {
                    forceBidi = true;
                }
                else
                {
                    int p;
                    if (int.TryParse(env, out p) && p > 0 && p < 65536)
                    {
                        forceBidi = true;
                        forcePort = p;
                    }
                }
            }
        }

        // ---- 看门人循环：首次启动 + （如有请求）自动重启 ----
        // Windows 上 profile\parent.lock 退出后不会自动删除，不能拿它判断是否已有实例；
        // 改为看是否已有 lianyue-core 进程在跑（便携包只有一个 profile）。
        bool preexisting = profile != null && CountCoreProcesses() > 0;
        while (true)
        {
            bool bidi;
            int bidiPort;
            ResolveBidi(profile, forceBidi, forcePort, out bidi, out bidiPort);

            string argLine = BuildArgs(profile, forward, bidi, bidiPort);
            var psi = new ProcessStartInfo(core, argLine);
            psi.WorkingDirectory = dir;
            psi.UseShellExecute = false;

            try
            {
                Process.Start(psi);
            }
            catch (Exception ex)
            {
                Fail("启动失败：" + ex.Message);
                return 1;
            }

            // 已有实例在运行时（旧行为：内核自己弹“已在运行”），不接管看门人职责
            if (preexisting) { return 0; }
            if (profile == null) { return 0; }

            // 等浏览器真正起来：内核进程出现（lianyue-core.exe 启动后短时间可能自我重启一次）
            DateTime t0 = DateTime.UtcNow;
            bool started = false;
            while (DateTime.UtcNow - t0 < TimeSpan.FromSeconds(20))
            {
                if (CountCoreProcesses() > 0) { started = true; break; }
                Thread.Sleep(150);
            }
            if (!started) { return 1; }

            // 等浏览器退出：所有 lianyue-core 进程连续 2.4 秒为 0（不依赖 parent.lock，Windows 上它不会消失）
            int zero = 0;
            while (true)
            {
                Thread.Sleep(400);
                if (CountCoreProcesses() == 0)
                {
                    zero++;
                    if (zero >= 6) { break; }
                }
                else
                {
                    zero = 0;
                }
            }

            // 是「设置页切换 BiDi 开关」要求的自动重启吗？
            string req = Path.Combine(profile, RestartRequestName);
            if (File.Exists(req))
            {
                try { File.Delete(req); }
                catch { return 0; }
                continue;
            }
            break;
        }
        return 0;
    }

    private static int CountCoreProcesses()
    {
        try
        {
            return Process.GetProcessesByName("lianyue-core").Length;
        }
        catch
        {
            return 0;
        }
    }

    /* 读 profile\lianyue-agent.json：{"bidi":true,"port":9222} */
    private static void ResolveBidi(string profile, bool? force, int forcePort, out bool bidi, out int port)
    {
        bidi = false;
        port = DefaultBidiPort;
        if (profile != null)
        {
            try
            {
                string cfgPath = Path.Combine(profile, AgentConfigName);
                if (File.Exists(cfgPath))
                {
                    string txt = File.ReadAllText(cfgPath, Encoding.UTF8);
                    Match mb = Regex.Match(txt, "\"bidi\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
                    if (mb.Success) { bidi = mb.Groups[1].Value.ToLowerInvariant() == "true"; }
                    Match mp = Regex.Match(txt, "\"port\"\\s*:\\s*(\\d{1,5})");
                    if (mp.Success)
                    {
                        int p;
                        if (int.TryParse(mp.Groups[1].Value, out p) && p > 0 && p < 65536) { port = p; }
                    }
                }
            }
            catch { }
        }
        if (force.HasValue)
        {
            bidi = force.Value;
            if (forcePort > 0 && forcePort < 65536) { port = forcePort; }
        }
    }

    private static string BuildArgs(string profile, List<string> forward, bool bidi, int bidiPort)
    {
        var sb = new StringBuilder();
        if (profile != null)
        {
            sb.Append("-profile \"").Append(profile).Append('"');
        }
        for (int i = 0; i < forward.Count; i++)
        {
            if (sb.Length > 0) { sb.Append(' '); }
            sb.Append(Quote(forward[i]));
        }
        if (bidi && !HasArg(forward, "--remote-debugging-port") && !HasArg(forward, "--marionette"))
        {
            if (sb.Length > 0) { sb.Append(' '); }
            sb.Append("--remote-debugging-port ").Append(bidiPort.ToString());
        }
        return sb.ToString();
    }

    private static bool HasArg(List<string> list, string name)
    {
        for (int i = 0; i < list.Count; i++)
        {
            if (list[i] == name || list[i].StartsWith(name + "=")) { return true; }
        }
        return false;
    }

    private static string Quote(string value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return "\"\"";
        }
        if (value.IndexOf(' ') < 0 && value.IndexOf('\t') < 0 && value.IndexOf('"') < 0)
        {
            return value;
        }
        return "\"" + value.Replace("\"", "\\\"") + "\"";
    }

    /* 找不到内核时该说什么：三种最常见的现场，各给一句人话，别只说「目录不完整」。
     * （用户上次看到的就是这句，被理解成「压缩路径有问题」。） */
    private static string MissingCoreMessage(string dir)
    {
        string low = (dir ?? string.Empty).ToLowerInvariant();
        // 在压缩软件里双击 exe：Windows 只把那一个文件解到临时目录去跑，同目录没有内核
        bool fromArchive = low.Contains("\\temp\\") || low.Contains("\\tmp\\") ||
                           low.Contains("\\7z") || low.Contains("\\rar$") ||
                           low.Contains("\\wz") || low.EndsWith("\\temp");
        if (fromArchive)
        {
            return "看起来是在压缩包里直接双击运行的。\r\n\r\n" +
                   "Windows 遇到这种情况，只会把 lianyue.exe 自己解到临时目录里跑，" +
                   "同一个目录里没有浏览器内核，所以起不来。\r\n\r\n" +
                   "正确做法：先把整个压缩包完整解压到一个普通文件夹（比如 D:\\LianYue），" +
                   "再双击那里面解压出来的 lianyue.exe。\r\n\r\n" +
                   "当前目录：" + dir;
        }
        // 旧版包 / 手工拼的包：里面是官方名 firefox.exe
        if (File.Exists(Path.Combine(dir, "firefox.exe")))
        {
            return "这个目录里只有 firefox.exe，没有 " + CoreName + "。\r\n\r\n" +
                   "这是旧版或者拼装不完整的包。请用新版压缩包，" +
                   "完整解压后双击里面的 lianyue.exe。\r\n\r\n" +
                   "当前目录：" + dir;
        }
        return "找不到 " + CoreName + "。\r\n\r\n" +
               "程序目录不完整（可能只解压了一部分，或者内核被安全软件删了）。" +
               "请重新解压整个压缩包 —— 同一个文件夹里，lianyue.exe 旁边必须有 " + CoreName + "。\r\n\r\n" +
               "当前目录：" + dir;
    }

    private static void Fail(string message)
    {
        try
        {
            MessageBox.Show(message, AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch
        {
            // 完全没有 UI 的环境，忽略
        }
    }
}
