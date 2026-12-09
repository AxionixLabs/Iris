using System;
using System.IO;

namespace DeskFlow.Native
{
    // Windows 版 adb CLI 通过文本模式的 stdout 输出带长度前缀的响应帧：
    // 其中的 LF 会被自动转换为 CRLF，但协议头的长度前缀保持原字节数不变。
    // 因此必须在解码帧头和载荷（包括多设备快照）之前将 CRLF 还原为 LF，否则长度与内容会错位。
    internal sealed class AdbTrackingStream : Stream
    {
        private readonly Stream source;
        private int pending = -1;

        internal AdbTrackingStream(Stream source) { this.source = source; }

        /// <summary>
        /// 逐字节读取并还原换行符；若遇到 <c>\r</c> 但下一字节并非 <c>\n</c>，则通过 <c>pending</c> 暂存预读字节以防数据丢失。
        /// </summary>
        public override int ReadByte()
        {
            int value = pending;
            pending = -1;
            if (value < 0) value = source.ReadByte();
            if (value != '\r') return value;
            int next = source.ReadByte();
            if (next == '\n') return '\n';
            pending = next;
            return value;
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            if (buffer == null) throw new ArgumentNullException("buffer");
            if (offset < 0 || count < 0 || offset > buffer.Length - count) throw new ArgumentOutOfRangeException();
            int read = 0;
            while (read < count)
            {
                int value = ReadByte();
                if (value < 0) break;
                buffer[offset + read++] = (byte)value;
            }
            return read;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return false; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { throw new NotSupportedException(); } }
        public override long Position { get { throw new NotSupportedException(); } set { throw new NotSupportedException(); } }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) { throw new NotSupportedException(); }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }
}
