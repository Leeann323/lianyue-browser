// 莲阅浏览器 · 外部 Agent 本地桥（lianyue-mcp.exe）
//
// 作用：
//   1. 在 127.0.0.1:<port> 上监听 WebSocket，等「莲阅浏览器」内置扩展主动连上来
//      （令牌在 URL 里校验；只有浏览器连出去，浏览器不开放任何入站端口）。
//   2. 对 Agent 侧提供 MCP 服务器：
//        --stdio   一行一个 JSON-RPC（MCP stdio 传输，Agent 自己拉起本进程）
//        --http    在同一端口的 POST /mcp 上提供 Streamable HTTP（可选）
//   3. 把 MCP 的 tools/call 转发给浏览器扩展执行，再把结果带回。
//
// 用法：
//   lianyue-mcp.exe --token <令牌> --port 18765               （默认 stdio 模式）
//   lianyue-mcp.exe --token <令牌> --port 18765 --http        （同时提供 POST /mcp）
//
// 编译（Windows 自带 .NET Framework 4.x 的 csc 即可，无第三方依赖）：
//   csc /nologo /target:exe /out:lianyue-mcp.exe /r:System.Web.Extensions.dll LianYueMcp.cs
//
// 注意：stdout 只能输出 MCP 协议内容；任何日志都写 stderr。

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace LianYueMcp
{
    internal static class Program
    {
        internal const string ServerName = "lianyue-mcp";
        internal const string ServerVersion = "1.0beta";

        private static int port = 18765;
        private static string token = "";
        private static bool useStdio = true;
        private static bool useHttp = false;
        private static JavaScriptSerializer js;
        private static readonly object jsLock = new object();

        internal static JavaScriptSerializer Json { get { return js; } }

        internal static object Deserialize(string s)
        {
            lock (jsLock) { return js.DeserializeObject(s); }
        }

        internal static string Serialize(object o)
        {
            lock (jsLock) { return js.Serialize(o); }
        }

        private static void Log(string msg)
        {
            try { Console.Error.WriteLine("lianyue-mcp: " + msg); } catch { }
        }

        private static void PrintHelp()
        {
            Console.Error.WriteLine("lianyue-mcp " + ServerVersion + " — 莲阅浏览器外部 Agent 本地桥");
            Console.Error.WriteLine("  --token <t>   必填，与「莲阅设置 → 外部 Agent 接入」里的令牌一致");
            Console.Error.WriteLine("  --port <n>    可选，默认 18765");
            Console.Error.WriteLine("  --stdio       默认，MCP stdio 传输（由 Agent 拉起）");
            Console.Error.WriteLine("  --serve       只监听桥，不读 stdin（手动调试用）");
            Console.Error.WriteLine("  --http        额外开通 POST /mcp（Streamable HTTP，需 Authorization: Bearer <token>）");
        }

        private static int Main(string[] args)
        {
            js = new JavaScriptSerializer();
            js.MaxJsonLength = int.MaxValue;
            js.RecursionLimit = 200;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--port" && i + 1 < args.Length) { int.TryParse(args[++i], out port); }
                else if (a.StartsWith("--port=")) { int.TryParse(a.Substring(7), out port); }
                else if (a == "--token" && i + 1 < args.Length) { token = args[++i]; }
                else if (a.StartsWith("--token=")) { token = a.Substring(8); }
                else if (a == "--stdio") { useStdio = true; }
                else if (a == "--serve") { useStdio = false; }
                else if (a == "--http") { useHttp = true; }
                else if (a == "--help" || a == "-h" || a == "/?") { PrintHelp(); return 0; }
            }
            if (token.Length == 0)
            {
                Console.Error.WriteLine("lianyue-mcp: 缺少 --token。请从「莲阅设置 → 外部 Agent 接入」复制完整的 MCP 配置。");
                return 2;
            }
            if (port < 1 || port > 65535) { port = 18765; }

            Bridge bridge = new Bridge(port, token);
            bridge.HttpEnabled = useHttp;
            try { bridge.Start(); }
            catch (Exception ex)
            {
                Console.Error.WriteLine("lianyue-mcp: 无法监听 127.0.0.1:" + port + " — " + ex.Message);
                return 3;
            }
            Log("bridge listening on 127.0.0.1:" + port + (useHttp ? " (+ POST /mcp)" : "") + (useStdio ? " [stdio]" : " [serve]"));

            if (useStdio)
            {
                RunStdio(bridge);
                return 0;
            }
            Thread.Sleep(Timeout.Infinite);
            return 0;
        }

        private static void RunStdio(Bridge bridge)
        {
            try
            {
                Stream stdin = Console.OpenStandardInput();
                Stream stdout = Console.OpenStandardOutput();
                StreamReader reader = new StreamReader(stdin, new UTF8Encoding(false), false, 65536);
                StreamWriter writer = new StreamWriter(stdout, new UTF8Encoding(false), 65536);
                writer.NewLine = "\n";
                while (true)
                {
                    string line = reader.ReadLine();
                    if (line == null) { break; }
                    line = line.Trim();
                    if (line.Length == 0) { continue; }
                    string resp = Rpc.Handle(bridge, line);
                    if (resp != null)
                    {
                        writer.Write(resp);
                        writer.Write("\n");
                        writer.Flush();
                    }
                }
            }
            catch (Exception ex)
            {
                Log("stdio loop ended: " + ex.Message);
            }
        }
    }

    /* ====================== MCP JSON-RPC ====================== */

    internal static class Rpc
    {
        private static readonly Dictionary<string, Dictionary<string, object>> tools = BuildTools();

        private static Dictionary<string, object> Schema(Dictionary<string, object> props, string[] required)
        {
            Dictionary<string, object> s = new Dictionary<string, object>();
            s["type"] = "object";
            s["properties"] = props;
            if (required != null && required.Length > 0) { s["required"] = required; }
            if (props == null || props.Count == 0) { s["properties"] = new Dictionary<string, object>(); }
            return s;
        }

        private static Dictionary<string, object> P(string type, string desc)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["type"] = type;
            d["description"] = desc;
            return d;
        }

        private static void AddTool(string name, string desc, Dictionary<string, object> props, string[] required)
        {
            Dictionary<string, object> t = new Dictionary<string, object>();
            t["name"] = name;
            t["description"] = desc;
            t["inputSchema"] = Schema(props, required);
            tools[name] = t;
        }

        private static Dictionary<string, Dictionary<string, object>> BuildTools()
        {
            Dictionary<string, Dictionary<string, object>> t = new Dictionary<string, Dictionary<string, object>>();

            t["lianyue_status"] = MakeTool("lianyue_status",
                "查看莲阅浏览器与本机桥（lianyue-mcp）的连接状态、扩展版本与端口。不访问网页。",
                new Dictionary<string, object>(), null);

            t["lianyue_list_tabs"] = MakeTool("lianyue_list_tabs",
                "列出莲阅浏览器里所有普通窗口的标签页（id、标题、网址、是否当前标签、是否固定）。隐私窗口里的标签页扩展不可见，不会出现在结果里。",
                new Dictionary<string, object>(), null);

            t["lianyue_active_tab"] = MakeTool("lianyue_active_tab",
                "返回最近聚焦窗口里当前活动的标签页（id、标题、网址）。",
                new Dictionary<string, object>(), null);

            t["lianyue_read_page"] = MakeTool("lianyue_read_page",
                "读取指定标签页（默认当前标签页）的正文纯文本：去掉脚本/样式/导航/页头页脚/表单，优先取 article/main 区域，按 maxChars 截断。仅支持 http/https 页面。",
                Props("tabId", P("number", "标签页 id，省略则用当前活动标签页")),
                null);
            ((Dictionary<string, object>)t["lianyue_read_page"]["inputSchema"])["properties"] = ReadPageProps();

            t["lianyue_get_selection"] = MakeTool("lianyue_get_selection",
                "返回指定标签页（默认当前活动标签页）里用户当前选中的文字。",
                Props("tabId", P("number", "标签页 id，省略则用当前活动标签页")), null);

            t["lianyue_open_url"] = MakeTool("lianyue_open_url",
                "用莲阅浏览器打开一个 http/https 网址（默认新开标签页并切过去）。",
                Props3("url", P("string", "要打开的 http/https 网址"),
                       "newTab", P("boolean", "是否新开标签页，默认 true；false 表示在当前活动标签页里打开"),
                       "active", P("boolean", "新标签页是否立即切换过去，默认 true")),
                new string[] { "url" });

            t["lianyue_navigate"] = MakeTool("lianyue_navigate",
                "让指定标签页（默认当前活动标签页）跳转到一个 http/https 网址。",
                Props2("url", P("string", "目标 http/https 网址"),
                       "tabId", P("number", "标签页 id，省略则用当前活动标签页")),
                new string[] { "url" });

            t["lianyue_activate_tab"] = MakeTool("lianyue_activate_tab",
                "切换到指定标签页（并把它所在窗口提到前台）。",
                Props("tabId", P("number", "标签页 id")), new string[] { "tabId" });

            t["lianyue_close_tab"] = MakeTool("lianyue_close_tab",
                "关闭指定标签页。",
                Props("tabId", P("number", "标签页 id")), new string[] { "tabId" });

            t["lianyue_go_back"] = MakeTool("lianyue_go_back",
                "让指定标签页（默认当前活动标签页）后退一页。",
                Props("tabId", P("number", "标签页 id，省略则用当前活动标签页")), null);

            t["lianyue_click"] = MakeTool("lianyue_click",
                "在页面里按 CSS 选择器点击一个元素（会先滚动到可见区域）。需要「完全控制」权限级别；如设置了允许域名，只在这些域名下生效。",
                Props2("selector", P("string", "CSS 选择器"),
                       "tabId", P("number", "标签页 id，省略则用当前活动标签页")),
                new string[] { "selector" });

            t["lianyue_type"] = MakeTool("lianyue_type",
                "在页面里按 CSS 选择器向输入框/文本域填入文字（触发 input/change 事件）；submit=true 时尝试提交所在表单。需要「完全控制」权限级别。",
                Props4("selector", P("string", "CSS 选择器"),
                       "text", P("string", "要填入的文字"),
                       "submit", P("boolean", "是否提交表单，默认 false"),
                       "tabId", P("number", "标签页 id，省略则用当前活动标签页")),
                new string[] { "selector", "text" });

            t["lianyue_wait_for"] = MakeTool("lianyue_wait_for",
                "等待页面里出现匹配 CSS 选择器的元素（轮询直到出现或超时，最多 15 秒）。需要「完全控制」权限级别。",
                Props3("selector", P("string", "CSS 选择器"),
                       "timeoutMs", P("number", "最长等待毫秒数，默认 5000，最大 15000"),
                       "tabId", P("number", "标签页 id，省略则用当前活动标签页")),
                new string[] { "selector" });

            t["lianyue_evaluate"] = MakeTool("lianyue_evaluate",
                "在页面里执行一段 JavaScript 表达式（同步求值，结果需可 JSON 序列化；不支持返回 Promise）并返回结果。能力很强，请只在可信页面使用；需要「完全控制」权限级别。若站点 CSP 禁止内联脚本会报错。",
                Props2("expression", P("string", "JavaScript 表达式，例如 document.title"),
                       "tabId", P("number", "标签页 id，省略则用当前活动标签页")),
                new string[] { "expression" });

            return t;
        }

        private static Dictionary<string, object> MakeTool(string name, string desc, Dictionary<string, object> props, string[] required)
        {
            Dictionary<string, object> t = new Dictionary<string, object>();
            t["name"] = name;
            t["description"] = desc;
            t["inputSchema"] = Schema(props, required);
            return t;
        }

        private static Dictionary<string, object> Props(string k1, Dictionary<string, object> v1)
        {
            Dictionary<string, object> p = new Dictionary<string, object>();
            p[k1] = v1;
            return p;
        }

        private static Dictionary<string, object> Props2(string k1, Dictionary<string, object> v1, string k2, Dictionary<string, object> v2)
        {
            Dictionary<string, object> p = new Dictionary<string, object>();
            p[k1] = v1; p[k2] = v2;
            return p;
        }

        private static Dictionary<string, object> Props3(string k1, Dictionary<string, object> v1, string k2, Dictionary<string, object> v2, string k3, Dictionary<string, object> v3)
        {
            Dictionary<string, object> p = new Dictionary<string, object>();
            p[k1] = v1; p[k2] = v2; p[k3] = v3;
            return p;
        }

        private static Dictionary<string, object> Props4(string k1, Dictionary<string, object> v1, string k2, Dictionary<string, object> v2, string k3, Dictionary<string, object> v3, string k4, Dictionary<string, object> v4)
        {
            Dictionary<string, object> p = new Dictionary<string, object>();
            p[k1] = v1; p[k2] = v2; p[k3] = v3; p[k4] = v4;
            return p;
        }

        private static Dictionary<string, object> ReadPageProps()
        {
            Dictionary<string, object> p = new Dictionary<string, object>();
            p["tabId"] = P("number", "标签页 id，省略则用当前活动标签页");
            p["maxChars"] = P("number", "最多返回多少个字符，默认 6000，范围 500–60000");
            return p;
        }

        private static Dictionary<string, object> Result(object id, object result)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["jsonrpc"] = "2.0";
            d["id"] = id;
            d["result"] = result;
            return d;
        }

        private static Dictionary<string, object> Error(object id, int code, string message)
        {
            Dictionary<string, object> e = new Dictionary<string, object>();
            e["code"] = code;
            e["message"] = message;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["jsonrpc"] = "2.0";
            d["id"] = id;
            e["data"] = null;
            e.Remove("data");
            d["error"] = e;
            return d;
        }

        private static Dictionary<string, object> ToolText(string text, bool isError)
        {
            Dictionary<string, object> block = new Dictionary<string, object>();
            block["type"] = "text";
            block["text"] = text;
            List<object> content = new List<object>();
            content.Add(block);
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["content"] = content;
            if (isError) { r["isError"] = true; }
            return r;
        }

        internal static string Handle(Bridge bridge, string raw)
        {
            object parsed;
            try { parsed = Program.Deserialize(raw); }
            catch (Exception ex)
            {
                Dictionary<string, object> err = Error(null, -32700, "JSON 解析失败：" + ex.Message);
                return Program.Serialize(err);
            }
            object[] batch = parsed as object[];
            if (batch != null)
            {
                List<object> outs = new List<object>();
                for (int i = 0; i < batch.Length; i++)
                {
                    Dictionary<string, object> one = HandleOne(bridge, batch[i]);
                    if (one != null) { outs.Add(one); }
                }
                if (outs.Count == 0) { return null; }
                return Program.Serialize(outs);
            }
            Dictionary<string, object> single = HandleOne(bridge, parsed);
            if (single == null) { return null; }
            return Program.Serialize(single);
        }

        private static string Str(Dictionary<string, object> d, string key)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) { return ""; }
            return Convert.ToString(d[key], CultureInfo.InvariantCulture);
        }

        private static Dictionary<string, object> HandleOne(Bridge bridge, object parsedObj)
        {
            Dictionary<string, object> d = parsedObj as Dictionary<string, object>;
            if (d == null)
            {
                return Error(null, -32600, "无效的 JSON-RPC 请求");
            }
            bool hasId = d.ContainsKey("id");
            object id = hasId ? d["id"] : null;
            string method = Str(d, "method");
            Dictionary<string, object> prms = d.ContainsKey("params") && d["params"] is Dictionary<string, object>
                ? (Dictionary<string, object>)d["params"] : new Dictionary<string, object>();

            try
            {
                if (method == "initialize")
                {
                    object pv = "2025-06-18";
                    if (prms.ContainsKey("protocolVersion") && prms["protocolVersion"] != null
                        && Convert.ToString(prms["protocolVersion"]).Length > 0)
                    {
                        pv = Convert.ToString(prms["protocolVersion"]);
                    }
                    Dictionary<string, object> caps = new Dictionary<string, object>();
                    Dictionary<string, object> tc = new Dictionary<string, object>();
                    tc["listChanged"] = false;
                    caps["tools"] = tc;
                    Dictionary<string, object> info = new Dictionary<string, object>();
                    info["name"] = Program.ServerName;
                    info["version"] = Program.ServerVersion;
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["protocolVersion"] = pv;
                    res["capabilities"] = caps;
                    res["serverInfo"] = info;
                    res["instructions"] = "这是莲阅浏览器（Firefox/Gecko 内核，便携版）的外部接入桥。浏览器需已在「莲阅设置 → 外部 Agent 接入」打开「隐私优先 · 本地 MCP 桥（推荐）」，且本进程与浏览器使用同一端口和令牌。可先用 lianyue_status 确认连接，再用 lianyue_list_tabs / lianyue_read_page 读取页面。";
                    return Result(id, res);
                }
                if (!hasId)
                {
                    // 通知（notifications/initialized、notifications/cancelled 等）不需要回复
                    return null;
                }
                if (method == "ping") { return Result(id, new Dictionary<string, object>()); }
                if (method == "tools/list")
                {
                    List<object> arr = new List<object>();
                    foreach (KeyValuePair<string, Dictionary<string, object>> kv in tools) { arr.Add(kv.Value); }
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["tools"] = arr;
                    return Result(id, res);
                }
                if (method == "resources/list")
                {
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["resources"] = new List<object>();
                    return Result(id, res);
                }
                if (method == "prompts/list")
                {
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["prompts"] = new List<object>();
                    return Result(id, res);
                }
                if (method == "tools/call")
                {
                    return HandleToolCall(bridge, id, prms);
                }
                return Error(id, -32601, "不支持的方法：" + method);
            }
            catch (Exception ex)
            {
                return Error(id, -32603, "内部错误：" + ex.Message);
            }
        }

        private static Dictionary<string, object> HandleToolCall(Bridge bridge, object id, Dictionary<string, object> prms)
        {
            string name = Str(prms, "name");
            Dictionary<string, object> args = prms.ContainsKey("arguments") && prms["arguments"] is Dictionary<string, object>
                ? (Dictionary<string, object>)prms["arguments"] : new Dictionary<string, object>();
            if (name != "lianyue_status" && !tools.ContainsKey(name))
            {
                return Result(id, ToolText("未知工具：" + name + "。可调用 tools/list 查看可用工具。", true));
            }
            if (name == "lianyue_status")
            {
                BridgeSession s = bridge.Current;
                Dictionary<string, object> st = new Dictionary<string, object>();
                st["ok"] = true;
                st["bridgeConnected"] = (s != null);
                st["port"] = bridge.Port;
                st["server"] = Program.ServerName + " " + Program.ServerVersion;
                st["extensionVersion"] = s != null ? s.ExtVersion : "";
                st["pendingCalls"] = bridge.PendingCount;
                return Result(id, ToolText(Program.Serialize(st), false));
            }

            int timeoutMs = 60000;
            if (name == "lianyue_wait_for")
            {
                int want = 5000;
                if (args.ContainsKey("timeoutMs") && args["timeoutMs"] != null)
                {
                    int.TryParse(Convert.ToString(args["timeoutMs"], CultureInfo.InvariantCulture), out want);
                }
                timeoutMs = Math.Max(5000, Math.Min(15000, want)) + 10000;
            }
            else if (name == "lianyue_click" || name == "lianyue_type") { timeoutMs = 30000; }

            string envelope = bridge.Call(name, args, timeoutMs);
            Dictionary<string, object> env;
            try { env = Program.Deserialize(envelope) as Dictionary<string, object>; }
            catch { env = null; }
            if (env == null)
            {
                return Result(id, ToolText("桥返回了无法解析的响应。", true));
            }
            bool ok = env.ContainsKey("ok") && env["ok"] is bool && (bool)env["ok"];
            if (!ok)
            {
                string msg = env.ContainsKey("error") && env["error"] != null ? Convert.ToString(env["error"]) : "未知错误";
                string code = env.ContainsKey("code") && env["code"] != null ? Convert.ToString(env["code"]) : "";
                string text = msg + (code.Length > 0 ? "（" + code + "）" : "");
                return Result(id, ToolText(text, true));
            }
            object resultObj = env.ContainsKey("result") ? env["result"] : null;
            return Result(id, ToolText(Program.Serialize(resultObj), false));
        }
    }

    /* ====================== 桥（TCP / WebSocket + HTTP） ====================== */

    internal sealed class PendingCall
    {
        public string Id;
        public ManualResetEvent Done = new ManualResetEvent(false);
        public volatile bool Resolved;
        public volatile string ResultJson;
    }

    internal sealed class Bridge
    {
        private readonly int port;
        private readonly string token;
        private TcpListener listener;
        private readonly object sync = new object();
        private readonly Dictionary<string, PendingCall> pending = new Dictionary<string, PendingCall>();
        private volatile BridgeSession current;
        private int seq;

        public bool HttpEnabled;
        public int Port { get { return port; } }
        public BridgeSession Current { get { return current; } }
        public int PendingCount { get { lock (sync) { return pending.Count; } } }

        public Bridge(int port, string token)
        {
            this.port = port;
            this.token = token;
        }

        public void Start()
        {
            listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
            Thread t = new Thread(AcceptLoop);
            t.IsBackground = true;
            t.Start();
        }

        private void AcceptLoop()
        {
            while (true)
            {
                TcpClient c;
                try { c = listener.AcceptTcpClient(); }
                catch { break; }
                try { c.NoDelay = true; } catch { }
                Thread t = new Thread(ClientThread);
                t.IsBackground = true;
                t.Start(c);
            }
        }

        internal bool TokenOk(string candidate)
        {
            if (candidate == null) { return false; }
            if (candidate.Length != token.Length) { return false; }
            int diff = 0;
            for (int i = 0; i < token.Length; i++) { diff |= token[i] ^ candidate[i]; }
            return diff == 0;
        }

        internal void SetSession(BridgeSession s)
        {
            BridgeSession old;
            lock (sync) { old = current; current = s; }
            if (old != null && !object.ReferenceEquals(old, s)) { try { old.Close(); } catch { } }
        }

        internal void ClearSession(BridgeSession s)
        {
            lock (sync) { if (object.ReferenceEquals(current, s)) { current = null; } }
        }

        internal void Resolve(string id, string json)
        {
            lock (sync)
            {
                PendingCall p;
                if (id != null && pending.TryGetValue(id, out p))
                {
                    p.ResultJson = json;
                    p.Resolved = true;
                    p.Done.Set();
                }
            }
        }

        public string Call(string tool, Dictionary<string, object> args, int timeoutMs)
        {
            string id = "c" + Interlocked.Increment(ref seq);
            PendingCall p = new PendingCall();
            p.Id = id;
            lock (sync) { pending[id] = p; }
            try
            {
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "call";
                msg["id"] = id;
                msg["tool"] = tool;
                msg["args"] = args ?? new Dictionary<string, object>();
                string frame = Program.Serialize(msg);

                bool sent = false;
                DateTime deadline = DateTime.UtcNow.AddMilliseconds(10000);
                while (DateTime.UtcNow < deadline)
                {
                    BridgeSession s = current;
                    if (s != null && s.Alive)
                    {
                        try { s.SendText(frame); sent = true; break; }
                        catch { s.Close(); }
                    }
                    Thread.Sleep(100);
                }
                if (!sent)
                {
                    return ErrorJson("bridge_not_connected",
                        "莲阅浏览器还没有连接到本机桥（127.0.0.1:" + port + "）。请打开莲阅浏览器，在「莲阅设置 → 外部 Agent 接入」选择「隐私优先 · 本地 MCP 桥（推荐）」并保存；并确认本进程的 --port 与 --token 与设置页里的一致。");
                }
                if (!p.Done.WaitOne(timeoutMs))
                {
                    return ErrorJson("timeout", "等待莲阅浏览器响应超时（" + (timeoutMs / 1000) + " 秒）。");
                }
                return p.ResultJson;
            }
            finally
            {
                lock (sync) { pending.Remove(id); }
            }
        }

        private static string ErrorJson(string code, string message)
        {
            Dictionary<string, object> env = new Dictionary<string, object>();
            env["ok"] = false;
            env["code"] = code;
            env["error"] = message;
            return Program.Serialize(env);
        }

        private void ClientThread(object o)
        {
            TcpClient c = (TcpClient)o;
            try
            {
                using (c)
                {
                    c.ReceiveTimeout = 15000;
                    HandleHttp(c);
                }
            }
            catch { }
        }

        private static readonly Encoding AsciiNoBom = Encoding.ASCII;

        private void HandleHttp(TcpClient c)
        {
            NetworkStream s = c.GetStream();
            List<byte> buf = new List<byte>(1024);
            byte[] one = new byte[1];
            while (buf.Count < 32768)
            {
                int n = s.Read(one, 0, 1);
                if (n <= 0) { return; }
                buf.Add(one[0]);
                int len = buf.Count;
                if (len >= 4 && buf[len - 4] == 13 && buf[len - 3] == 10 && buf[len - 2] == 13 && buf[len - 1] == 10) { break; }
            }
            string head = Encoding.ASCII.GetString(buf.ToArray());
            string[] lines = head.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0 || lines[0].Length == 0) { return; }
            string[] first = lines[0].Split(' ');
            if (first.Length < 2) { return; }
            string method = first[0].ToUpperInvariant();
            string target = first[1];
            string path = target;
            string query = "";
            int q = target.IndexOf('?');
            if (q >= 0) { path = target.Substring(0, q); query = target.Substring(q + 1); }

            Dictionary<string, string> headers = new Dictionary<string, string>();
            for (int i = 1; i < lines.Length; i++)
            {
                string ln = lines[i];
                if (ln.Length == 0) { break; }
                int colon = ln.IndexOf(':');
                if (colon <= 0) { continue; }
                string k = ln.Substring(0, colon).Trim().ToLowerInvariant();
                string v = ln.Substring(colon + 1).Trim();
                headers[k] = v;
            }

            string upgrade;
            headers.TryGetValue("upgrade", out upgrade);
            if (upgrade != null && upgrade.ToLowerInvariant().Contains("websocket") && path == "/bridge")
            {
                HandleWebSocket(c, s, headers, query);
                return;
            }
            if (method == "GET" && path == "/health")
            {
                Dictionary<string, object> h = new Dictionary<string, object>();
                h["ok"] = true;
                h["bridge"] = (current != null);
                h["server"] = Program.ServerName + " " + Program.ServerVersion;
                Respond(s, 200, "OK", "application/json; charset=utf-8", Program.Serialize(h));
                return;
            }
            if (HttpEnabled && method == "POST" && path == "/mcp")
            {
                string auth;
                headers.TryGetValue("authorization", out auth);
                string cand = "";
                if (auth != null && auth.StartsWith("Bearer ")) { cand = auth.Substring(7).Trim(); }
                if (cand.Length == 0) { cand = QueryValue(query, "token"); }
                if (!TokenOk(cand))
                {
                    Respond(s, 401, "Unauthorized", "application/json; charset=utf-8", "{\"error\":\"unauthorized\"}");
                    return;
                }
                int clen = 0;
                string cls;
                if (headers.TryGetValue("content-length", out cls)) { int.TryParse(cls, out clen); }
                if (clen < 0 || clen > 16 * 1024 * 1024) { Respond(s, 413, "Payload Too Large", "text/plain", "too large"); return; }
                byte[] body = new byte[clen];
                int got = 0;
                while (got < clen)
                {
                    int n = s.Read(body, got, clen - got);
                    if (n <= 0) { break; }
                    got += n;
                }
                string raw = Encoding.UTF8.GetString(body, 0, got);
                string resp = Rpc.Handle(this, raw);
                if (resp == null)
                {
                    Respond(s, 202, "Accepted", "text/plain; charset=utf-8", "");
                    return;
                }
                Respond(s, 200, "OK", "application/json; charset=utf-8", resp);
                return;
            }
            Respond(s, 404, "Not Found", "text/plain; charset=utf-8", "not found");
        }

        private static string QueryValue(string query, string key)
        {
            if (string.IsNullOrEmpty(query)) { return ""; }
            string[] parts = query.Split('&');
            for (int i = 0; i < parts.Length; i++)
            {
                int eq = parts[i].IndexOf('=');
                string k = eq >= 0 ? parts[i].Substring(0, eq) : parts[i];
                if (k == key)
                {
                    string v = eq >= 0 ? parts[i].Substring(eq + 1) : "";
                    try { return Uri.UnescapeDataString(v.Replace('+', ' ')); } catch { return v; }
                }
            }
            return "";
        }

        private static void Respond(NetworkStream s, int code, string reason, string contentType, string body)
        {
            byte[] payload = Encoding.UTF8.GetBytes(body ?? "");
            StringBuilder sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(code).Append(' ').Append(reason).Append("\r\n");
            sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
            sb.Append("Content-Length: ").Append(payload.Length).Append("\r\n");
            sb.Append("Cache-Control: no-store\r\n");
            sb.Append("Connection: close\r\n\r\n");
            byte[] headBytes = Encoding.ASCII.GetBytes(sb.ToString());
            s.Write(headBytes, 0, headBytes.Length);
            if (payload.Length > 0) { s.Write(payload, 0, payload.Length); }
            s.Flush();
        }

        private void HandleWebSocket(TcpClient c, NetworkStream s, Dictionary<string, string> headers, string query)
        {
            string cand = QueryValue(query, "token");
            if (!TokenOk(cand))
            {
                Respond(s, 403, "Forbidden", "text/plain; charset=utf-8", "bad token");
                return;
            }
            string key;
            if (!headers.TryGetValue("sec-websocket-key", out key) || key.Length == 0)
            {
                Respond(s, 400, "Bad Request", "text/plain; charset=utf-8", "missing key");
                return;
            }
            string accept;
            using (SHA1 sha = SHA1.Create())
            {
                byte[] h = sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
                accept = Convert.ToBase64String(h);
            }
            string resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n";
            byte[] rb = Encoding.ASCII.GetBytes(resp);
            s.Write(rb, 0, rb.Length);
            s.Flush();

            BridgeSession sess = new BridgeSession(this, c, s);
            SetSession(sess);
            try
            {
                sess.SendText("{\"type\":\"hello\",\"server\":\"" + Program.ServerName + "\",\"version\":\"" + Program.ServerVersion + "\"}");
            }
            catch { }
            try { sess.Run(); }
            finally
            {
                sess.Close();
                ClearSession(sess);
            }
        }
    }

    internal sealed class BridgeSession
    {
        private readonly Bridge bridge;
        private readonly TcpClient client;
        private readonly NetworkStream stream;
        private readonly object writeLock = new object();
        private Timer pingTimer;
        public volatile bool Alive = true;
        public volatile string ExtVersion = "";

        public BridgeSession(Bridge bridge, TcpClient client, NetworkStream stream)
        {
            this.bridge = bridge;
            this.client = client;
            this.stream = stream;
        }

        public void SendText(string text)
        {
            SendFrame(1, Encoding.UTF8.GetBytes(text));
        }

        private void SendFrame(int opcode, byte[] payload)
        {
            lock (writeLock)
            {
                if (!Alive) { throw new IOException("closed"); }
                List<byte> h = new List<byte>(payload.Length + 10);
                h.Add((byte)(0x80 | opcode));
                if (payload.Length < 126)
                {
                    h.Add((byte)payload.Length);
                }
                else if (payload.Length <= 0xFFFF)
                {
                    h.Add((byte)126);
                    h.Add((byte)((payload.Length >> 8) & 0xFF));
                    h.Add((byte)(payload.Length & 0xFF));
                }
                else
                {
                    h.Add((byte)127);
                    long len = payload.Length;
                    for (int i = 7; i >= 0; i--) { h.Add((byte)((len >> (8 * i)) & 0xFF)); }
                }
                byte[] hb = h.ToArray();
                stream.Write(hb, 0, hb.Length);
                if (payload.Length > 0) { stream.Write(payload, 0, payload.Length); }
                stream.Flush();
            }
        }

        public void Close()
        {
            if (!Alive) { return; }
            Alive = false;
            try { if (pingTimer != null) { pingTimer.Dispose(); } } catch { }
            try { client.Close(); } catch { }
        }

        private static byte[] ReadExact(Stream s, int count)
        {
            byte[] buf = new byte[count];
            int got = 0;
            while (got < count)
            {
                int n = s.Read(buf, got, count - got);
                if (n <= 0) { throw new IOException("eof"); }
                got += n;
            }
            return buf;
        }

        public void Run()
        {
            pingTimer = new Timer(delegate
            {
                if (!Alive) { return; }
                try { SendText("{\"type\":\"ping\"}"); }
                catch { Close(); }
            }, null, 20000, 20000);

            MemoryStream fragment = null;
            int fragmentOpcode = 0;
            while (Alive)
            {
                byte[] h2 = ReadExact(stream, 2);
                bool fin = (h2[0] & 0x80) != 0;
                int opcode = h2[0] & 0x0F;
                bool masked = (h2[1] & 0x80) != 0;
                long len = h2[1] & 0x7F;
                if (len == 126)
                {
                    byte[] b = ReadExact(stream, 2);
                    len = ((long)b[0] << 8) | b[1];
                }
                else if (len == 127)
                {
                    byte[] b = ReadExact(stream, 8);
                    len = 0;
                    for (int i = 0; i < 8; i++) { len = (len << 8) | b[i]; }
                }
                if (len > 32L * 1024 * 1024) { break; }
                byte[] mask = masked ? ReadExact(stream, 4) : null;
                byte[] payload = len > 0 ? ReadExact(stream, (int)len) : new byte[0];
                if (masked)
                {
                    for (int i = 0; i < payload.Length; i++) { payload[i] ^= mask[i & 3]; }
                }

                if (opcode == 8) { try { SendFrame(8, new byte[0]); } catch { } break; }
                if (opcode == 9) { try { SendFrame(10, payload); } catch { } continue; }
                if (opcode == 10) { continue; }

                if (opcode == 0 && fragment != null)
                {
                    fragment.Write(payload, 0, payload.Length);
                    if (fin)
                    {
                        byte[] all = fragment.ToArray();
                        fragment = null;
                        string text = Encoding.UTF8.GetString(all);
                        if (fragmentOpcode == 1) { HandleMessage(text); }
                        fragmentOpcode = 0;
                    }
                    continue;
                }
                if (opcode == 1)
                {
                    if (fin) { HandleMessage(Encoding.UTF8.GetString(payload)); }
                    else
                    {
                        fragment = new MemoryStream();
                        fragment.Write(payload, 0, payload.Length);
                        fragmentOpcode = 1;
                    }
                }
            }
        }

        private static string S(Dictionary<string, object> d, string key)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) { return ""; }
            return Convert.ToString(d[key], CultureInfo.InvariantCulture);
        }

        private void HandleMessage(string text)
        {
            Dictionary<string, object> d;
            try { d = Program.Deserialize(text) as Dictionary<string, object>; }
            catch { return; }
            if (d == null) { return; }
            string type = S(d, "type");
            if (type == "hello")
            {
                ExtVersion = S(d, "version");
                try { Console.Error.WriteLine("lianyue-mcp: 浏览器扩展已连接（版本 " + ExtVersion + "）"); } catch { }
                return;
            }
            if (type == "ping") { try { SendText("{\"type\":\"pong\"}"); } catch { } return; }
            if (type == "pong") { return; }
            if (type == "result")
            {
                string id = S(d, "id");
                bool ok = d.ContainsKey("ok") && d["ok"] is bool && (bool)d["ok"];
                Dictionary<string, object> env = new Dictionary<string, object>();
                env["ok"] = ok;
                if (ok)
                {
                    env["result"] = d.ContainsKey("result") ? d["result"] : null;
                }
                else
                {
                    env["error"] = d.ContainsKey("error") && d["error"] != null ? Convert.ToString(d["error"]) : "执行失败";
                    env["code"] = d.ContainsKey("code") && d["code"] != null ? Convert.ToString(d["code"]) : "";
                }
                bridge.Resolve(id, Program.Serialize(env));
            }
        }
    }
}
