using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Xml;

namespace Iris.Native
{
    /// <summary>
    /// 轻量 XML / Binary plist 编解码器（纯 C# 5 实现），供 usbmuxd、lockdownd 与 installation_proxy 协议复用。
    /// </summary>
    internal static class IosPlistCodec
    {
        private const int MaxDecodeDepth = 64;
        private static readonly DateTime AppleEpoch = new DateTime(2001, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        private static readonly byte[] BinaryHeader = Encoding.ASCII.GetBytes("bplist00");

        internal static byte[] EncodeXml(object value)
        {
            MemoryStream stream = new MemoryStream();
            XmlWriterSettings settings = new XmlWriterSettings
            {
                Encoding = new UTF8Encoding(false),
                Indent = false,
                OmitXmlDeclaration = false
            };
            using (XmlWriter writer = XmlWriter.Create(stream, settings))
            {
                writer.WriteDocType("plist", "-//Apple//DTD PLIST 1.0//EN",
                    "http://www.apple.com/DTDs/PropertyList-1.0.dtd", null);
                writer.WriteStartElement("plist");
                writer.WriteAttributeString("version", "1.0");
                WriteXmlValue(writer, value);
                writer.WriteEndElement();
                writer.WriteEndDocument();
            }
            return stream.ToArray();
        }

        private static void WriteXmlValue(XmlWriter writer, object value)
        {
            if (value == null)
            {
                writer.WriteElementString("string", "");
                return;
            }
            string str = value as string;
            if (str != null)
            {
                writer.WriteElementString("string", str);
                return;
            }
            if (value is bool)
            {
                writer.WriteStartElement(((bool)value) ? "true" : "false");
                writer.WriteEndElement();
                return;
            }
            if (value is int || value is long || value is short || value is byte || value is uint || value is ulong)
            {
                writer.WriteElementString("integer", Convert.ToString(value, CultureInfo.InvariantCulture));
                return;
            }
            if (value is double || value is float || value is decimal)
            {
                writer.WriteElementString("real", Convert.ToString(value, CultureInfo.InvariantCulture));
                return;
            }
            byte[] bytes = value as byte[];
            if (bytes != null)
            {
                writer.WriteElementString("data", Convert.ToBase64String(bytes));
                return;
            }
            if (value is DateTime)
            {
                DateTime utc = ((DateTime)value).ToUniversalTime();
                writer.WriteElementString("date", utc.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture));
                return;
            }
            IDictionary<string, object> dict = value as IDictionary<string, object>;
            if (dict != null)
            {
                writer.WriteStartElement("dict");
                foreach (KeyValuePair<string, object> pair in dict)
                {
                    if (pair.Value == null) continue;
                    writer.WriteElementString("key", pair.Key ?? "");
                    WriteXmlValue(writer, pair.Value);
                }
                writer.WriteEndElement();
                return;
            }
            IEnumerable enumerable = value as IEnumerable;
            if (enumerable != null)
            {
                writer.WriteStartElement("array");
                foreach (object item in enumerable)
                {
                    WriteXmlValue(writer, item);
                }
                writer.WriteEndElement();
                return;
            }
            writer.WriteElementString("string", Convert.ToString(value, CultureInfo.InvariantCulture));
        }

        internal static object Decode(byte[] data)
        {
            if (data == null || data.Length == 0) return null;
            if (IsBinaryPlist(data))
            {
                return DecodeBinary(data);
            }
            return DecodeXml(data);
        }

        private static bool IsBinaryPlist(byte[] data)
        {
            if (data.Length < 8) return false;
            for (int i = 0; i < 8; i++)
            {
                if (data[i] != BinaryHeader[i]) return false;
            }
            return true;
        }

        private static object DecodeXml(byte[] data)
        {
            string text = Encoding.UTF8.GetString(data).TrimStart('\uFEFF', ' ', '\t', '\r', '\n');
            XmlReaderSettings settings = new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Ignore,
                XmlResolver = null,
                IgnoreComments = true,
                IgnoreWhitespace = true,
                MaxCharactersInDocument = 32L * 1024L * 1024L
            };
            XmlDocument document = new XmlDocument { XmlResolver = null };
            using (StringReader stringReader = new StringReader(text))
            using (XmlReader xmlReader = XmlReader.Create(stringReader, settings))
            {
                document.Load(xmlReader);
            }
            XmlElement root = document.DocumentElement;
            if (root == null) return null;
            if (String.Equals(root.Name, "plist", StringComparison.OrdinalIgnoreCase))
            {
                foreach (XmlNode child in root.ChildNodes)
                {
                    if (child.NodeType == XmlNodeType.Element)
                        return ReadXmlNode((XmlElement)child, 0);
                }
                return null;
            }
            return ReadXmlNode(root, 0);
        }

        private static object ReadXmlNode(XmlElement node, int depth)
        {
            if (depth > MaxDecodeDepth) throw new InvalidDataException("plist 嵌套层级过深");
            switch (node.Name)
            {
                case "dict":
                {
                    Dictionary<string, object> dict = new Dictionary<string, object>(StringComparer.Ordinal);
                    string pendingKey = null;
                    foreach (XmlNode child in node.ChildNodes)
                    {
                        XmlElement elem = child as XmlElement;
                        if (elem == null) continue;
                        if (elem.Name == "key")
                        {
                            pendingKey = elem.InnerText ?? "";
                        }
                        else if (pendingKey != null)
                        {
                            dict[pendingKey] = ReadXmlNode(elem, depth + 1);
                            pendingKey = null;
                        }
                    }
                    return dict;
                }
                case "array":
                {
                    List<object> list = new List<object>();
                    foreach (XmlNode child in node.ChildNodes)
                    {
                        XmlElement elem = child as XmlElement;
                        if (elem != null) list.Add(ReadXmlNode(elem, depth + 1));
                    }
                    return list;
                }
                case "string":
                    return node.InnerText ?? "";
                case "integer":
                {
                    long integer;
                    string raw = (node.InnerText ?? "").Trim();
                    if (Int64.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out integer))
                        return integer;
                    ulong unsigned;
                    if (UInt64.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out unsigned))
                        return unsigned;
                    return 0L;
                }
                case "real":
                {
                    double real;
                    if (Double.TryParse((node.InnerText ?? "").Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out real))
                        return real;
                    return 0.0;
                }
                case "true":
                    return true;
                case "false":
                    return false;
                case "data":
                {
                    string base64 = (node.InnerText ?? "").Replace("\r", "").Replace("\n", "").Replace("\t", "").Replace(" ", "");
                    if (base64.Length == 0) return new byte[0];
                    return Convert.FromBase64String(base64);
                }
                case "date":
                {
                    DateTime parsed;
                    if (DateTime.TryParse((node.InnerText ?? "").Trim(), CultureInfo.InvariantCulture,
                        DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out parsed))
                        return parsed;
                    return DateTime.MinValue;
                }
                default:
                    return node.InnerText ?? "";
            }
        }

        private static object DecodeBinary(byte[] data)
        {
            if (data.Length < 40) throw new InvalidDataException("binary plist 数据过短");
            int trailer = data.Length - 32;
            int offsetIntSize = data[trailer + 6];
            int objectRefSize = data[trailer + 7];
            long numObjects = (long)ReadBigEndianUInt64(data, trailer + 8);
            long topObject = (long)ReadBigEndianUInt64(data, trailer + 16);
            long offsetTableOffset = (long)ReadBigEndianUInt64(data, trailer + 24);
            if (offsetIntSize < 1 || offsetIntSize > 8 || objectRefSize < 1 || objectRefSize > 8)
                throw new InvalidDataException("binary plist 索引宽度无效");
            if (numObjects < 0 || numObjects > 1000000)
                throw new InvalidDataException("binary plist 对象数量异常");
            if (offsetTableOffset < 8 || offsetTableOffset + numObjects * offsetIntSize > trailer)
                throw new InvalidDataException("binary plist 偏移表越界");

            long[] offsets = new long[numObjects];
            for (long i = 0; i < numObjects; i++)
            {
                offsets[i] = (long)ReadBigEndianSized(data, (int)(offsetTableOffset + i * offsetIntSize), offsetIntSize);
            }
            if (topObject < 0 || topObject >= numObjects)
                throw new InvalidDataException("binary plist 根对象索引越界");
            return ReadBinaryObject(data, offsets, objectRefSize, (int)topObject, 0);
        }

        private static object ReadBinaryObject(byte[] data, long[] offsets, int refSize, int index, int depth)
        {
            if (depth > MaxDecodeDepth) throw new InvalidDataException("binary plist 嵌套层级过深");
            if (index < 0 || index >= offsets.Length) throw new InvalidDataException("binary plist 对象引用越界");
            int pos = (int)offsets[index];
            if (pos < 8 || pos >= data.Length - 32) throw new InvalidDataException("binary plist 对象偏移越界");

            byte marker = data[pos];
            int type = (marker >> 4) & 0x0F;
            int info = marker & 0x0F;

            switch (type)
            {
                case 0x0:
                    if (info == 0x08) return false;
                    if (info == 0x09) return true;
                    return null;
                case 0x1:
                {
                    int byteCount = 1 << info;
                    if (byteCount > 8)
                    {
                        byte[] bigBytes = new byte[byteCount];
                        EnsureAvailable(data, pos + 1, byteCount);
                        Buffer.BlockCopy(data, pos + 1, bigBytes, 0, byteCount);
                        return bigBytes;
                    }
                    EnsureAvailable(data, pos + 1, byteCount);
                    ulong raw = ReadBigEndianSized(data, pos + 1, byteCount);
                    if (byteCount == 8) return unchecked((long)raw);
                    return (long)raw;
                }
                case 0x2:
                {
                    int byteCount = 1 << info;
                    EnsureAvailable(data, pos + 1, byteCount);
                    byte[] copy = new byte[byteCount];
                    Buffer.BlockCopy(data, pos + 1, copy, 0, byteCount);
                    Array.Reverse(copy);
                    if (byteCount == 4) return (double)BitConverter.ToSingle(copy, 0);
                    if (byteCount == 8) return BitConverter.ToDouble(copy, 0);
                    return 0.0;
                }
                case 0x3:
                {
                    EnsureAvailable(data, pos + 1, 8);
                    byte[] copy = new byte[8];
                    Buffer.BlockCopy(data, pos + 1, copy, 0, 8);
                    Array.Reverse(copy);
                    double seconds = BitConverter.ToDouble(copy, 0);
                    return AppleEpoch.AddSeconds(seconds);
                }
                case 0x4:
                {
                    int start;
                    int length = ReadBinaryLength(data, pos, info, out start);
                    EnsureAvailable(data, start, length);
                    byte[] bytes = new byte[length];
                    Buffer.BlockCopy(data, start, bytes, 0, length);
                    return bytes;
                }
                case 0x5:
                {
                    int start;
                    int length = ReadBinaryLength(data, pos, info, out start);
                    EnsureAvailable(data, start, length);
                    return Encoding.ASCII.GetString(data, start, length);
                }
                case 0x6:
                {
                    int start;
                    int charCount = ReadBinaryLength(data, pos, info, out start);
                    int byteCount = charCount * 2;
                    EnsureAvailable(data, start, byteCount);
                    return Encoding.BigEndianUnicode.GetString(data, start, byteCount);
                }
                case 0x8:
                {
                    int byteCount = info + 1;
                    EnsureAvailable(data, pos + 1, byteCount);
                    return (long)ReadBigEndianSized(data, pos + 1, byteCount);
                }
                case 0xA:
                {
                    int start;
                    int count = ReadBinaryLength(data, pos, info, out start);
                    EnsureAvailable(data, start, count * refSize);
                    List<object> list = new List<object>(count);
                    for (int i = 0; i < count; i++)
                    {
                        int itemRef = (int)ReadBigEndianSized(data, start + i * refSize, refSize);
                        list.Add(ReadBinaryObject(data, offsets, refSize, itemRef, depth + 1));
                    }
                    return list;
                }
                case 0xD:
                {
                    int start;
                    int count = ReadBinaryLength(data, pos, info, out start);
                    EnsureAvailable(data, start, count * refSize * 2);
                    Dictionary<string, object> dict = new Dictionary<string, object>(count, StringComparer.Ordinal);
                    int valStart = start + count * refSize;
                    for (int i = 0; i < count; i++)
                    {
                        int keyRef = (int)ReadBigEndianSized(data, start + i * refSize, refSize);
                        int valRef = (int)ReadBigEndianSized(data, valStart + i * refSize, refSize);
                        object keyObj = ReadBinaryObject(data, offsets, refSize, keyRef, depth + 1);
                        object valObj = ReadBinaryObject(data, offsets, refSize, valRef, depth + 1);
                        string key = keyObj == null ? "" : Convert.ToString(keyObj, CultureInfo.InvariantCulture);
                        dict[key] = valObj;
                    }
                    return dict;
                }
                default:
                    return null;
            }
        }

        private static int ReadBinaryLength(byte[] data, int pos, int info, out int payloadStart)
        {
            if (info != 0x0F)
            {
                payloadStart = pos + 1;
                return info;
            }
            EnsureAvailable(data, pos + 1, 1);
            byte sizeMarker = data[pos + 1];
            int sizeType = (sizeMarker >> 4) & 0x0F;
            if (sizeType != 0x1) throw new InvalidDataException("binary plist 长度标记无效");
            int byteCount = 1 << (sizeMarker & 0x0F);
            EnsureAvailable(data, pos + 2, byteCount);
            ulong length = ReadBigEndianSized(data, pos + 2, byteCount);
            if (length > Int32.MaxValue) throw new InvalidDataException("binary plist 元素长度过大");
            payloadStart = pos + 2 + byteCount;
            return (int)length;
        }

        private static void EnsureAvailable(byte[] data, int offset, int count)
        {
            if (offset < 0 || count < 0 || offset + count > data.Length)
                throw new InvalidDataException("binary plist 数据越界");
        }

        private static ulong ReadBigEndianUInt64(byte[] data, int offset)
        {
            return ReadBigEndianSized(data, offset, 8);
        }

        private static ulong ReadBigEndianSized(byte[] data, int offset, int count)
        {
            ulong value = 0;
            for (int i = 0; i < count; i++)
            {
                value = (value << 8) | data[offset + i];
            }
            return value;
        }

        internal static Dictionary<string, object> Dict(object value)
        {
            return value as Dictionary<string, object>;
        }

        internal static string Str(IDictionary<string, object> dict, string key)
        {
            if (dict == null || key == null) return "";
            object value;
            if (!dict.TryGetValue(key, out value) || value == null) return "";
            return Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
        }

        internal static long Long(IDictionary<string, object> dict, string key)
        {
            if (dict == null || key == null) return 0L;
            object value;
            if (!dict.TryGetValue(key, out value) || value == null) return 0L;
            try { return Convert.ToInt64(value, CultureInfo.InvariantCulture); }
            catch { return 0L; }
        }

        internal static bool Bool(IDictionary<string, object> dict, string key)
        {
            if (dict == null || key == null) return false;
            object value;
            if (!dict.TryGetValue(key, out value) || value == null) return false;
            if (value is bool) return (bool)value;
            string str = Convert.ToString(value, CultureInfo.InvariantCulture);
            return String.Equals(str, "true", StringComparison.OrdinalIgnoreCase) || str == "1";
        }

        internal static byte[] Bytes(IDictionary<string, object> dict, string key)
        {
            if (dict == null || key == null) return null;
            object value;
            if (!dict.TryGetValue(key, out value) || value == null) return null;
            return value as byte[];
        }
    }
}
