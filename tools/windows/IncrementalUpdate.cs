using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class IncrementalUpdate
{
    private const string Title = "噜咪工作台更新";
    private const string ExeName = "噜咪工作台.exe";
    private const string RemoveExe = "Uninstall 噜咪工作台.exe";
    private const string ProductId = "dca63cd3-6990-5390-aef8-e6a279a26377";
    private const string InstallKey = @"Software\" + ProductId;
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + ProductId;
    private const string VersionFile = "resources/lumi/package.json";
    private const string Pending = ".lumi-update.pending";
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    private static readonly Regex Digest = new Regex(@"\A[a-f0-9]{64}\z", RegexOptions.CultureInvariant);

    public sealed class Change
    {
        public string file { get; set; }
        public string before { get; set; }
        public string after { get; set; }
    }

    public sealed class Manifest
    {
        public string from { get; set; }
        public string to { get; set; }
        public bool repair { get; set; }
        public Change[] changes { get; set; }
    }

    public sealed class Work
    {
        public int slot { get; set; }
        public string file { get; set; }
        public string before { get; set; }
        public string after { get; set; }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool quiet = args.Contains("--quiet");
        string scratch = Option(args, "--test-root");
        string report = Option(args, "--report");
        try
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("LumiUpdate"))
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                Manifest manifest;
                using (var input = new StreamReader(archive.GetEntry("manifest.json").Open(), Encoding.UTF8))
                    manifest = Json.Deserialize<Manifest>(input.ReadToEnd());

                string root = FindRoot(scratch);
                int count = Apply(root, manifest, archive, scratch == null);
                if (!quiet)
                    MessageBox.Show("已更新到 " + manifest.to + "。本次写入 " + count + " 个应用文件。", Title,
                        MessageBoxButtons.OK, MessageBoxIcon.Information);
                WriteReport(report, new { version = manifest.to, changed = count });
                return 0;
            }
        }
        catch (Exception ex)
        {
            if (!quiet) MessageBox.Show(ex.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            WriteReport(report, new { error = ex.Message, details = ex.ToString() });
            return 1;
        }
    }

    private static string Option(string[] args, string option)
    {
        int i = Array.IndexOf(args, option);
        return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
    }

    private static void WriteReport(string path, object value)
    {
        if (path != null) File.WriteAllText(path, Json.Serialize(value), new UTF8Encoding(false));
    }

    private static string FindRoot(string scratch)
    {
        using (var key = Registry.CurrentUser.OpenSubKey(InstallKey))
        {
            var registered = key == null ? null : key.GetValue("InstallLocation") as string;
            var nearPackage = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "lumi-workbench");
            if (scratch != null) return Path.GetFullPath(scratch);
            if (registered != null && File.Exists(Path.Combine(registered, ExeName))) return Path.GetFullPath(registered);
            return nearPackage;
        }
    }

    private static int Apply(string root, Manifest manifest, ZipArchive archive, bool register)
    {
        string application = SafePath(root, ExeName);
        if (!Directory.Exists(root) || !File.Exists(application))
            throw new IOException("找不到现有的噜咪工作台应用目录。");
        foreach (var app in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(ExeName)))
        {
            using (app)
            {
                if (app.HasExited) continue;
                try
                {
                    if (String.Equals(app.MainModule.FileName, application, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("请先从系统托盘退出噜咪工作台，再运行此更新包。");
                }
                catch (InvalidOperationException)
                {
                    if (!app.HasExited) throw;
                }
            }
        }

        string mutexName;
        using (var sha = SHA256.Create())
            mutexName = "Local\\LumiWorkbenchUpdate-" + Hex(sha.ComputeHash(Encoding.UTF8.GetBytes(root.ToUpperInvariant())));
        using (var mutex = new System.Threading.Mutex(false, mutexName))
        {
            try
            {
                if (!mutex.WaitOne(0)) throw new IOException("此目录正在更新，请等待已有更新结束。");
            }
            catch (System.Threading.AbandonedMutexException) { }
            try
            {
                string journal = SafePath(root, Pending);
                Recover(root, journal);
                int changed = ApplyUnlocked(root, journal, manifest, archive);
                if (register)
                {
                    try { Register(root, manifest.to, manifest.repair); }
                    catch (Exception ex)
                    {
                        throw new IOException("应用文件已更新。请重新运行此更新包，完成 Windows 安装登记。", ex);
                    }
                }
                return changed;
            }
            finally { mutex.ReleaseMutex(); }
        }
    }

    private static int ApplyUnlocked(string root, string journal, Manifest manifest, ZipArchive archive)
    {
        var versionFile = SafePath(root, VersionFile);
        var identity = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(versionFile));
        var version = identity.ContainsKey("version") ? identity["version"] as string : null;
        if (!identity.ContainsKey("name") || !Equals(identity["name"], "lumi-workbench") ||
            (version != manifest.from && version != manifest.to))
            throw new IOException("此更新适用于 " + manifest.from + "，当前目录版本为 " + version + "。");

        var plan = new List<Work>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < manifest.changes.Length; i++)
        {
            var item = manifest.changes[i];
            if (!seen.Add(item.file) || (item.before != null && !Digest.IsMatch(item.before)) ||
                (item.after != null && !Digest.IsMatch(item.after)) || item.before == item.after)
                throw new IOException("更新包的文件清单无效。");
            string file = SafePath(root, item.file);
            string actual = File.Exists(file) ? Hash(file) : null;
            if (actual == item.after) continue;
            if (actual != item.before && !(manifest.repair && actual == null))
                throw new IOException("当前文件与预期版本不同，请核对「" + item.file + "」。");
            plan.Add(new Work { slot = i, file = item.file, before = actual, after = item.after });
        }
        if (plan.Count == 0) return 0;

        Directory.CreateDirectory(journal);
        try
        {
            foreach (var work in plan.Where(item => item.after != null))
            {
                var entry = archive.GetEntry("slot-" + work.slot);
                if (entry == null) throw new IOException("更新包缺少应用文件。");
                string staged = Slot(journal, work, ".new");
                using (var input = entry.Open())
                using (var output = new FileStream(staged, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    input.CopyTo(output);
                    output.Flush(true);
                }
                if (Hash(staged) != work.after) throw new IOException("更新文件校验失败。");
            }
            WriteMarker(Path.Combine(journal, "plan.tmp"), Json.Serialize(plan));
            File.Move(Path.Combine(journal, "plan.tmp"), Path.Combine(journal, "plan.json"));
            foreach (var work in plan)
            {
                string file = SafePath(root, work.file);
                string actual = File.Exists(file) ? Hash(file) : null;
                if (actual != work.before) throw new IOException("更新期间文件发生变化，请重新检查应用目录。");
                if (work.before != null && work.after != null)
                    File.Replace(Slot(journal, work, ".new"), file, Slot(journal, work, ".old"));
                else if (work.before != null)
                    File.Move(file, Slot(journal, work, ".old"));
                else
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    File.Move(Slot(journal, work, ".new"), file);
                }
            }
            WriteMarker(Path.Combine(journal, "done"), "complete");
        }
        catch
        {
            Recover(root, journal);
            throw;
        }
        Recover(root, journal);
        return plan.Count;
    }

    private static void Recover(string root, string journal)
    {
        if (!Directory.Exists(journal)) return;
        string planFile = Path.Combine(journal, "plan.json");
        string done = Path.Combine(journal, "done");
        var entries = Directory.GetFileSystemEntries(journal);
        foreach (string entry in entries)
        {
            if (!Regex.IsMatch(Path.GetFileName(entry), @"\A(?:[0-9]+\.(?:old|new)|plan\.(?:json|tmp)|done)\z") ||
                (File.GetAttributes(entry) & (FileAttributes.ReparsePoint | FileAttributes.Directory)) != 0)
                throw new IOException("存在无法核对的更新备份，请保留原目录。");
        }

        if (File.Exists(planFile) && !File.Exists(done))
        {
            var plan = Json.Deserialize<Work[]>(File.ReadAllText(planFile));
            foreach (var work in plan.Reverse())
            {
                string file = SafePath(root, work.file);
                string backup = Slot(journal, work, ".old");
                if (File.Exists(backup))
                {
                    if (Hash(backup) != work.before) throw new IOException("更新备份校验失败。");
                    if (File.Exists(file)) File.Replace(backup, file, null);
                    else File.Move(backup, file);
                }
                else if (work.before == null && File.Exists(file))
                {
                    if (Hash(file) != work.after) throw new IOException("更新期间有文件被其他程序改动。");
                    File.Delete(file);
                }
                else if (work.before != null && (!File.Exists(file) || Hash(file) != work.before))
                    throw new IOException("更新备份缺失，请保留原目录。");
            }
        }
        foreach (string entry in entries.Where(file => file != planFile && file != done)) File.Delete(entry);
        File.Delete(planFile);
        File.Delete(done);
        Directory.Delete(journal);
    }

    private static string SafePath(string root, string relative)
    {
        var parts = relative.Split('/');
        var current = root;
        if (Path.IsPathRooted(relative) || parts.Any(part => part.Length == 0 || part == "." || part == ".." ||
            part.EndsWith(".") || part.EndsWith(" ") || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0))
            throw new IOException("应用路径无效。");
        CheckAttributes(current);
        foreach (string part in parts)
        {
            current = Path.Combine(current, part);
            CheckAttributes(current);
        }
        return current;
    }

    private static void CheckAttributes(string path)
    {
        try
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) throw new IOException("应用路径包含重定向。");
        }
        catch (FileNotFoundException) { }
        catch (DirectoryNotFoundException) { }
    }

    private static string Slot(string folder, Work work, string suffix)
    {
        return Path.Combine(folder, work.slot.ToString(System.Globalization.CultureInfo.InvariantCulture) + suffix);
    }

    private static void WriteMarker(string file, string text)
    {
        using (var stream = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        {
            byte[] bytes = Encoding.UTF8.GetBytes(text);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush(true);
        }
    }

    private static string Hash(string path)
    {
        using (var stream = File.OpenRead(path))
        using (var sha = SHA256.Create()) return Hex(sha.ComputeHash(stream));
    }

    private static string Hex(byte[] bytes)
    {
        return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
    }

    private static void Register(string root, string version, bool repair)
    {
        string uninstall = SafePath(root, RemoveExe);
        if (!File.Exists(uninstall)) throw new IOException("找不到卸载组件。");
        using (var key = Registry.CurrentUser.CreateSubKey(InstallKey))
        {
            key.SetValue("InstallLocation", root);
            key.SetValue("KeepShortcuts", "true");
            key.SetValue("ShortcutName", "噜咪工作台");
        }
        using (var key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", "噜咪工作台 " + version);
            key.SetValue("DisplayVersion", version);
            key.SetValue("DisplayIcon", Path.Combine(root, ExeName) + ",0");
            key.SetValue("InstallLocation", root);
            key.SetValue("UninstallString", "\"" + uninstall + "\" /currentuser");
            key.SetValue("QuietUninstallString", "\"" + uninstall + "\" /currentuser /S");
            key.SetValue("NoModify", 1);
            key.SetValue("NoRepair", 1);
        }
        if (repair)
        {
            CreateShortcut(Environment.SpecialFolder.DesktopDirectory, root);
            CreateShortcut(Environment.SpecialFolder.Programs, root);
        }
    }

    private static void CreateShortcut(Environment.SpecialFolder folder, string root)
    {
        string path = Path.Combine(Environment.GetFolderPath(folder), "噜咪工作台.lnk");
        if (File.Exists(path)) return;
        var type = Type.GetTypeFromProgID("WScript.Shell");
        object shell = Activator.CreateInstance(type);
        object shortcut = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
        Type target = shortcut.GetType();
        target.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { Path.Combine(root, ExeName) });
        target.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { root });
        target.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, new object[0]);
    }
}
