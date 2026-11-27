using System;
using System.IO;

namespace DeskFlow.Native
{
    // Windows adb CLI writes its framed server response through text stdout:
    // LF becomes CRLF without changing the length prefix. Restore bytes before
    // decoding either headers or payloads, including multi-device snapshots.
    internal sealed class AdbTrackingStream : Stream
    {
        private readonly Stream source;
        private int pending = -1;

        internal AdbTrackingStream(Stream source) { this.source = source; }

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
