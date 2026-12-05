// 莲阅浏览器 —— 启动器
//
// 作用：让「双击 lianyue.exe」直接就是莲阅浏览器，而不是原味 Waterfox。
// Firefox 系浏览器必须用 -profile 指向自己的配置目录，否则会落回
// %APPDATA%\<Vendor> 的默认配置。这个小程序把这件事做掉：
//   1. 取自身所在目录（便携目录）
//   2. 调同目录的 lianyue-core.exe，附上 -profile "<目录>\profile"
//   3. 把用户原本的参数（比如双击一个 .html 传来的路径）原样转发
//   4. 启动后自己立即退出，内核进程独立运行
//
// 编译：csc /target:winexe /win32icon:lianyue.ico /out:lianyue.exe LianYueLauncher.cs

using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class LianYueLauncher
{
    private const string CoreName = "lianyue-core.exe";
    private const string ProfileDirName = "profile";
    private const string AppTitle = "莲阅浏览器";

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
            // 也兼容「内核仍是 waterfox.exe / lianyue.exe 原样」的老目录
            string alt = Path.Combine(dir, "lianyue-core.exe");
            if (!File.Exists(alt))
            {
                Fail("找不到 " + CoreName + "。\r\n\r\n程序目录不完整，请重新解压整个压缩包，或先运行一次构建脚本。\r\n\r\n目录：" + dir);
                return 2;
            }
            core = alt;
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

        var sb = new StringBuilder();
        if (profile != null)
        {
            sb.Append("-profile \"").Append(profile).Append('"');
        }
        for (int i = 0; i < args.Length; i++)
        {
            if (sb.Length > 0)
            {
                sb.Append(' ');
            }
            sb.Append(Quote(args[i]));
        }

        var psi = new ProcessStartInfo(core, sb.ToString());
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false;

        try
        {
            Process.Start(psi);
            return 0;
        }
        catch (Exception ex)
        {
            Fail("启动失败：" + ex.Message);
            return 1;
        }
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
