using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Xml;

namespace Iris.AirPlay
{
    /// <summary>
    /// AirPlay 专用的 Binary Plist (bplist00) 编码器与 XML/Binary 解码器。
    /// </summary>
    internal static class BinaryPlistCodec
    {
        private static readonly byte[] Magic = Encoding.ASCII.GetBytes("bplist00");
        private static readonly DateTime AppleEpoch = new DateTime(2001, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        internal static byte[] EncodeBinary(object root)
        {
            List<object> objects = new List<object>();
            CollectObjects(root, objects);

            int refSize = objects.Count < 256 ? 1 : (objects.Count < 65536 ? 2 : 4);
            MemoryStream body = new MemoryStream();
            body.Write(Magic, 0, Magic.Length);
            long[] offsets = new long[objects.Count];

            for (int i = 0; i < objects.Count; i++)
            {
                offsets[i] = body.Position;
                WriteBinaryObject(body, objects[i], objects, refSize);
            }

            long offsetTableOffset = body.Position;
            int offsetIntSize = offsetTableOffset < 256 ? 1 : (offsetTableOffset < 65536 ? 2 : 4);
            for (int i = 0; i < offsets.Length; i++)
            {
                WriteBigEndianSized(body, (ulong)offsets[i], offsetIntSize);
            }

            // 32-byte trailer
            body.Write(new byte[6], 0, 6);
            body.WriteByte((byte)offsetIntSize);
            body.WriteByte((byte)refSize);
            WriteBigEndianSized(body, (ulong)objects.Count, 8);
            WriteBigEndianSized(body, 0UL, 8); // topObject index = 0
            WriteBigEndianSized(body, (ulong)offsetTableOffset, 8);
            return body.ToArray();
        }

        private static int CollectObjects(object value, List<object> objects)
        {
            int idx = objects.Count;
            objects.Add(value);
            IDictionary<string, object> dict = value as IDictionary<string, object>;
            if (dict != null)
            {
                foreach (KeyValuePair<string, object> pair in dict)
                    CollectObjects(pair.Key ?? "", objects);
                foreach (KeyValuePair<string, object> pair in dict)
                    CollectObjects(pair.Value, objects);
                return idx;
            }
            if (!(value is string) && !(value is byte[]))
            {
                IEnumerable list = value as IEnumerable;
                if (list != null)
                {
                    foreach (object item in list)
                        CollectObjects(item, objects);
                }
            }
            return idx;
        }

        private static void WriteBinaryObject(Stream s, object value, List<object> all, int refSize)
        {
            if (value == null)
            {
                s.WriteByte(0x00);
                return;
            }
            if (value is bool)
            {
                s.WriteByte((bool)value ? (byte)0x09 : (byte)0x08);
                return;
            }
            if (value is int || value is long || value is short || value is byte || value is uint || value is ulong)
            {
                long v = Convert.ToInt64(value, CultureInfo.InvariantCulture);
                if (v >= 0 && v <= 0xFF) { s.WriteByte(0x10); s.WriteByte((byte)v); }
                else if (v >= 0 && v <= 0xFFFF) { s.WriteByte(0x11); WriteBigEndianSized(s, (ulong)v, 2); }
                else if (v >= 0 && v <= 0xFFFFFFFFL) { s.WriteByte(0x12); WriteBigEndianSized(s, (ulong)v, 4); }
                else { s.WriteByte(0x13); WriteBigEndianSized(s, unchecked((ulong)v), 8); }
                return;
            }
            if (value is double || value is float)
            {
                s.WriteByte(0x23);
                byte[] b = BitConverter.GetBytes(Convert.ToDouble(value, CultureInfo.InvariantCulture));
                Array.Reverse(b);
                s.Write(b, 0, 8);
                return;
            }
            byte[] rawBytes = value as byte[];
            if (rawBytes != null)
            {
                WriteMarkerAndLength(s, 0x40, rawBytes.Length);
                s.Write(rawBytes, 0, rawBytes.Length);
                return;
            }
            string str = value as string;
            if (str != null)
            {
                bool ascii = true;
                for (int i = 0; i < str.Length; i++) { if (str[i] > 127) { ascii = false; break; } }
                if (ascii)
                {
                    byte[] b = Encoding.ASCII.GetBytes(str);
                    WriteMarkerAndLength(s, 0x50, b.Length);
                    s.Write(b, 0, b.Length);
                }
                else
                {
                    byte[] b = Encoding.BigEndianUnicode.GetBytes(str);
                    WriteMarkerAndLength(s, 0x60, str.Length);
                    s.Write(b, 0, b.Length);
                }
                return;
            }
            IDictionary<string, object> dict = value as IDictionary<string, object>;
            if (dict != null)
            {
                int myIndex = FindRefIndex(all, value);
                // Re-locate children in exact traversal order starting after myIndex
                List<int> keyRefs = new List<int>(dict.Count);
                List<int> valRefs = new List<int>(dict.Count);
                int cursor = myIndex + 1;
                foreach (KeyValuePair<string, object> pair in dict)
                {
                    keyRefs.Add(cursor);
                    cursor = AdvanceCursor(all, cursor);
                }
                foreach (KeyValuePair<string, object> pair in dict)
                {
                    valRefs.Add(cursor);
                    cursor = AdvanceCursor(all, cursor);
                }
                WriteMarkerAndLength(s, 0xD0, dict.Count);
                for (int i = 0; i < keyRefs.Count; i++) WriteBigEndianSized(s, (ulong)keyRefs[i], refSize);
                for (int i = 0; i < valRefs.Count; i++) WriteBigEndianSized(s, (ulong)valRefs[i], refSize);
                return;
            }
            IEnumerable enumerable = value as IEnumerable;
            if (enumerable != null)
            {
                int myIndex = FindRefIndex(all, value);
                List<int> itemRefs = new List<int>();
                int cursor = myIndex + 1;
                foreach (object item in enumerable)
                {
                    itemRefs.Add(cursor);
                    cursor = AdvanceCursor(all, cursor);
                }
                WriteMarkerAndLength(s, 0xA0, itemRefs.Count);
                for (int i = 0; i < itemRefs.Count; i++) WriteBigEndianSized(s, (ulong)itemRefs[i], refSize);
                return;
            }
            s.WriteByte(0x00);
        }

        private static int FindRefIndex(List<object> all, object target)
        {
            for (int i = 0; i < all.Count; i++)
            {
                if (Object.ReferenceEquals(all[i], target)) return i;
            }
            throw new InvalidOperationException("object not found in plist table");
        }

        private static int AdvanceCursor(List<object> all, int index)
        {
            object v = all[index];
            int next = index + 1;
            IDictionary<string, object> dict = v as IDictionary<string, object>;
            if (dict != null)
            {
                for (int i = 0; i < dict.Count; i++) next = AdvanceCursor(all, next);
                for (int i = 0; i < dict.Count; i++) next = AdvanceCursor(all, next);
                return next;
            }
            if (!(v is string) && !(v is byte[]))
            {
                IEnumerable list = v as IEnumerable;
                if (list != null)
                {
                    foreach (object item in list) next = AdvanceCursor(all, next);
                }
            }
            return next;
        }

        private static void WriteMarkerAndLength(Stream s, byte highNibble, int length)
        {
            if (length < 15)
            {
                s.WriteByte((byte)(highNibble | length));
                return;
            }
            s.WriteByte((byte)(highNibble | 0x0F));
            if (length <= 0xFF) { s.WriteByte(0x10); s.WriteByte((byte)length); }
            else if (length <= 0xFFFF) { s.WriteByte(0x11); WriteBigEndianSized(s, (ulong)length, 2); }
            else { s.WriteByte(0x12); WriteBigEndianSized(s, (ulong)length, 4); }
        }

        private static void WriteBigEndianSized(Stream s, ulong value, int byteCount)
        {
            for (int i = byteCount - 1; i >= 0; i--)
                s.WriteByte((byte)((value >> (i * 8)) & 0xFF));
        }

        internal static object Decode(byte[] data)
        {
            if (data == null || data.Length == 0) return null;
            if (data.Length >= 8)
            {
                bool isBin = true;
                for (int i = 0; i < 8; i++) if (data[i] != Magic[i]) { isBin = false; break; }
                if (isBin) return DecodeBinary(data);
            }
            return DecodeXml(data);
        }

        private static object DecodeBinary(byte[] data)
        {
            if (data.Length < 40) throw new InvalidDataException("bplist 长度不足");
            int trailer = data.Length - 32;
            int offsetIntSize = data[trailer + 6];
            int refSize = data[trailer + 7];
            long numObjects = (long)ReadBE(data, trailer + 8, 8);
            long topObject = (long)ReadBE(data, trailer + 16, 8);
            long offsetTableOffset = (long)ReadBE(data, trailer + 24, 8);
            long[] offsets = new long[numObjects];
            for (long i = 0; i < numObjects; i++)
                offsets[i] = (long)ReadBE(data, (int)(offsetTableOffset + i * offsetIntSize), offsetIntSize);
            return ReadBinObj(data, offsets, refSize, (int)topObject, 0);
        }

        private static object ReadBinObj(byte[] data, long[] offsets, int refSize, int idx, int depth)
        {
            if (depth > 64) throw new InvalidDataException("bplist 深度越界");
            int pos = (int)offsets[idx];
            byte marker = data[pos];
            int type = (marker >> 4) & 0x0F;
            int info = marker & 0x0F;
            switch (type)
            {
                case 0x0: return info == 0x09 ? (object)true : (info == 0x08 ? (object)false : null);
                case 0x1:
                {
                    int n = 1 << info;
                    ulong raw = ReadBE(data, pos + 1, Math.Min(n, 8));
                    return n == 8 ? unchecked((long)raw) : (long)raw;
                }
                case 0x2:
                {
                    int n = 1 << info;
                    byte[] copy = new byte[n];
                    Buffer.BlockCopy(data, pos + 1, copy, 0, n);
                    Array.Reverse(copy);
                    return n == 4 ? (double)BitConverter.ToSingle(copy, 0) : BitConverter.ToDouble(copy, 0);
                }
                case 0x3:
                {
                    byte[] copy = new byte[8];
                    Buffer.BlockCopy(data, pos + 1, copy, 0, 8);
                    Array.Reverse(copy);
                    return AppleEpoch.AddSeconds(BitConverter.ToDouble(copy, 0));
                }
                case 0x4:
                {
                    int start;
                    int len = ReadBinLen(data, pos, info, out start);
                    byte[] b = new byte[len];
                    Buffer.BlockCopy(data, start, b, 0, len);
                    return b;
                }
                case 0x5:
                {
                    int start;
                    int len = ReadBinLen(data, pos, info, out start);
                    return Encoding.ASCII.GetString(data, start, len);
                }
                case 0x6:
                {
                    int start;
                    int len = ReadBinLen(data, pos, info, out start);
                    return Encoding.BigEndianUnicode.GetString(data, start, len * 2);
                }
                case 0xA:
                {
                    int start;
                    int count = ReadBinLen(data, pos, info, out start);
                    List<object> list = new List<object>(count);
                    for (int i = 0; i < count; i++)
                    {
                        int r = (int)ReadBE(data, start + i * refSize, refSize);
                        list.Add(ReadBinObj(data, offsets, refSize, r, depth + 1));
                    }
                    return list;
                }
                case 0xD:
                {
                    int start;
                    int count = ReadBinLen(data, pos, info, out start);
                    Dictionary<string, object> dict = new Dictionary<string, object>(count, StringComparer.Ordinal);
                    int valStart = start + count * refSize;
                    for (int i = 0; i < count; i++)
                    {
                        int kr = (int)ReadBE(data, start + i * refSize, refSize);
                        int vr = (int)ReadBE(data, valStart + i * refSize, refSize);
                        string k = Convert.ToString(ReadBinObj(data, offsets, refSize, kr, depth + 1), CultureInfo.InvariantCulture) ?? "";
                        dict[k] = ReadBinObj(data, offsets, refSize, vr, depth + 1);
                    }
                    return dict;
                }
                default: return null;
            }
        }

        private static int ReadBinLen(byte[] data, int pos, int info, out int start)
        {
            if (info != 0x0F) { start = pos + 1; return info; }
            int n = 1 << (data[pos + 1] & 0x0F);
            start = pos + 2 + n;
            return (int)ReadBE(data, pos + 2, n);
        }

        private static ulong ReadBE(byte[] data, int offset, int count)
        {
            ulong v = 0;
            for (int i = 0; i < count; i++) v = (v << 8) | data[offset + i];
            return v;
        }

        private static object DecodeXml(byte[] data)
        {
            string text = Encoding.UTF8.GetString(data).TrimStart('\uFEFF', ' ', '\t', '\r', '\n');
            XmlReaderSettings settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null };
            XmlDocument doc = new XmlDocument { XmlResolver = null };
            using (StringReader sr = new StringReader(text))
            using (XmlReader xr = XmlReader.Create(sr, settings))
                doc.Load(xr);
            XmlElement root = doc.DocumentElement;
            if (root == null) return null;
            if (root.Name == "plist")
            {
                foreach (XmlNode child in root.ChildNodes)
                    if (child.NodeType == XmlNodeType.Element) return ReadXml((XmlElement)child);
                return null;
            }
            return ReadXml(root);
        }

        private static object ReadXml(XmlElement node)
        {
            switch (node.Name)
            {
                case "dict":
                {
                    Dictionary<string, object> d = new Dictionary<string, object>(StringComparer.Ordinal);
                    string k = null;
                    foreach (XmlNode c in node.ChildNodes)
                    {
                        XmlElement e = c as XmlElement;
                        if (e == null) continue;
                        if (e.Name == "key") k = e.InnerText ?? "";
                        else if (k != null) { d[k] = ReadXml(e); k = null; }
                    }
                    return d;
                }
                case "array":
                {
                    List<object> l = new List<object>();
                    foreach (XmlNode c in node.ChildNodes) { XmlElement e = c as XmlElement; if (e != null) l.Add(ReadXml(e)); }
                    return l;
                }
                case "string": return node.InnerText ?? "";
                case "integer": long iv; return Int64.TryParse((node.InnerText ?? "").Trim(), out iv) ? iv : 0L;
                case "true": return true;
                case "false": return false;
                case "data": return Convert.FromBase64String((node.InnerText ?? "").Replace("\r", "").Replace("\n", "").Replace(" ", ""));
                default: return node.InnerText ?? "";
            }
        }
    }
}
