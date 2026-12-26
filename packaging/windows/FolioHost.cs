// Folio Windows 客户端宿主：
// - 用系统自带的 WebView2（Edge WebView2 Runtime，Win10/11 预装率极高）渲染本地工作台
// - 无 WebView2 时自动回退到默认浏览器打开
// - Node 服务由 launch.ps1 负责拉起（launch.vbs -> launch.ps1 -> node server.mjs），
//   本程序只负责窗口与页面加载；退出时不停服务（服务生命周期与 Mac 版一致：随 launch.ps1）
// 编译（Windows 上，任意 C# 编译器均可）：
//   csc /target:winexe /out:FolioHost.exe FolioHost.cs /r:Microsoft.Web.WebView2.WinRT.dll ...
// 或提供 WebView2 SDK 后用 dotnet build。详见 packaging/windows/README.md。

using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class FolioHost
{
    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        string stateDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Folio");
        string stateFile = Path.Combine(stateDir, "service.json");

        // launch.ps1 已把端口写在 service.json；等服务就绪
        int port = 0;
        for (int i = 0; i < 120 && port == 0; i++)
        {
            port = ReadPort(stateFile);
            if (port == 0) Thread.Sleep(250);
        }
        if (port == 0)
        {
            MessageBox.Show("Folio 本地服务未能启动，请查看 " + Path.Combine(stateDir, "server.err.log"),
                "Folio", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        string url = "http://127.0.0.1:" + port + "/";
        if (!IsWebView2Available())
        {
            // 回退：系统没有 WebView2 Runtime 时用默认浏览器
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            return;
        }

        Application.Run(new MainForm(url));
    }

    static int ReadPort(string file)
    {
        try
        {
            string json = File.ReadAllText(file);
            using (JsonDocument doc = JsonDocument.Parse(json))
            {
                if (doc.RootElement.TryGetProperty("port", out var p)) return p.GetInt32();
            }
        }
        catch { }
        return 0;
    }

    static bool IsWebView2Available()
    {
        try
        {
            // 检查系统是否安装了 Edge WebView2 Runtime（注册表）
            using (var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(
                @"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"))
            {
                if (key != null) return true;
            }
            using (var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(
                @"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"))
            {
                return key != null;
            }
        }
        catch { return false; }
    }

    sealed class MainForm : Form
    {
        private readonly WebView2 web;

        public MainForm(string url)
        {
            Text = "Folio";
            Width = 1280;
            Height = 840;
            MinimumSize = new System.Drawing.Size(720, 480);
            StartPosition = FormStartPosition.CenterScreen;

            web = new WebView2 { Dock = DockStyle.Fill };
            Controls.Add(web);
            Load += async (_, _) =>
            {
                await web.EnsureCoreWebView2Async();
                web.CoreWebView2.Navigate(url);
                // 新窗口请求（预览等）在当前窗口内打开，保持单窗口体验
                web.CoreWebView2.NewWindowRequested += (_, e) =>
                {
                    e.Handled = true;
                    web.CoreWebView2.Navigate(e.Uri.AbsoluteUri);
                };
            };
        }
    }
}