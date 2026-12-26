// Quizi.exe: startet das eigentliche Programm ohne schwarzes Fenster und meldet Fehler.
// Wird von scripts/package.ts mit dem C#-Compiler übersetzt, der zu jedem Windows gehört (C# 5).
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("Quizi")]
[assembly: AssemblyProduct("Quizi")]

static class Start
{
    const long MaxLogBytes = 1024 * 1024;

    [STAThread]
    static int Main(string[] args)
    {
        string data = Environment.GetEnvironmentVariable("QUIZI_DATA")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Quizi");
        string logFile = Path.Combine(data, "quizi.log");
        try
        {
            string program = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "programm");
            var info = new ProcessStartInfo(Path.Combine(program, "node.exe"));
            info.Arguments = "\"" + Path.Combine(program, "dist", "server.cjs") + "\"";
            // Doppelklick auf eine .quiz-Datei. Dateinamen enthalten unter Windows nie Anführungszeichen.
            if (args.Length > 0) info.Arguments += " \"" + Path.GetFullPath(args[0]) + "\"";
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WorkingDirectory = program;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            info.EnvironmentVariables["QUIZI_APP"] = "1";

            using (StreamWriter log = OpenLog(data, logFile))
            using (var node = new Process())
            {
                DataReceivedEventHandler write = delegate(object sender, DataReceivedEventArgs e)
                {
                    if (e.Data == null || log == null) return;
                    lock (log) log.WriteLine(e.Data);
                };
                node.StartInfo = info;
                node.OutputDataReceived += write;
                node.ErrorDataReceived += write;
                node.Start();
                node.BeginOutputReadLine();
                node.BeginErrorReadLine();
                node.WaitForExit();
                if (node.ExitCode == 0) return 0;
            }
            Fail("Quizi wurde unerwartet beendet. Bitte starte es noch einmal.\n\nEinzelheiten: " + logFile);
        }
        catch (Exception e)
        {
            Fail("Quizi konnte nicht starten: " + e.Message);
        }
        return 1;
    }

    /// Das Protokoll ist nur eine Hilfe. Ist es gesperrt, startet das Programm trotzdem.
    static StreamWriter OpenLog(string folder, string file)
    {
        try
        {
            Directory.CreateDirectory(folder);
            bool tooLong = File.Exists(file) && new FileInfo(file).Length > MaxLogBytes;
            var stream = new FileStream(file, tooLong ? FileMode.Create : FileMode.Append, FileAccess.Write, FileShare.ReadWrite);
            var log = new StreamWriter(stream, new UTF8Encoding(false));
            log.AutoFlush = true;
            log.WriteLine("--- " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
            return log;
        }
        catch (Exception)
        {
            return null;
        }
    }

    static void Fail(string text)
    {
        MessageBox.Show(text, "Quizi", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}
