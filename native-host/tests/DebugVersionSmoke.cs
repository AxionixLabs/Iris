using System;
using System.IO;
using System.Reflection;

internal static class DebugVersionSmoke
{
    private static int Main(string[] args)
    {
        if (args.Length < 3)
        {
            Console.Error.WriteLine("Usage: DebugVersionSmoke <host> <editable:true|false> <version>");
            return 2;
        }
        try
        {
            Assembly host = Assembly.LoadFrom(Path.GetFullPath(args[0]));
            Type type = host.GetType("DeskFlow.Native.ApplicationVersion", true);
            PropertyInfo editableProperty = type.GetProperty(
                "DebugVersionEditable", BindingFlags.Static | BindingFlags.NonPublic);
            PropertyInfo currentProperty = type.GetProperty(
                "Current", BindingFlags.Static | BindingFlags.NonPublic);
            MethodInfo setter = type.GetMethod("SetDebugVersion", BindingFlags.Static | BindingFlags.NonPublic,
                null, new[] { typeof(string) }, null);
            MethodInfo unlockedSetter = type.GetMethod("SetDebugVersion", BindingFlags.Static | BindingFlags.NonPublic,
                null, new[] { typeof(string), typeof(bool) }, null);
            bool expectedEditable = Boolean.Parse(args[1]);
            bool actualEditable = Convert.ToBoolean(editableProperty.GetValue(null, null));
            if (actualEditable != expectedEditable)
                throw new InvalidOperationException("editable flag mismatch");
            if (expectedEditable)
            {
                setter.Invoke(null, new object[] { args[2] });
                string current = Convert.ToString(currentProperty.GetValue(null, null));
                if (!String.Equals(current, args[2], StringComparison.Ordinal))
                    throw new InvalidOperationException("runtime version was not updated");
            }
            else
            {
                bool rejected = false;
                try { setter.Invoke(null, new object[] { args[2] }); }
                catch (TargetInvocationException exception)
                {
                    rejected = exception.InnerException is InvalidOperationException;
                }
                if (!rejected) throw new InvalidOperationException("online build accepted version editing");
                unlockedSetter.Invoke(null, new object[] { args[2], true });
                string unlockedCurrent = Convert.ToString(currentProperty.GetValue(null, null));
                if (!String.Equals(unlockedCurrent, args[2], StringComparison.Ordinal))
                    throw new InvalidOperationException("user-unlocked online build rejected version editing");
            }
            Console.WriteLine("DEBUG_VERSION_EDITABLE=" + actualEditable);
            Console.WriteLine("CURRENT_VERSION=" + currentProperty.GetValue(null, null));
            return 0;
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine(exception);
            return 1;
        }
    }
}
