using System;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using DeskFlow.Native;

internal static partial class MainWindowVisibilitySmoke
{
    private static void RequireMainRatio(Size size, string context)
    {
        Require(Math.Abs(size.Width * 5 - size.Height * 8) <= 4,
            context + " lost 8:5: " + size.Width + "x" + size.Height);
    }

    private static void CheckMainWindowGeometry(MainForm form)
    {
        bool originalMode=(bool)Field("separateScreenMode").GetValue(form);
        foreach(Rectangle area in new[]{new Rectangle(0,0,1920,1040),new Rectangle(0,0,1366,728),
            new Rectangle(-1920,40,1920,1040),new Rectangle(0,0,800,450)})
        foreach(int width in new[]{720,832,960,1120,1325,2400})
        {
            Rectangle result=MainWindowGeometry.FitBounds(new Rectangle(area.Right-100,area.Bottom-100,width,979),area);
            RequireMainRatio(result.Size,"screen fit");
            Require(area.Contains(result),"Main window escaped working area: "+result+" in "+area);
        }
        Rectangle work=Screen.FromControl(form).WorkingArea;
        form.Size=new Size(1120,900);
        RequireMainRatio(form.Size,"width-driven resize");
        int before=form.Height;
        form.Height=Math.Min(600,work.Height);
        RequireMainRatio(form.Size,"height-driven resize");
        Require(form.Height!=before,"Main window still has a fixed height");
        Require(form.ClientSize==form.Size,"Native resize frame changed the custom client bounds");
        Rectangle original=form.Bounds;
        form.SetSeparateScreenMode(false);
        form.SetSeparateScreenMode(true);
        Require(form.Bounds==original,"Entering separate mode changed the main window size");
        form.ShowMainWindow();
        form.SetSeparateScreenMode(false);
        Require(form.Bounds==original,"Leaving separate mode changed the main window size");
        CheckBorderlessResize(form,work);

        IntPtr memory=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeMethods.NativeRect)));
        try
        {
            for(int edge=1;edge<=8;edge++)
            {
                NativeMethods.NativeRect rect=new NativeMethods.NativeRect{Left=work.Left+50,Top=work.Top+40,
                    Right=work.Left+1050,Bottom=work.Top+690};
                Marshal.StructureToPtr(rect,memory,false);
                NativeMethods.SendMessage(form.Handle,0x0214,new IntPtr(edge),memory);
                rect=(NativeMethods.NativeRect)Marshal.PtrToStructure(memory,typeof(NativeMethods.NativeRect));
                Rectangle resized=Rectangle.FromLTRB(rect.Left,rect.Top,rect.Right,rect.Bottom);
                RequireMainRatio(resized.Size,"native sizing edge "+edge);
                Require(work.Contains(resized),"Native resize escaped the work area");
            }
        }
        finally { Marshal.FreeHGlobal(memory); }
        typeof(MainForm).GetMethod("OnResizeEnd",BindingFlags.Instance|BindingFlags.NonPublic)
            .Invoke(form,new object[]{EventArgs.Empty});
        var saved=((ConfigStore)Field("config").GetValue(form)).Get();
        Require(Convert.ToInt32(saved["window_width"])==form.Width&&Convert.ToInt32(saved["window_height"])==form.Height,
            "Main window resize was not saved");
        original=form.Bounds;
        form.ToggleFullscreen();
        Require(form.Bounds==Screen.FromControl(form).Bounds,"Full screen no longer covers its display");
        Require(((Control)Field("browser").GetValue(form)).Bounds == form.ClientRectangle,
            "Full screen left the WebView at its windowed bounds");
        form.ToggleFullscreen();
        Require(form.Bounds==original,"Leaving full screen did not restore 8:5 bounds");
        Require(((Control)Field("browser").GetValue(form)).Bounds == form.ClientRectangle,
            "Restoring the main window left stale WebView bounds");
        form.HideDeskFlow();form.ShowMainWindow();
        Require(form.Bounds==original,"Reopening main window lost the resized bounds");
        form.SetSeparateScreenMode(originalMode);
        form.ShowMainWindow();
        Console.WriteLine("PASS main geometry: work-area fit, 8 resize edges, width/height coupling, mode switch, saved size, full-screen restore and reopen");
    }

    private static IntPtr PackedPoint(Point point)
    {
        return new IntPtr((point.Y << 16) | (point.X & 0xffff));
    }

    private static void CheckBorderlessResize(MainForm form,Rectangle area)
    {
        Rectangle original=form.Bounds;
        Require((NativeMethods.GetWindowLong(form.Handle,-16)&0x00040000)==0,
            "Main window still uses the DWM sizing frame that paints the gray rim");
        foreach(bool separate in new[]{false,true})
        for(int edge=1;edge<=8;edge++)
        {
            form.SetSeparateScreenMode(separate);
            form.Bounds=MainWindowGeometry.FitBounds(new Rectangle(area.Left+100,area.Top+100,960,600),area);
            Rectangle startBounds=form.Bounds;
            bool left=edge==1||edge==4||edge==7, right=edge==2||edge==5||edge==8;
            bool top=edge==3||edge==4||edge==5, bottom=edge==6||edge==7||edge==8;
            Point start=new Point(left?startBounds.Left+2:right?startBounds.Right-2:startBounds.Left+startBounds.Width/2,
                top?startBounds.Top+2:bottom?startBounds.Bottom-2:startBounds.Top+startBounds.Height/2);
            int hit=NativeMethods.SendMessage(form.Handle,0x0084,IntPtr.Zero,PackedPoint(start)).ToInt32();
            Require(hit==edge+9,"Border hit test missed edge "+edge);
            NativeMethods.SendMessage(form.Handle,0x00A1,new IntPtr(hit),PackedPoint(start));
            Require(form.Capture&&(bool)Field("nativeWindowMoveActive").GetValue(form),"Resize did not capture the pointer");
            int dx=left?-80:right?80:0, dy=top?-50:bottom?50:0;
            Point target=new Point(start.X+dx,start.Y+dy);
            NativeMethods.SendMessage(form.Handle,0x0200,new IntPtr(1),PackedPoint(form.PointToClient(target)));
            Rectangle expected=MainWindowGeometry.Resize(MainWindowGeometry.Drag(startBounds,edge,dx,dy),edge,area);
            Require(form.Bounds==expected&&form.Size!=startBounds.Size,"Border drag failed: edge="+edge+" bounds="+form.Bounds);
            RequireMainRatio(form.Size,"borderless drag "+edge);
            NativeMethods.SendMessage(form.Handle,0x0202,IntPtr.Zero,PackedPoint(form.PointToClient(target)));
            Require(!form.Capture&&!(bool)Field("nativeWindowMoveActive").GetValue(form),"Resize left pointer capture or moving backdrop active");
            var saved=((ConfigStore)Field("config").GetValue(form)).Get();
            Require(Convert.ToInt32(saved["window_width"])==form.Width&&Convert.ToInt32(saved["window_height"])==form.Height,
                "Border drag did not save the new dimensions");
        }
        Point corner=new Point(form.Right-2,form.Bottom-2);
        Rectangle beforeCancel=form.Bounds;
        NativeMethods.SendMessage(form.Handle,0x00A1,new IntPtr(17),PackedPoint(corner));
        NativeMethods.SendMessage(form.Handle,0x0200,new IntPtr(1),PackedPoint(form.PointToClient(new Point(corner.X-80,corner.Y-50))));
        object[] command={Message.Create(form.Handle,0x0100,new IntPtr(27),IntPtr.Zero),Keys.Escape};
        bool handled=(bool)typeof(MainForm).GetMethod("ProcessCmdKey",BindingFlags.Instance|BindingFlags.NonPublic).Invoke(form,command);
        Require(handled&&form.Bounds==beforeCancel&&!form.Capture,"Escape did not cancel border resize");
        NativeMethods.SendMessage(form.Handle,0x00A1,new IntPtr(17),PackedPoint(corner));
        form.Capture=false;
        Require(!(bool)Field("nativeWindowMoveActive").GetValue(form),"Lost capture left resize mode active");
        form.SetSeparateScreenMode(false);
        form.Bounds=original;
        Console.WriteLine("PASS borderless resize: no gray sizing frame; 16 edge/mode drags; capture/release; persisted size; Escape cancellation; capture loss");
    }
}
