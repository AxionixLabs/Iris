using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace DeskFlow.Native
{
    // 在宿主与 WebView 调整尺寸前用独立窗体遮盖目标区域；DOM 覆盖层无法覆盖旧 WebView 表面之外的像素。
    internal sealed class WindowTransitionForm : Form
    {
        private readonly Timer timeout = new Timer { Interval = 4000 };
        private readonly Timer animation = new Timer { Interval = 15 };
        private readonly Stopwatch clock = new Stopwatch();
        private readonly TaskCompletionSource<bool> completion = new TaskCompletionSource<bool>();
        private readonly bool reducedMotion;
        private bool revealed;

        internal WindowTransitionForm(Rectangle bounds, Color background, bool reduceMotion)
        {
            Text = "DeskFlow 窗口过渡";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            ShowInTaskbar = false;
            Bounds = bounds;
            BackColor = background;
            reducedMotion = reduceMotion;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer, true);
            timeout.Tick += delegate { Close(); };
            animation.Tick += Animate;
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams value = base.CreateParams;
                value.ExStyle |= 0x08000000 | NativeMethods.WS_EX_TOOLWINDOW; // 启用 WS_EX_NOACTIVATE，避免过渡遮罩抢占焦点
                return value;
            }
        }

        internal void Cover(Form owner)
        {
            Show(owner);
            Update();
            // 必须确保纯色遮罩先提交到桌面合成器，再扩展底层 Acrylic 窗口的 Bounds。
            NativeMethods.DwmFlush();
            timeout.Start();
        }

        internal Task<bool> RevealAsync()
        {
            if (IsDisposed) return Task.FromResult(false);
            if (reducedMotion)
            {
                revealed = true;
                Close();
            }
            else if (!clock.IsRunning)
            {
                clock.Start();
                animation.Start();
            }
            return completion.Task;
        }

        private void Animate(object sender, EventArgs args)
        {
            double progress = Math.Min(1.0, clock.Elapsed.TotalMilliseconds / 380.0);
            if (progress >= 1.0)
            {
                revealed = true;
                Close();
                return;
            }
            double eased = 1.0 - Math.Pow(1.0 - progress, 3.0);
            float x = ClientSize.Width / 2f, y = ClientSize.Height / 2f;
            double maxX = Math.Max(x, Width - x), maxY = Math.Max(y, Height - y);
            float radius = (float)(Math.Sqrt(maxX * maxX + maxY * maxY) * eased);
            Region next = new Region(ClientRectangle);
            using (GraphicsPath hole = new GraphicsPath())
            {
                hole.AddEllipse(x - radius, y - radius, radius * 2, radius * 2);
                next.Exclude(hole);
            }
            Region previous = Region;
            Region = next;
            if (previous != null) previous.Dispose();
        }

        protected override void OnFormClosed(FormClosedEventArgs args)
        {
            timeout.Stop();
            animation.Stop();
            base.OnFormClosed(args);
            completion.TrySetResult(revealed);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                timeout.Dispose();
                animation.Dispose();
                completion.TrySetResult(revealed);
            }
            base.Dispose(disposing);
        }
    }
}
