using System;
using System.IO;
using System.Numerics;
using System.Security.Cryptography;

namespace AirPlay.Utils
{
    public static class Utilities
    {
        public static byte[] CopyOfRange(byte[] src, int start, int end)
        {
            int len = end - start;
            byte[] dest = new byte[len];
            Array.Copy(src, start, dest, 0, len);
            return dest;
        }

        public static void Swap(byte[] arr, int idxA, int idxB)
        {
            for (int i = 0; i < 4; i++)
            {
                byte tmp = arr[idxA + i];
                arr[idxA + i] = arr[idxB + i];
                arr[idxB + i] = tmp;
            }
        }
    }
}

namespace Iris.AirPlay
{
    /// <summary>
    /// 连续字节流 AES-128-CTR（基于 .NET 内置 AesManaged ECB），兼容 AirPlay pair-verify 与镜像视频流解密。
    /// </summary>
    internal sealed class AesCtr128 : IDisposable
    {
        private readonly AesManaged aes;
        private readonly ICryptoTransform encryptor;
        private readonly byte[] counter = new byte[16];
        private readonly byte[] keystream = new byte[16];
        private int ksIndex = 16;

        internal AesCtr128(byte[] key16, byte[] iv16)
        {
            if (key16 == null || key16.Length != 16) throw new ArgumentException("AES-128 密钥必须为 16 字节");
            if (iv16 == null || iv16.Length != 16) throw new ArgumentException("AES-128 IV 必须为 16 字节");
            Buffer.BlockCopy(iv16, 0, counter, 0, 16);
            aes = new AesManaged
            {
                KeySize = 128,
                BlockSize = 128,
                Mode = CipherMode.ECB,
                Padding = PaddingMode.None,
                Key = key16
            };
            encryptor = aes.CreateEncryptor();
        }

        internal void TransformInPlace(byte[] buffer, int offset, int count)
        {
            for (int i = 0; i < count; i++)
            {
                if (ksIndex >= 16)
                {
                    encryptor.TransformBlock(counter, 0, 16, keystream, 0);
                    IncrementCounter();
                    ksIndex = 0;
                }
                buffer[offset + i] ^= keystream[ksIndex++];
            }
        }

        internal byte[] Transform(byte[] input)
        {
            byte[] output = new byte[input.Length];
            Buffer.BlockCopy(input, 0, output, 0, input.Length);
            TransformInPlace(output, 0, output.Length);
            return output;
        }

        private void IncrementCounter()
        {
            for (int i = 15; i >= 0; i--)
            {
                counter[i]++;
                if (counter[i] != 0) break;
            }
        }

        public void Dispose()
        {
            try { encryptor.Dispose(); } catch { }
            try { aes.Dispose(); } catch { }
        }
    }

    /// <summary>
    /// 纯 C# RFC 7748 X25519 与 RFC 8032 Ed25519 实现（基于 System.Numerics.BigInteger，零外部依赖）。
    /// </summary>
    internal static class AirPlayCrypto
    {
        private static readonly BigInteger P = (BigInteger.One << 255) - 19;
        private static readonly BigInteger L = (BigInteger.One << 252) + BigInteger.Parse("27742317777372353535851937790883648493");
        private static readonly BigInteger A24 = new BigInteger(121665);
        private static readonly BigInteger D = Mod(new BigInteger(-121665) * ModInv(new BigInteger(121666), P), P);
        private static readonly BigInteger SqrtM1 = BigInteger.ModPow(2, (P - 1) >> 2, P);
        private static readonly EdPoint BasePoint;

        private struct EdPoint
        {
            internal BigInteger X;
            internal BigInteger Y;
            internal BigInteger Z;
            internal BigInteger T;
        }

        static AirPlayCrypto()
        {
            BigInteger by = Mod(new BigInteger(4) * ModInv(new BigInteger(5), P), P);
            BigInteger bx = RecoverX(by, 0);
            BasePoint = new EdPoint { X = bx, Y = by, Z = BigInteger.One, T = Mod(bx * by, P) };
        }

        internal static byte[] Sha512Concat(byte[] first, byte[] second)
        {
            byte[] combined = new byte[first.Length + second.Length];
            Buffer.BlockCopy(first, 0, combined, 0, first.Length);
            Buffer.BlockCopy(second, 0, combined, first.Length, second.Length);
            using (SHA512 sha = SHA512.Create())
                return sha.ComputeHash(combined);
        }

        internal static byte[] Sha512(params byte[][] parts)
        {
            int total = 0;
            for (int i = 0; i < parts.Length; i++) total += parts[i].Length;
            byte[] combined = new byte[total];
            int pos = 0;
            for (int i = 0; i < parts.Length; i++)
            {
                Buffer.BlockCopy(parts[i], 0, combined, pos, parts[i].Length);
                pos += parts[i].Length;
            }
            using (SHA512 sha = SHA512.Create())
                return sha.ComputeHash(combined);
        }

        internal static byte[] X25519GeneratePrivateKey()
        {
            byte[] key = new byte[32];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
                rng.GetBytes(key);
            key[0] &= 248;
            key[31] &= 127;
            key[31] |= 64;
            return key;
        }

        internal static byte[] X25519PublicFromPrivate(byte[] privateKey)
        {
            byte[] basePoint = new byte[32];
            basePoint[0] = 9;
            return X25519(privateKey, basePoint);
        }

        internal static byte[] X25519(byte[] scalarBytes, byte[] uBytes)
        {
            byte[] clamped = new byte[32];
            Buffer.BlockCopy(scalarBytes, 0, clamped, 0, 32);
            clamped[0] &= 248;
            clamped[31] &= 127;
            clamped[31] |= 64;
            BigInteger k = FromLittleEndian(clamped);

            byte[] uCopy = new byte[32];
            Buffer.BlockCopy(uBytes, 0, uCopy, 0, 32);
            uCopy[31] &= 127;
            BigInteger x1 = Mod(FromLittleEndian(uCopy), P);

            BigInteger x2 = BigInteger.One;
            BigInteger z2 = BigInteger.Zero;
            BigInteger x3 = x1;
            BigInteger z3 = BigInteger.One;
            int swap = 0;

            for (int t = 254; t >= 0; t--)
            {
                int kt = ((k >> t) & BigInteger.One) != BigInteger.Zero ? 1 : 0;
                swap ^= kt;
                if (swap != 0)
                {
                    BigInteger tx = x2; x2 = x3; x3 = tx;
                    BigInteger tz = z2; z2 = z3; z3 = tz;
                }
                swap = kt;

                BigInteger a = Mod(x2 + z2, P);
                BigInteger aa = Mod(a * a, P);
                BigInteger b = Mod(x2 - z2, P);
                BigInteger bb = Mod(b * b, P);
                BigInteger e = Mod(aa - bb, P);
                BigInteger c = Mod(x3 + z3, P);
                BigInteger d = Mod(x3 - z3, P);
                BigInteger da = Mod(d * a, P);
                BigInteger cb = Mod(c * b, P);
                BigInteger t1 = Mod(da + cb, P);
                BigInteger t2 = Mod(da - cb, P);
                x3 = Mod(t1 * t1, P);
                z3 = Mod(x1 * Mod(t2 * t2, P), P);
                x2 = Mod(aa * bb, P);
                z2 = Mod(e * Mod(aa + Mod(A24 * e, P), P), P);
            }
            if (swap != 0)
            {
                BigInteger tx = x2; x2 = x3; x3 = tx;
                BigInteger tz = z2; z2 = z3; z3 = tz;
            }
            BigInteger result = Mod(x2 * ModInv(z2, P), P);
            return ToLittleEndian32(result);
        }

        internal static byte[] Ed25519PublicKeyFromSeed(byte[] seed32)
        {
            byte[] h = Sha512(seed32);
            BigInteger a = EdScalarFromHash(h);
            return EncodePoint(ScalarMult(BasePoint, a));
        }

        internal static byte[] Ed25519Sign(byte[] message, byte[] seed32)
        {
            byte[] h = Sha512(seed32);
            BigInteger a = EdScalarFromHash(h);
            byte[] prefix = new byte[32];
            Buffer.BlockCopy(h, 32, prefix, 0, 32);
            byte[] pub = EncodePoint(ScalarMult(BasePoint, a));

            BigInteger r = Mod(FromLittleEndian(Sha512(prefix, message)), L);
            byte[] encodedR = EncodePoint(ScalarMult(BasePoint, r));
            BigInteger k = Mod(FromLittleEndian(Sha512(encodedR, pub, message)), L);
            BigInteger s = Mod(r + k * a, L);

            byte[] sig = new byte[64];
            Buffer.BlockCopy(encodedR, 0, sig, 0, 32);
            Buffer.BlockCopy(ToLittleEndian32(s), 0, sig, 32, 32);
            return sig;
        }

        internal static bool Ed25519Verify(byte[] signature64, byte[] message, byte[] publicKey32)
        {
            if (signature64 == null || signature64.Length != 64 || publicKey32 == null || publicKey32.Length != 32)
                return false;
            byte[] encR = new byte[32];
            byte[] encS = new byte[32];
            Buffer.BlockCopy(signature64, 0, encR, 0, 32);
            Buffer.BlockCopy(signature64, 32, encS, 0, 32);
            BigInteger s = FromLittleEndian(encS);
            if (s >= L) return false;
            EdPoint R;
            EdPoint A;
            if (!TryDecodePoint(encR, out R) || !TryDecodePoint(publicKey32, out A))
                return false;
            BigInteger k = Mod(FromLittleEndian(Sha512(encR, publicKey32, message)), L);
            EdPoint lhs = ScalarMult(BasePoint, s);
            EdPoint rhs = PointAdd(R, ScalarMult(A, k));
            return PointEquals(lhs, rhs);
        }

        private static BigInteger EdScalarFromHash(byte[] hash64)
        {
            byte[] aBytes = new byte[32];
            Buffer.BlockCopy(hash64, 0, aBytes, 0, 32);
            aBytes[0] &= 248;
            aBytes[31] &= 63;
            aBytes[31] |= 64;
            return FromLittleEndian(aBytes);
        }

        private static EdPoint PointIdentity()
        {
            return new EdPoint { X = BigInteger.Zero, Y = BigInteger.One, Z = BigInteger.One, T = BigInteger.Zero };
        }

        private static EdPoint PointAdd(EdPoint p1, EdPoint p2)
        {
            BigInteger a = Mod((p1.Y - p1.X) * (p2.Y - p2.X), P);
            BigInteger b = Mod((p1.Y + p1.X) * (p2.Y + p2.X), P);
            BigInteger c = Mod(Mod(2 * D, P) * Mod(p1.T * p2.T, P), P);
            BigInteger d = Mod(2 * Mod(p1.Z * p2.Z, P), P);
            BigInteger e = Mod(b - a, P);
            BigInteger f = Mod(d - c, P);
            BigInteger g = Mod(d + c, P);
            BigInteger h = Mod(b + a, P);
            return new EdPoint
            {
                X = Mod(e * f, P),
                Y = Mod(g * h, P),
                Z = Mod(f * g, P),
                T = Mod(e * h, P)
            };
        }

        private static EdPoint ScalarMult(EdPoint point, BigInteger scalar)
        {
            EdPoint q = PointIdentity();
            EdPoint p = point;
            BigInteger k = scalar;
            while (k > BigInteger.Zero)
            {
                if ((k & BigInteger.One) != BigInteger.Zero) q = PointAdd(q, p);
                p = PointAdd(p, p);
                k >>= 1;
            }
            return q;
        }

        private static bool PointEquals(EdPoint p1, EdPoint p2)
        {
            if (Mod(p1.X * p2.Z - p2.X * p1.Z, P) != BigInteger.Zero) return false;
            if (Mod(p1.Y * p2.Z - p2.Y * p1.Z, P) != BigInteger.Zero) return false;
            return true;
        }

        private static byte[] EncodePoint(EdPoint point)
        {
            BigInteger zInv = ModInv(point.Z, P);
            BigInteger x = Mod(point.X * zInv, P);
            BigInteger y = Mod(point.Y * zInv, P);
            byte[] encoded = ToLittleEndian32(y);
            if (!x.IsEven) encoded[31] |= 0x80;
            return encoded;
        }

        private static bool TryDecodePoint(byte[] encoded, out EdPoint point)
        {
            point = PointIdentity();
            byte[] yBytes = new byte[32];
            Buffer.BlockCopy(encoded, 0, yBytes, 0, 32);
            int sign = (yBytes[31] >> 7) & 1;
            yBytes[31] &= 0x7F;
            BigInteger y = FromLittleEndian(yBytes);
            if (y >= P) return false;
            BigInteger x = RecoverX(y, sign);
            if (x < BigInteger.Zero) return false;
            point = new EdPoint { X = x, Y = y, Z = BigInteger.One, T = Mod(x * y, P) };
            return true;
        }

        private static BigInteger RecoverX(BigInteger y, int sign)
        {
            BigInteger y2 = Mod(y * y, P);
            BigInteger u = Mod(y2 - BigInteger.One, P);
            BigInteger v = Mod(D * y2 + BigInteger.One, P);
            BigInteger x2 = Mod(u * ModInv(v, P), P);
            if (x2 == BigInteger.Zero) return sign != 0 ? -BigInteger.One : BigInteger.Zero;
            BigInteger x = BigInteger.ModPow(x2, (P + 3) >> 3, P);
            if (Mod(x * x - x2, P) != BigInteger.Zero)
                x = Mod(x * SqrtM1, P);
            if (Mod(x * x - x2, P) != BigInteger.Zero)
                return -BigInteger.One;
            int isOdd = x.IsEven ? 0 : 1;
            if (isOdd != sign) x = P - x;
            return x;
        }

        private static BigInteger Mod(BigInteger value, BigInteger modulus)
        {
            BigInteger r = value % modulus;
            return r < BigInteger.Zero ? r + modulus : r;
        }

        private static BigInteger ModInv(BigInteger value, BigInteger modulus)
        {
            return BigInteger.ModPow(Mod(value, modulus), modulus - 2, modulus);
        }

        private static BigInteger FromLittleEndian(byte[] bytes)
        {
            byte[] padded = new byte[bytes.Length + 1];
            Buffer.BlockCopy(bytes, 0, padded, 0, bytes.Length);
            return new BigInteger(padded);
        }

        private static byte[] ToLittleEndian32(BigInteger value)
        {
            byte[] raw = value.ToByteArray();
            byte[] result = new byte[32];
            int count = Math.Min(32, raw.Length);
            Buffer.BlockCopy(raw, 0, result, 0, count);
            return result;
        }
    }
}
