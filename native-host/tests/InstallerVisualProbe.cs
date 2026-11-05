using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class InstallerVisualProbe
{
    private static int Main(string[] args)
    {
        bool standalonePreview = args.Length == 0;
        if (!standalonePreview && args.Length < 2)
        {
            Console.Error.WriteLine("Usage: InstallerVisualProbe <installer-assembly> <output.png> [installer|complete|uninstaller]");
            return 2;
        }

        string executableName = Path.GetFileNameWithoutExtension(Application.ExecutablePath);
        string installerAssembly = standalonePreview
            ? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "installer-preview-dist", "0.1.0", "DeskFlow.exe")
            : args[0];
        string outputPath = standalonePreview
            ? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, executableName + ".png")
            : args[1];
        string mode = standalonePreview
            ? (executableName.IndexOf("Uninstaller", StringComparison.OrdinalIgnoreCase) >= 0
                ? "uninstaller" : "installer")
            : args.Length > 2 ? args[2].Trim().ToLowerInvariant() : "installer";
        Assembly assembly = Assembly.LoadFrom(Path.GetFullPath(installerAssembly));
        string installRoot = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs", "DeskFlow");
        Type program;
        Type paletteType;
        Type dialogType;
        object[] dialogArguments;
        if (mode == "uninstaller")
        {
            using (Stream resource = assembly.GetManifestResourceStream("DeskFlow.Uninstaller.exe"))
            using (MemoryStream memory = new MemoryStream())
            {
                if (resource == null) throw new InvalidDataException("Installer omitted the embedded uninstaller");
                resource.CopyTo(memory);
                assembly = Assembly.Load(memory.ToArray());
            }
            program = assembly.GetType("DeskFlow.Package.UninstallerProgram", true);
            paletteType = program.GetNestedType("Palette", BindingFlags.NonPublic);
            dialogType = program.GetNestedType("UninstallDialog", BindingFlags.NonPublic);
            dialogArguments = new object[] { installRoot, null };
        }
        else
        {
            program = assembly.GetType("DeskFlow.Package.Program", true);
            paletteType = program.GetNestedType("InstallerPalette", BindingFlags.NonPublic);
            dialogType = program.GetNestedType(mode == "complete" ? "InstallCompleteDialog" : "InstallerDialog",
                BindingFlags.NonPublic);
            dialogArguments = mode == "complete"
                ? new object[] { installRoot, null }
                : new object[] { "0.1.0", installRoot, null };
        }
        MethodInfo createPalette = paletteType.GetMethod("Create", BindingFlags.Static | BindingFlags.NonPublic);
        object palette = createPalette.Invoke(null, new object[] { false, ColorTranslator.FromHtml("#DE7622") });
        dialogArguments[dialogArguments.Length - 1] = palette;

        using (Form dialog = (Form)Activator.CreateInstance(dialogType,
            BindingFlags.Instance | BindingFlags.NonPublic, null,
            dialogArguments, CultureInfo.InvariantCulture))
        using (Bitmap bitmap = new Bitmap(dialog.Width, dialog.Height, PixelFormat.Format32bppArgb))
        {
            if (standalonePreview || args.Length > 3 && String.Equals(args[3], "show", StringComparison.OrdinalIgnoreCase))
            {
                if (mode == "uninstaller") DisableUninstallAction(dialog);
                dialog.ShowDialog();
                return 0;
            }
            dialog.Show();
            Application.DoEvents();
            dialog.PerformLayout();
            bitmap.MakeTransparent();
            dialog.DrawToBitmap(bitmap, new Rectangle(Point.Empty, dialog.Size));
            bitmap.Save(Path.GetFullPath(outputPath), ImageFormat.Png);
            dialog.Hide();
            Console.WriteLine(mode.ToUpperInvariant() + "_VISUAL=" + dialog.Width + "x" + dialog.Height);
        }
        return 0;
    }

    private static void DisableUninstallAction(Control parent)
    {
        foreach (Control child in parent.Controls)
        {
            if (child is Button && String.Equals(child.Text, "确认卸载", StringComparison.Ordinal))
                child.Enabled = false;
            DisableUninstallAction(child);
        }
    }
}
